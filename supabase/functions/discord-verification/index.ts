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

  // Separate administrator-only command registration route, using the dashboard
  // Add secret key option. Does not replace or remove other application commands.
  let adminKey = "";
  try { adminKey = JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}").default || ""; } catch { /* no key */ }
  if (!req.headers.has("x-signature-ed25519") && adminKey && req.headers.get("apikey") === adminKey) {
    let registration;
    try { registration = JSON.parse(new TextDecoder().decode(raw)); } catch { return json({ error: "Invalid request" }, 400); }
    if (registration?.action !== "register") return json({ error: "Invalid action" }, 400);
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
              embeds: [embed],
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
              savedMessage.components?.length)
            throw new Error("Queue message no longer matches the original pending entry");
          const refreshed = await discord(path, "PATCH", {
            allowed_mentions: {parse: []}, embeds: [embed],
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
