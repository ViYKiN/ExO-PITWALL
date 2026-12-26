// Discord's signed interaction endpoint. No browser calls, JWT gateway
// verification must be OFF; all interactions are checked with Ed25519.
import { createClient } from "npm:@supabase/supabase-js@2";

const env = (name: string) => Deno.env.get(name)?.trim() || "";
const id = (value: unknown): value is string =>
  typeof value === "string" && /^[1-9][0-9]{0,19}$/.test(value);
const uuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const answer = (content: string) => json({ type: 4, data: { content, flags: 64, allowed_mentions: { parse: [] } } });
const commandName = "Submit Lap Evidence";
const text = (value: unknown, max = 180) => String(value ?? "")
  .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ")
  .slice(0, max).replace(/([\\*_~`|<>\[\]()#])/g, "\\$1").replace(/@/g, "@\u200b");

function unhex(value: string) {
  return Uint8Array.from(value.match(/.{2}/g) || [], byte => parseInt(byte, 16));
}

async function authentic(req: Request, raw: Uint8Array, publicKey: string) {
  const sig = req.headers.get("x-signature-ed25519") || "";
  const time = req.headers.get("x-signature-timestamp") || "";
  if (!/^[0-9a-f]{128}$/i.test(sig) || !/^[0-9a-f]{64}$/i.test(publicKey) ||
      !/^[0-9]{10,12}$/.test(time) || Math.abs(Date.now() / 1000 - Number(time)) > 300) return false;
  try {
    const stamp = new TextEncoder().encode(time);
    const bytes = new Uint8Array(stamp.length + raw.length);
    bytes.set(stamp);
    bytes.set(raw, stamp.length);
    const key = await crypto.subtle.importKey("raw", unhex(publicKey), "Ed25519", false, ["verify"]);
    return await crypto.subtle.verify("Ed25519", key, unhex(sig), bytes);
  } catch { return false; }
}

// Allow known video hosts only. Never load or download driver-provided URLs.
function videoLink(value: string): string | null {
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
    const host = u.hostname.toLowerCase();
    const path = u.pathname;
    if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(host)) {
      const v = path === "/watch" ? u.searchParams.get("v") : path.match(/^\/(?:live|shorts)\/([A-Za-z0-9_-]{11})\/?$/)?.[1];
      if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return "https://www.youtube.com/watch?v=" + v;
    }
    if (host === "youtu.be") {
      const v = path.match(/^\/([A-Za-z0-9_-]{11})\/?$/)?.[1];
      if (v) return "https://www.youtube.com/watch?v=" + v;
    }
    if (["twitch.tv", "www.twitch.tv"].includes(host) && /^\/videos\/[0-9]+\/?$/.test(path))
      return "https://www.twitch.tv" + path.replace(/\/$/, "");
    if (host === "clips.twitch.tv" && /^\/[A-Za-z0-9_-]+\/?$/.test(path))
      return "https://clips.twitch.tv" + path.replace(/\/$/, "");
    if (["streamable.com", "www.streamable.com"].includes(host) && /^\/[A-Za-z0-9]+\/?$/.test(path))
      return "https://streamable.com" + path.replace(/\/$/, "");
    return null;
  } catch { return null; }
}

function evidence(message: any) {
  const clips = Array.isArray(message.attachments) ? message.attachments.filter((a: any) =>
    id(a.id) && typeof a.filename === "string" && a.filename.length <= 255 &&
    Number.isSafeInteger(a.size) && a.size > 0 &&
    (/^video\//i.test(a.content_type || "") || (!a.content_type && /\.(mp4|mov|webm|mkv|m4v)$/i.test(a.filename)))) : [];
  const urls = typeof message.content === "string" ? message.content.match(/https:\/\/[^\s<>]+/g) || [] : [];
  const links = [...new Set(urls.map((url: string) => videoLink(url.replace(/[),.;]+$/, ""))).filter(Boolean))];
  if (clips.length + links.length !== 1) return null;
  if (clips.length === 1) {
    const clip = clips[0];
    return {p_kind: "attachment", p_attachment_id: clip.id, p_filename: clip.filename,
      p_size: clip.size, p_video_url: null};
  }
  return {p_kind: "video_link", p_attachment_id: null, p_filename: null, p_size: null, p_video_url: links[0]};
}

const safeDbErrors = new Set([
  "Invalid Discord evidence message.", "Invalid video attachment.", "Invalid video link.",
  "Attach one video or provide one supported video link.",
  "Link your Discord account to ExOPITWALL first.",
  "Submit evidence inside your own private verification ticket.",
  "Evidence is already submitted. Please wait for staff to review it.",
  "This video message has already been submitted. Post a new recording.",
  "This verification request is no longer awaiting evidence.",
  "Your rejection notice is still being delivered. Try again shortly.",
]);

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (Number(req.headers.get("content-length") || 0) > 262144) return json({ error: "Request too large" }, 413);
  const raw = new Uint8Array(await req.arrayBuffer());
  if (raw.length > 262144) return json({ error: "Request too large" }, 413);

  const guild = env("DISCORD_GUILD_ID");
  const app = env("DISCORD_CLIENT_ID");
  const channel = env("DISCORD_SUBMISSIONS_CHANNEL_ID");
  const queue = env("DISCORD_VERIFICATION_CHANNEL_ID");
  const memberRole = env("DISCORD_MEMBER_ROLE_ID");
  const token = env("DISCORD_BOT_TOKEN");

  async function discord(path: string, method = "GET", payload?: unknown) {
    return fetch("https://discord.com/api/v10" + path, {
      method, redirect: "error", signal: AbortSignal.timeout(10000),
      headers: { Authorization: "Bot " + token, "Content-Type": "application/json" },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    });
  }

  function reviewComponents(attemptId: string) {
    return [{type:1, components:[
      {type:2,style:3,label:"APPROVE LAP",custom_id:"exo:approve:" + attemptId},
      {type:2,style:4,label:"REJECT LAP",custom_id:"exo:reject:" + attemptId},
    ]}];
  }

  const staffNames = ["Pitwall Founder", "Pitwall Admin", "Pitwall Staff", "Lap Verifier"];
  async function authorizedReviewer(reviewer: string) {
    const [mr, rr] = await Promise.all([
      discord(`/guilds/${guild}/members/${reviewer}`), discord(`/guilds/${guild}/roles`),
    ]);
    if (!mr.ok || !rr.ok) return false;
    const m = await mr.json(), roles = await rr.json();
    if (m.user?.id !== reviewer || m.user?.bot || m.pending === true ||
        !Array.isArray(m.roles) || !Array.isArray(roles)) return false;
    const permitted = staffNames.flatMap(name => {
      const results = roles.filter((r: any) => r.name === name && id(r.id) && !r.managed);
      return results.length === 1 ? [results[0].id] : [];
    }).filter(role => ![guild,memberRole,env("DISCORD_COMMUNITY_ROLE_ID"),env("DISCORD_VERIFIED_ROLE_ID")].includes(role));
    return permitted.some(role => m.roles.includes(role));
  }

  const reviewErrors = new Set([
    "Invalid review action.", "Enter a rejection reason between 5 and 750 characters.",
    "This is not an active verification queue entry.", "You cannot review your own lap.",
    "This evidence has already been reviewed.",
    "The driver has disconnected their Discord account. Do not approve this request.",
  ]);

  function makeDb() {
    return createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
      auth:{persistSession:false,autoRefreshToken:false},
      global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(10000)})}
    });
  }

  function privateThread(t: any, thread: string) {
    return t?.id === thread && t.guild_id === guild && t.type === 12 &&
      t.parent_id === channel && t.owner_id === app && t.thread_metadata?.invitable === false;
  }

  function decisionMarker(row: any, a: any, kind: string) {
    return "ExO Engineer • " + row.reference + " • Evidence " + a.attempt_number + " • " + kind;
  }

  async function findDecisionPost(destination: string, marker: string, reviewedAt: string) {
    let before = "";
    const start = Date.parse(reviewedAt);
    if (!Number.isFinite(start)) throw new Error("Invalid decision date");
    for (let i=0;i<5;i++) {
      const response = await discord(`/channels/${destination}/messages?limit=100${before}`);
      if (!response.ok) throw new Error("Decision message history unavailable");
      const messages = await response.json();
      if (!Array.isArray(messages)) throw new Error("Invalid message history");
      const found = messages.filter((m: any) => id(m.id) && m.channel_id === destination &&
        m.author?.id === app && m.embeds?.some((e: any) => e.footer?.text === marker));
      if (found.length > 1) throw new Error("Duplicate decision notices need staff review");
      if (found.length === 1) return found[0];
      if (messages.length < 100) return null;
      const last = messages.at(-1);
      if (!id(last?.id) || !Number.isFinite(Date.parse(last.timestamp))) throw new Error("Invalid message history");
      if (Date.parse(last.timestamp)<start-60000) return null;
      before = "&before="+last.id;
    }
    throw new Error("Decision message history requires staff review");
  }

  // Run immediately after a decision, or from the scheduled retry. All progress
  // is recorded against the immutable attempt; no staff member claims a lap.
  async function deliverDecision(db: any, attemptId: string | null) {
    const claim = await db.rpc("claim_private_lap_decision",{p_attempt_id:attemptId});
    if (claim.error) return {worked:false,complete:false,error:true};
    let a = claim.data?.[0];
    if (!a) return {worked:false,complete:false,error:false};
    const lease = a.decision_lease_token;
    let stage = "Check saved decision";
    async function save(values: Record<string,unknown>) {
      const res = await db.from("lap_verification_attempts").update(values)
        .eq("id",a.id).eq("decision_lease_token",lease).select("*").maybeSingle();
      if (res.error || !res.data) throw new Error("Decision lease changed");
      a = res.data;
    }
    async function checkLease() {
      const res = await db.from("lap_verification_attempts")
        .select("decision_lease_token,decision_lease_until,status")
        .eq("id",a.id).maybeSingle();
      if (res.error || res.data?.decision_lease_token!==lease ||
          res.data?.status!==a.status || Date.parse(res.data?.decision_lease_until)-Date.now()<15000)
        throw new Error("Decision lease expired");
    }
    async function sendOnce(destination: string, marker: string, nonce: string, embed: any) {
      let message = a.decision_attempts > 1 ? await findDecisionPost(destination,marker,a.reviewed_at) : null;
      if (!message) {
        await checkLease();
        const sent = await discord(`/channels/${destination}/messages`,"POST",{
          nonce,enforce_nonce:true,allowed_mentions:{parse:[]},embeds:[embed],
        });
        if (!sent.ok) throw new Error("Decision delivery failed");
        message = await sent.json();
      }
      if (!id(message.id)||message.channel_id!==destination||message.author?.id!==app)
        throw new Error("Decision notice could not be confirmed");
      return message.id;
    }
    try {
      if (!uuid(a.id)||!uuid(lease)||!["approved","rejected"].includes(a.status) ||
          a.guild_id!==guild||a.review_channel_id!==queue||!id(a.review_message_id)||
          !id(a.thread_id)||!id(a.discord_user_id)) throw new Error("Invalid saved decision");
      const found=await db.from("lap_verification_requests").select("*").eq("id",a.request_id).maybeSingle();
      const row=found.data;
      if (found.error||!row||row.active_evidence_id!==a.id||row.status!==a.status||
          row.ticket_channel_id!==a.thread_id||row.ticket_parent_id!==channel||
          row.submission_guild_id!==guild||row.discord_user_id!==a.discord_user_id||
          !/^EXO-[A-F0-9]{12}$/.test(row.reference)) throw new Error("Saved decision changed");
      const approved=a.status==="approved";
      stage="Check private ticket";
      const threadRes=await discord(`/channels/${a.thread_id}`);
      if (!threadRes.ok) throw new Error("Private evidence ticket unavailable");
      let thread=await threadRes.json();
      if (!privateThread(thread,a.thread_id)) throw new Error("Not a private evidence ticket");

      if (!id(a.decision_notice_id)) {
        stage="Notify driver in ticket";
        if (thread.thread_metadata?.archived) {
          await checkLease();
          const opened=await discord(`/channels/${a.thread_id}`,"PATCH",{archived:false});
          if (!opened.ok) throw new Error("Could not open ticket");
          thread=await opened.json();
          if (!privateThread(thread,a.thread_id)) throw new Error("Invalid opened ticket");
        }
        const marker=decisionMarker(row,a,"Decision");
        const notice=await sendOnce(a.thread_id,marker,row.reference+"-D"+a.attempt_number,{
          title:approved?"LAP APPROVED":"LAP REJECTED",
          color:approved?0x39e6a2:0xff5757,
          description:approved
            ?"Your lap has been verified. This ticket will now be locked and archived. Your result is available on ExOPITWALL."
            :"Your evidence was not accepted. This ticket remains open. Post a replacement recording and use Apps → Submit Lap Evidence on the new message. You can ask staff about the decision here.",
          fields:[
            {name:"Lap",value:text(row.track)+" · "+text(row.lap_time),inline:false},
            {name:"Reference",value:row.reference,inline:false},
            ...(!approved?[{name:"Rejection reason",value:text(a.decision_reason,750).slice(0,1000)||"Please contact staff.",inline:false}]:[]),
          ],
          footer:{text:marker},timestamp:a.reviewed_at,
        });
        await save({decision_notice_id:notice});
      }

      // For rejected evidence retain the open thread and access for the driver.
      if (approved && !a.decision_ticket_archived_at) {
        stage="Close approved ticket";
        if (!a.decision_member_removed_at) {
          if (thread.thread_metadata?.archived) {
            await checkLease();
            const opened=await discord(`/channels/${a.thread_id}`,"PATCH",{archived:false});
            if (!opened.ok) throw new Error("Could not reopen ticket for closure");
            thread=await opened.json();
            if (!privateThread(thread,a.thread_id)) throw new Error("Invalid opened ticket");
          }
          await checkLease();
          const removed=await discord(`/channels/${a.thread_id}/thread-members/${a.discord_user_id}`,"DELETE");
          if (!removed.ok && removed.status!==404) throw new Error("Could not remove driver from ticket");
          await save({decision_member_removed_at:new Date().toISOString()});
        }
        if (!thread.thread_metadata?.archived || !thread.thread_metadata?.locked) {
          await checkLease();
          const result=await discord(`/channels/${a.thread_id}`,"PATCH",{locked:true,archived:true});
          if (!result.ok) throw new Error("Could not archive ticket");
          thread=await result.json();
          if (!privateThread(thread,a.thread_id)||thread.thread_metadata?.archived!==true||thread.thread_metadata?.locked!==true)
            throw new Error("Ticket closure not confirmed");
        }
        const closedAt=new Date().toISOString();
        const parentSaved=await db.from("lap_verification_requests").update({ticket_closed_at:closedAt})
          .eq("id",row.id).eq("active_evidence_id",a.id).eq("status","approved").select("id").maybeSingle();
        if (parentSaved.error||!parentSaved.data) throw new Error("Ticket closure not saved");
        await save({decision_ticket_archived_at:closedAt});
      }

      if (approved && !id(a.decision_approval_message_id)) {
        stage="Publish approved lap";
        const destination=env("DISCORD_APPROVALS_CHANNEL_ID");
        if (!id(destination)||[channel,queue,a.thread_id].includes(destination)) throw new Error("Invalid approvals channel");
        const response=await discord(`/channels/${destination}`);
        if (!response.ok) throw new Error("Approvals channel unavailable");
        const c=await response.json();
        if (c.id!==destination||c.guild_id!==guild||c.type!==0||c.name!=="lap-approvals")
          throw new Error("Invalid approvals channel");
        const marker=decisionMarker(row,a,"Approved");
        const message=await sendOnce(destination,marker,row.reference+"-A"+a.attempt_number,{
          title:"Verified lap",color:0x39e6a2,description:"Lap verified by ExOPITWALL staff.",
          // The public result excludes gamertag, private thread, clip and reviewer identity.
          fields:lapFields(row).filter(f=>!["Gamertag","Reference"].includes(f.name)),
          footer:{text:marker},timestamp:a.reviewed_at,
        });
        await save({decision_approval_message_id:message});
      }

      if (!a.decision_queue_cleared_at) {
        stage="Clear completed staff queue entry";
        if (!await validateQueue()) throw new Error("Queue permissions changed");
        await checkLease();
        const result=await discord(`/channels/${queue}/messages/${a.review_message_id}`,"DELETE");
        if (!result.ok && result.status!==404) throw new Error("Could not clear queue entry");
        await save({decision_queue_cleared_at:new Date().toISOString()});
      }

      await save({
        decision_completed_at:new Date().toISOString(),decision_next_attempt_at:null,
        decision_lease_token:null,decision_lease_until:null,decision_last_error:null,
      });
      return {worked:true,complete:true,error:false};
    } catch {
      try {
        await save({decision_lease_token:null,decision_lease_until:null,
          decision_next_attempt_at:new Date(Date.now()+Math.min(1800000,60000*Math.pow(2,Math.min(Number(a.decision_attempts)-1,5)))).toISOString(),
          decision_last_error:stage+" failed; will retry"});
      } catch { /* abandoned lease expires */ }
      return {worked:true,complete:false,error:true};
    }
  }

  async function handleStaffReview(interaction: any) {
    const actor=interaction.member?.user?.id;
    const channelId=interaction.channel_id||interaction.channel?.id;
    if (interaction.application_id!==app||interaction.guild_id!==guild||channelId!==queue||
        !id(actor)||interaction.member?.user?.bot||interaction.member?.pending===true||
        !Array.isArray(interaction.member?.roles))
      return answer("This action is only available in the staff verification queue.");
    const custom=typeof interaction.data?.custom_id==="string"?interaction.data.custom_id:"";
    const match=custom.match(/^exo:(approve|reject|reject-modal):([0-9a-f-]{36})(?::([1-9][0-9]{0,19}))?$/i);
    if (!match||!uuid(match[2])) return answer("Invalid review action.");
    const [,action,attemptId,modalMessage]=match;
    const isModal=interaction.type===5;
    const messageId=isModal?modalMessage:interaction.message?.id;
    if (!id(messageId) || (!isModal && (interaction.type!==3||interaction.data?.component_type!==2||
        interaction.message?.author?.id!==app||interaction.message?.channel_id!==queue||modalMessage)) ||
        (isModal && (action!=="reject-modal" || (interaction.message && interaction.message.id!==messageId))) ||
        (!isModal && action==="reject-modal"))
      return answer("This is not an active verification queue entry.");

    // A modal must be returned immediately; signed Discord delivery and the
    // exact queue message are checked here. Live staff authorization is checked
    // before the modal's submission can record any decision.
    if (action==="reject"&&!isModal) return json({type:9,data:{
      custom_id:"exo:reject-modal:"+attemptId+":"+messageId,title:"Reject lap evidence",
      components:[{type:18,label:"Reason for rejection",description:"Explain what the driver needs to correct.",
        component:{type:4,custom_id:"reason",style:2,min_length:5,max_length:750,required:true,
          placeholder:"Explain why the recording cannot be accepted."}}],
    }});

    const reason=isModal?(interaction.data?.components||[]).flatMap((c:any)=>
      c.component?[c.component]:(Array.isArray(c.components)?c.components:[]))
      .find((c:any)=>c.type===4&&c.custom_id==="reason")?.value:null;
    if (isModal&&(typeof reason!=="string"||reason.trim().length<5||reason.trim().length>750))
      return answer("Enter a rejection reason between 5 and 750 characters.");
    if (typeof interaction.token!=="string"||!interaction.token||interaction.token.length>2048)
      return answer("Discord could not confirm this interaction.");

    async function complete(content:string) {
      try {
        await fetch(`https://discord.com/api/v10/webhooks/${app}/${encodeURIComponent(interaction.token)}/messages/@original`,{
          method:"PATCH",redirect:"error",signal:AbortSignal.timeout(10000),
          headers:{"Content-Type":"application/json"},body:JSON.stringify({content,allowed_mentions:{parse:[]}}),
        });
      } catch { /* status remains authoritative in Supabase */ }
    }
    async function run() {
      try {
        if (!await authorizedReviewer(actor)||!await validateQueue())
          return await complete("Only authorised Pitwall staff and Lap Verifiers may review laps.");
        const db=makeDb();
        // Verify the original bot-authored queue entry, regardless of whether
        // the action came from a button or a rejection modal.
        const qr=await discord(`/channels/${queue}/messages/${messageId}`);
        if (!qr.ok) return await complete("This evidence has already been reviewed or its queue entry is unavailable.");
        const qm=await qr.json();
        if (qm.id!==messageId||qm.channel_id!==queue||qm.author?.id!==app||
            !qm.components?.some((r:any)=>r.components?.some((c:any)=>c.custom_id==="exo:"+(isModal?"reject":"approve")+":"+attemptId)))
          return await complete("This is not an active verification queue entry.");
        const loaded=await db.from("lap_verification_attempts").select("*").eq("id",attemptId).maybeSingle();
        const a=loaded.data;
        if (loaded.error||!a||a.review_message_id!==messageId||a.review_channel_id!==queue||
            a.guild_id!==guild||a.status!=="pending_review")
          return await complete("This evidence has already been reviewed.");
        if (a.discord_user_id===actor) return await complete("You cannot review your own lap.");
        if (!isModal) {
          // A deleted original message cannot be accepted. Content itself is
          // judged by the staff reviewer, not automatically by ExO Engineer.
          const proofRes=await discord(`/channels/${a.thread_id}/messages/${a.proof_message_id}`);
          if (!proofRes.ok) return await complete("The original evidence message is unavailable. Do not approve this lap.");
          const original=await proofRes.json();
          if (original.id!==a.proof_message_id||original.channel_id!==a.thread_id||original.author?.id!==a.discord_user_id)
            return await complete("The original evidence message could not be confirmed.");
        }
        const saved=await db.rpc("record_private_lap_review",{
          p_attempt_id:attemptId,p_guild_id:guild,p_queue_id:queue,p_message_id:messageId,
          p_reviewer_id:actor,p_decision:isModal?"rejected":"approved",p_reason:isModal?reason.trim():null,
        });
        if (saved.error) return await complete(reviewErrors.has(saved.error.message)?saved.error.message:"Could not record the review. Try again.");
        if (saved.data?.attempt?.id!==attemptId||saved.data.attempt.status!==(isModal?"rejected":"approved"))
          return await complete("Could not confirm the recorded decision. Refresh the queue.");
        // First make the completed decision visible and remove live buttons.
        // Final delivery and queue deletion are independently retryable.
        try {
          const r=saved.data.request, decided=saved.data.attempt;
          if (await validateQueue() && r?.active_evidence_id===attemptId) {
            const ticketUrl=`https://discord.com/channels/${guild}/${decided.thread_id}`;
            const card=queueEmbed(r,decided,ticketUrl+"/"+decided.proof_message_id,ticketUrl);
            await discord(`/channels/${queue}/messages/${messageId}`,"PATCH",{
              allowed_mentions:{parse:[]},components:[],embeds:[{...card,
                title:isModal?"LAP REJECTED":"LAP APPROVED",
                color:isModal?0xff5757:0x39e6a2,
                description:"Decision recorded. ExO Engineer is finalising the ticket.",
                fields:[...card.fields,{name:"Reviewed by",value:"<@"+actor+">",inline:false},
                  ...(isModal?[{name:"Rejection reason",value:text(reason.trim(),750).slice(0,1000),inline:false}]:[])],
              }],
            });
          }
        } catch { /* The database decision is final even if the queue edit fails. */ }
        const result=await deliverDecision(db,attemptId);
        return await complete((isModal?"Lap rejected. The driver may resubmit in the same ticket.":"Lap approved. The website now shows it as verified.")+
          (result.complete?(isModal?" The rejection reason has been posted.":" The private ticket has been archived."):" Discord delivery is queued for automatic retry."));
      } catch { await complete("Could not complete the staff review. Check the queue and try again."); }
    }
    EdgeRuntime.waitUntil(run());
    return json({type:5,data:{flags:64}});
  }

  // Separate administrator-only command registration route, using the dashboard
  // Add secret key option. Does not replace or remove other application commands.
  let adminKey = "";
  try { adminKey = JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}").default || ""; } catch { /* no key */ }
  const syncKey = env("DISCORD_ROLE_SYNC_SECRET");
  const scheduled = /^[A-Za-z0-9+/]{43}=$/.test(syncKey) && req.headers.get("x-exo-role-sync") === syncKey;
  const dashboardAdmin = Boolean(adminKey && req.headers.get("apikey") === adminKey);
  if (!req.headers.has("x-signature-ed25519") && (scheduled || dashboardAdmin)) {
    let registration;
    try { registration = JSON.parse(new TextDecoder().decode(raw)); } catch { return json({ error: "Invalid request" }, 400); }
    if (registration?.action === "finalize") {
      if (![guild,app,channel,queue,memberRole].every(id)||channel===queue||!token||
          !env("SUPABASE_URL")||!env("SUPABASE_SERVICE_ROLE_KEY"))
        return json({error:"Discord configuration incomplete"},503);
      const db=makeDb();
      const results={ok:true,processed:0,completed:0,retry:0};
      const start=Date.now();
      for(let i=0;i<3&&Date.now()-start<35000;i++){
        const result=await deliverDecision(db,null);
        if(!result.worked){if(result.error)results.ok=false;break;}
        results.processed++;
        if(result.complete)results.completed++;else results.retry++;
      }
      results.ok=results.ok&&results.retry===0;
      return json(results);
    }
    if (!dashboardAdmin || registration?.action !== "register") return json({ error: "Invalid action" }, 400);
    if (![guild, app, channel, queue, memberRole].every(id) || channel === queue || !token || !/^[0-9a-f]{64}$/i.test(env("DISCORD_PUBLIC_KEY")))
      return json({ error: "Discord configuration incomplete" }, 503);
    try {
      const me = await discord("/users/@me");
      if (!me.ok || (await me.json()).id !== app) return json({ error: "Bot does not match application" }, 503);
      const result = await discord(`/applications/${app}/guilds/${guild}/commands`, "POST",
        { name: commandName, type: 3 });
      if (!result.ok) return json({ error: "Discord did not register the command", status: result.status }, 502);
      const command = await result.json();
      return json({ ok: true, command: command.name, type: command.type });
    } catch { return json({ error: "Could not register the command" }, 502); }
  }

  if (!await authentic(req, raw, env("DISCORD_PUBLIC_KEY"))) return json({ error: "Invalid signature" }, 401);
  let interaction: any;
  try { interaction = JSON.parse(new TextDecoder().decode(raw)); } catch { return json({ error: "Invalid request" }, 400); }
  if (interaction?.type === 1) return json({ type: 1 });
  if (![guild, app, channel, queue, memberRole].every(id) || channel === queue || !token)
    return answer("Lap evidence is not configured yet. Contact Pitwall Staff.");
  if (interaction?.type===3 || interaction?.type===5) {
    if (!env("SUPABASE_URL")||!env("SUPABASE_SERVICE_ROLE_KEY")) return answer("Review is not configured yet.");
    return await handleStaffReview(interaction);
  }
  const threadId = interaction?.channel_id || interaction?.channel?.id;
  if (interaction?.application_id !== app || interaction.guild_id !== guild ||
      !id(threadId) || threadId === channel || threadId === queue || interaction.type !== 2 ||
      interaction.data?.type !== 3 || interaction.data?.name !== commandName)
    return answer("Use Submit Lap Evidence on your own video message in your private verification ticket.");
  const actor = interaction.member?.user?.id;
  if (!id(actor) || interaction.member?.user?.bot || !Array.isArray(interaction.member?.roles) ||
      !interaction.member.roles.includes(memberRole) || interaction.member.pending === true)
    return answer("Join the server, accept its rules and link your ExOPITWALL account first.");
  const targetId = interaction.data.target_id;
  const target = id(targetId) ? interaction.data.resolved?.messages?.[targetId] : null;
  if (!target || target.id !== targetId || target.channel_id !== threadId || target.author?.id !== actor ||
      target.author?.bot || target.webhook_id || ![0, 19].includes(target.type))
    return answer("Use Submit Lap Evidence on a video message you posted in your own private ticket.");
  const proof = evidence(target);
  if (!proof) return answer("Include one video attachment or one YouTube, Twitch or Streamable video link in your message.");
  if (typeof interaction.token !== "string" || !interaction.token || interaction.token.length > 2048)
    return answer("Discord could not confirm the interaction. Try again.");

  const supabaseUrl = env("SUPABASE_URL");
  const service = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !service) return answer("Lap evidence is not configured yet.");

  // A private staff queue must deny @everyone and must not explicitly grant
  // view access to public roles. Refuse to send the private gamertag otherwise.
  async function validateQueue() {
    const [res, roleRes] = await Promise.all([discord(`/channels/${queue}`), discord(`/guilds/${guild}/roles`)]);
    if (!res.ok || !roleRes.ok) return false;
    const q = await res.json();
    const roles = await roleRes.json();
    if (q.id !== queue || q.guild_id !== guild || q.name !== "verification-queue" ||
        q.type !== 0 || !Array.isArray(q.permission_overwrites) || !Array.isArray(roles)) return false;
    const view = 1n << 10n;
    const everyone = q.permission_overwrites.find((o: any) => o.id === guild && Number(o.type) === 0);
    if (!everyone || !(BigInt(everyone.deny) & view) || (BigInt(everyone.allow) & view)) return false;
    const staffNames = new Set(["Pitwall Founder", "Pitwall Admin", "Pitwall Staff", "Lap Verifier", "ExO Engineer"]);
    for (const o of q.permission_overwrites) {
      if (!(BigInt(o.allow) & view)) continue;
      if (Number(o.type) === 1) {
        if (o.id !== app) return false;
      } else if (Number(o.type) === 0) {
        const role = roles.find((r: any) => r.id === o.id);
        if (!role || (!staffNames.has(role.name) && role.tags?.bot_id !== app)) return false;
        if (role.tags?.bot_id !== app && roles.filter((r: any) => r.name === role.name).length !== 1)
          return false;
        if ([guild, memberRole, env("DISCORD_COMMUNITY_ROLE_ID"), env("DISCORD_VERIFIED_ROLE_ID")].includes(o.id)) return false;
      } else return false;
    }
    return true;
  }

  async function finish(content: string) {
    try {
      await fetch(`https://discord.com/api/v10/webhooks/${app}/${encodeURIComponent(interaction.token)}/messages/@original`, {
        method: "PATCH", redirect: "error", signal: AbortSignal.timeout(10000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
      });
    } catch { /* Driver may retry the same message; no token logging. */ }
  }

  function validTicket(t: any) {
    return t?.id === threadId && t.guild_id === guild && t.type === 12 &&
      t.parent_id === channel && t.owner_id === app &&
      t.thread_metadata?.invitable === false && t.thread_metadata?.locked !== true;
  }

  function lapFields(row: any) {
    return [
      {name: "Driver", value: text(row.driver_name), inline: true},
      {name: "Lap time", value: text(row.lap_time), inline: true},
      {name: "Simulator", value: text(row.game), inline: false},
      {name: "Circuit", value: text(row.track), inline: true},
      {name: "Car class", value: text(row.car_class), inline: true},
      {name: "Car", value: text(row.car), inline: false},
      {name: "Conditions", value: text(row.conditions), inline: true},
      {name: "Platform", value: text(row.platform), inline: true},
      {name: "Gamertag", value: text(row.gamertag), inline: false},
      {name: "Reference", value: row.reference, inline: false},
    ];
  }

  function queueEmbed(row: any, attempt: any, proofUrl: string, ticketUrl: string) {
    const savedLink = typeof attempt.proof_video_url === "string" ? videoLink(attempt.proof_video_url) : null;
    const isUpload = attempt.proof_kind === "attachment";
    // Discord embeds do not support true horizontal rules. A full-width
    // spacer field provides visible separation on both desktop and mobile.
    const divider = () => ({name: "\u200b", value: "──────────────────────────", inline: false});
    const clipField = isUpload ? {
      name: "Link to clip",
      value: "[Open uploaded video](" + proofUrl + ")\nPlay the video attached to the driver's Discord message.\n" +
        text(attempt.proof_filename, 255) + " · " + Math.ceil(Number(attempt.proof_size) / 1024) + " KB",
      inline: false,
    } : {
      name: "Link to clip",
      value: savedLink
        ? "[Watch submitted recording](" + savedLink + ")\nOpens the video directly on its original platform."
        : "[Open submitted video message](" + proofUrl + ")\nView the recording link in the driver's message.",
      inline: false,
    };
    return {
      title: "Lap evidence received", color: 0x00d4ff,
      description: "Awaiting staff review. This lap has not been verified.",
      fields: [...lapFields(row), divider(), clipField, divider(),
        ...(!isUpload && savedLink ? [{
          name: "Link to original message",
          value: "[View evidence message](" + proofUrl + ")\nJumps to the exact Discord message used to submit evidence.",
          inline: false,
        }, divider()] : []),
        {
          name: "Link to private ticket",
          value: "[Open driver's verification ticket](" + ticketUrl + ")\nView the full conversation or ask the driver a question.",
          inline: false,
        }, divider()],
      footer: {text: "ExO Engineer • " + row.reference + " • Evidence " + attempt.attempt_number},
      timestamp: attempt.submitted_at,
    };
  }

  // On a retry, recover a previously delivered queue post before trying to
  // create another. Use the exact bot/queue/attempt marker, not a gamertag.
  async function recoverQueuePost(a: any, marker: string) {
    const started = Date.parse(a.delivery_started_at);
    if (!Number.isFinite(started)) throw new Error("Missing delivery timestamp");
    let before = "";
    for (let i = 0; i < 5; i++) {
      const res = await discord(`/channels/${queue}/messages?limit=100${before}`);
      if (!res.ok) throw new Error("Queue history unavailable");
      const msgs = await res.json();
      if (!Array.isArray(msgs)) throw new Error("Invalid queue history");
      const found = msgs.filter((m: any) =>
        id(m.id) && m.channel_id === queue && m.author?.id === app &&
        m.embeds?.some((e: any) => e.footer?.text === marker));
      if (found.length > 1) throw new Error("Duplicate queue entries need staff review");
      if (found.length === 1) return found[0];
      if (msgs.length < 100) return null;
      const last = msgs.at(-1);
      if (!id(last?.id) || !Number.isFinite(Date.parse(last.timestamp)))
        throw new Error("Invalid queue history");
      if (Date.parse(last.timestamp) < started - 60000) return null;
      before = "&before=" + last.id;
    }
    throw new Error("Queue history requires staff review");
  }

  async function process() {
    try {
      const db = createClient(supabaseUrl, service, { auth: { persistSession: false, autoRefreshToken: false },
        global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(10000) }) } });
      // Check live membership and the real Discord thread before saving proof.
      const [membership, ticket] = await Promise.all([
        discord(`/guilds/${guild}/members/${actor}`),
        discord(`/channels/${threadId}`),
      ]);
      if (!membership.ok) return await finish("Could not confirm your Discord membership. Try again.");
      const member = await membership.json();
      if (member.user?.id !== actor || member.user?.bot || member.pending !== false ||
          !Array.isArray(member.roles) || !member.roles.includes(memberRole))
        return await finish("Accept the server rules and wait for your Pitwall Member role.");
      if (!ticket.ok || !validTicket(await ticket.json()))
        return await finish("Submit evidence inside your own open private ExO Engineer verification ticket.");
      if (!await validateQueue()) return await finish("The private verification queue is not configured correctly. Contact Pitwall Staff.");

      const created = await db.rpc("register_private_lap_evidence", {
        p_discord_id: actor, p_guild_id: guild, p_thread_id: threadId, p_parent_id: channel,
        p_proof_message_id: targetId, ...proof,
      });
      if (created.error) return await finish(safeDbErrors.has(created.error.message) ? created.error.message :
        "Could not register evidence. Try again on the same message.");
      const row = created.data?.request;
      let attempt = created.data?.attempt;
      if (!row || row.status !== "pending_review" || row.discord_user_id !== actor ||
          row.ticket_channel_id !== threadId || row.ticket_parent_id !== channel ||
          row.proof_message_id !== targetId || !uuid(row.id) || !/^EXO-[A-F0-9]{12}$/.test(row.reference) ||
          !attempt || !uuid(attempt.id) || attempt.id !== row.active_evidence_id ||
          attempt.request_id !== row.id || attempt.thread_id !== threadId ||
          attempt.proof_message_id !== targetId || attempt.status !== "pending_review" ||
          !Number.isSafeInteger(attempt.attempt_number) || attempt.attempt_number < 1)
        return await finish("Could not confirm evidence. Try again on the same message.");

      const proofUrl = `https://discord.com/channels/${guild}/${threadId}/${targetId}`;
      const ticketUrl = `https://discord.com/channels/${guild}/${threadId}`;
      const embed = queueEmbed(row, attempt, proofUrl, ticketUrl);
      if (!id(attempt.review_message_id)) {
        const claim = await db.rpc("claim_private_lap_evidence_delivery", {p_attempt_id: attempt.id});
        if (claim.error || !claim.data?.[0])
          return await finish("Evidence saved. The staff queue may still be updating. If needed, retry this same message in two minutes.");
        attempt = claim.data[0];
        const lease = attempt.delivery_lease_token;
        if (!uuid(lease)) return await finish("Evidence saved. Staff queue delivery needs a retry.");
        const marker = "ExO Engineer • " + row.reference + " • Evidence " + attempt.attempt_number;
        try {
          let msg = Number(attempt.delivery_attempts) > 1 ? await recoverQueuePost(attempt, marker) : null;
          if (!msg) {
            if (Date.parse(attempt.delivery_lease_until) - Date.now() < 15000)
              throw new Error("Delivery lease expired");
            // Recheck privacy just before sending any driver information.
            if (!await validateQueue()) throw new Error("Queue privacy changed");
            const nonce = row.reference + "-Q" + attempt.attempt_number;
            const posted = await discord(`/channels/${queue}/messages`, "POST", {
              nonce, enforce_nonce: true, allowed_mentions: { parse: [] },
              embeds: [embed], components: reviewComponents(attempt.id),
            });
            if (!posted.ok) throw new Error("Queue delivery failed");
            msg = await posted.json();
          }
          if (!id(msg.id) || msg.channel_id !== queue || msg.author?.id !== app)
            throw new Error("Queue post could not be confirmed");
          const saved = await db.rpc("confirm_private_lap_evidence_delivery", {
            p_attempt_id: attempt.id, p_lease: lease, p_queue: queue, p_message: msg.id,
          });
          if (saved.error || saved.data !== true) throw new Error("Queue delivery not saved");
        } catch {
          // Keep the attempt and its lease for safe recovery. The driver can
          // repeat the same command after the lease expires; never lose proof.
          return await finish("Evidence saved, but staff queue delivery could not be confirmed. Wait two minutes and use Submit Lap Evidence on the same message again. If it still fails, contact staff in this ticket.");
        }
      } else if (attempt.review_channel_id !== queue) {
        return await finish("Evidence saved. Contact staff to check the verification queue.");
      } else {
        // Reusing the command on an already submitted clip refreshes its
        // existing queue entry. Never create another or alter its decision.
        try {
          if (!await validateQueue()) throw new Error("Queue privacy changed");
          const path = `/channels/${queue}/messages/${attempt.review_message_id}`;
          const existing = await discord(path);
          if (!existing.ok) throw new Error("Queue message unavailable");
          const savedMessage = await existing.json();
          if (savedMessage.id !== attempt.review_message_id || savedMessage.channel_id !== queue ||
              savedMessage.author?.id !== app ||
              !savedMessage.embeds?.some((e: any) => e.footer?.text === embed.footer.text &&
                e.title === "Lap evidence received") ||
              (savedMessage.components?.length &&
                !savedMessage.components.every((r:any)=>r.components?.every((c:any)=>
                  [ "exo:approve:"+attempt.id,"exo:reject:"+attempt.id ].includes(c.custom_id)))))
            throw new Error("Queue message no longer matches the original pending entry");
          const refreshed = await discord(path, "PATCH", {
            allowed_mentions: {parse: []}, embeds: [embed], components: reviewComponents(attempt.id),
          });
          if (!refreshed.ok) throw new Error("Queue entry refresh failed");
        } catch {
          return await finish("Your evidence is already submitted. The existing staff queue entry could not be refreshed; please contact staff if needed.");
        }
      }

      // The original instruction embed is inside the driver's private ticket.
      try {
        if (id(row.ticket_message_id)) await discord(`/channels/${threadId}/messages/${row.ticket_message_id}`, "PATCH", {
          allowed_mentions: { parse: [] }, embeds: [{
            title: "Lap verification ticket", color: 0x00d4ff,
            description: "Video evidence received. Awaiting staff review. You can discuss your submission here.",
            fields: [...lapFields(row),
              {name:"Evidence", value:"[Open submitted video message](" + proofUrl + ")", inline:false}],
            footer:{text:"ExO Engineer • Private lap verification"}, timestamp:row.created_at,
          }],
        });
      } catch { /* The saved attempt and private queue remain authoritative. */ }
      await finish("Evidence submitted for " + row.reference + ". Your lap is now awaiting staff review.");
    } catch {
      await finish("Could not complete evidence submission. Use the same video message to try again.");
    }
  }

  // Discord requires the initial acknowledgement quickly. Do the database/API
  // work in a hosted background task, then edit the private response.
  EdgeRuntime.waitUntil(process());
  return json({ type: 5, data: { flags: 64 } });
});
