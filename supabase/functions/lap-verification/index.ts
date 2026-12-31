// JWT is verified with Supabase Auth inside this handler.
import { createClient } from "npm:@supabase/supabase-js@2";
import { addCurrentTicketStaff } from "../_shared/private-ticket-access.ts";
import { corsHeaders, isAllowedOrigin } from "../_shared/allowed-origin.js";

const baseHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "Vary": "Origin",
};
const env = (key: string) => Deno.env.get(key)?.trim() || "";
const isId = (id: unknown): id is string =>
  typeof id === "string" && /^[1-9][0-9]{0,19}$/.test(id);
const isUuid = (id: unknown): id is string =>
  typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
const isReference = (ref: unknown): ref is string =>
  typeof ref === "string" && /^EXO-[A-F0-9]{12}$/.test(ref);

// Discord markdown and pings must never be controlled by user data.
function plain(value: unknown, max = 180): string {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ")
    .slice(0, max).replace(/([\\*_~`|<>\[\]()#])/g, "\\$1").replace(/@/g, "@\u200b");
}

function publicRequest(row: any) {
  return {
    id: row.id,
    reference: row.reference,
    status: row.status,
    submission_message_id: row.submission_message_id,
    ticket_channel_id: row.ticket_channel_id,
    ticket_ready_at: row.ticket_ready_at,
    discordUrl: row.ticket_ready_at && isId(row.ticket_channel_id) && isId(row.submission_guild_id)
      ? `https://discord.com/channels/${row.submission_guild_id}/${row.ticket_channel_id}`
      : null,
  };
}

const knownErrors = new Set([
  "Your account is restricted from submitting lap verification requests.",
  "Accept the verification rules before submitting.",
  "Select a valid personal best and platform.",
  "Link your Discord account before submitting.",
  "Save your driver name, platform and gamertag in your Driver Profile first.",
  "Save your personal best online before submitting.",
  "Personal best not found. Refresh your saved records.",
  "The saved lap details have changed. Refresh and try again.",
  "Personal best contains invalid lap details.",
  "The saved lap time has changed or is invalid. Refresh and try again.",
  "This lap category already has an open request or this lap is already verified.",
  "You already have five open verification requests.",
  "Daily verification request limit reached. Try again later.",
  "No verification threshold is configured for this lap.",
  "This lap does not require verification.",
]);

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  const headers = corsHeaders(origin, baseHeaders);
  const respond = (message: string, status = 200, extra: Record<string, unknown> = {}) =>
    new Response(JSON.stringify({ message, ...extra }), { status, headers });
  if (!isAllowedOrigin(origin)) return respond("Request origin not allowed.", 403);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return respond("Method not allowed.", 405);

  try {
    const bearer = req.headers.get("Authorization");
    if (!bearer?.startsWith("Bearer ") || bearer.length < 20)
      return respond("Please sign in.", 401);
    const url = env("SUPABASE_URL");
    const service = env("SUPABASE_SERVICE_ROLE_KEY");
    const guild = env("DISCORD_GUILD_ID");
    const channel = env("DISCORD_SUBMISSIONS_CHANNEL_ID");
    const memberRole = env("DISCORD_MEMBER_ROLE_ID");
    const token = env("DISCORD_BOT_TOKEN");
    const botId = env("DISCORD_CLIENT_ID");
    if (!url || !service || !token || ![guild, channel, memberRole, botId].every(isId))
      return respond("Lap verification is not configured yet.", 503);

    const admin = createClient(url, service, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {fetch: (input, init) => fetch(input, {...init, signal: AbortSignal.timeout(10000)})},
    });
    const { data: { user }, error: authError } = await admin.auth.getUser(bearer.slice(7));
    if (authError || !user) return respond("Please sign in again.", 401);
    const suspended = await admin.rpc("driver_is_restricted", {p_user_id:user.id,p_feature:"full"});
    if (suspended.error || typeof suspended.data !== "boolean") return respond("Could not check account access.", 503);
    if (suspended.data) return respond("Your ExOPITWALL account is suspended.", 403);

    if (Number(req.headers.get("content-length") || 0) > 8192)
      return respond("Request is too large.", 413);
    const raw = await req.text();
    if (raw.length > 8192) return respond("Request is too large.", 413);
    let body: any;
    try { body = JSON.parse(raw); } catch { return respond("Invalid request.", 400); }
    if (!body || typeof body !== "object" || !["submit", "retry", "cancel", "threshold_access", "threshold_save"].includes(body.action))
      return respond("Invalid request.", 400);

    if (body.action === "submit") {
      const restricted = await admin.rpc("driver_is_restricted", {p_user_id:user.id,p_feature:"verification"});
      if (restricted.error || typeof restricted.data !== "boolean") return respond("Could not check verification access.", 503);
      if (restricted.data) return respond("Your account is restricted from submitting lap verification requests.", 403);
    }

    async function discord(path: string, method = "GET", payload?: unknown) {
      return fetch("https://discord.com/api/v10" + path, {
        method, redirect: "error", signal: AbortSignal.timeout(10000),
        headers: { Authorization: "Bot " + token, "Content-Type": "application/json" },
        ...(payload ? { body: JSON.stringify(payload) } : {}),
      });
    }

    // Threshold administration is separate from lap review. A Lap Verifier
    // may assess evidence but cannot change the community-wide thresholds.
    // The signed-in driver's linked Discord identity and current server roles
    // are checked on every action, including writes. No browser-provided roles.
    if (body.action === "threshold_access" || body.action === "threshold_save") {
      const linked = await admin.from("discord_links").select("discord_user_id")
        .eq("user_id", user.id).maybeSingle();
      if (linked.error) return respond("Could not check staff access. Try again.", 503);
      const actor = linked.data?.discord_user_id;
      let allowed = false;
      if (isId(actor)) {
        const [memberRes, rolesRes] = await Promise.all([
          discord(`/guilds/${guild}/members/${actor}`), discord(`/guilds/${guild}/roles`),
        ]);
        if (memberRes.status !== 404) {
          if (!memberRes.ok || !rolesRes.ok)
            return respond("Could not check staff access. Try again.", 503);
          const member = await memberRes.json(), roles = await rolesRes.json();
          if (member.user?.id === actor && !member.user?.bot && member.pending !== true &&
              Array.isArray(member.roles) && Array.isArray(roles)) {
            const staffNames = ["Pitwall Founder", "Pitwall Admin", "Pitwall Staff"];
            const excluded = [guild, memberRole, env("DISCORD_COMMUNITY_ROLE_ID"), env("DISCORD_VERIFIED_ROLE_ID")];
            allowed = staffNames.some(name => {
              const matches = roles.filter((r: any) => r.name === name && isId(r.id) && !r.managed);
              return matches.length === 1 && !excluded.includes(matches[0].id) && member.roles.includes(matches[0].id);
            });
          }
        }
      }
      if (body.action === "threshold_access") return respond("Staff access checked.", 200, {allowed});
      if (!allowed) return respond("Only authorised Pitwall staff can change verification thresholds.", 403);

      const creating = body.id === null;
      const validText = (v: unknown, max: number) => typeof v === "string" &&
        v.trim().length >= 1 && v.trim().length <= max && !/[\x00-\x1f\x7f]/.test(v);
      if ((!creating && (!isUuid(body.id) || !Number.isSafeInteger(body.revision) ||
            body.revision < 1 || body.revision >= 2147483647)) ||
          (creating && (body.revision !== null || body.enabled !== true ||
            !["Assetto Corsa Competizione", "Gran Turismo 7", "Le Mans Ultimate", "iRacing"].includes(body.game) ||
            !validText(body.carClass,100) || !validText(body.track,160) ||
            !["Dry","Damp","Wet"].includes(body.conditions))) ||
          !Number.isSafeInteger(body.thresholdMs) || body.thresholdMs < 1 || body.thresholdMs > 59999999 ||
          typeof body.enabled !== "boolean") {
        return respond("Enter a valid simulator, class, circuit, condition and lap time.", 400);
      }
      const result = await admin.rpc("save_lap_verification_threshold", {
        p_id: creating ? null : body.id,
        p_expected_revision: creating ? null : body.revision,
        p_game: creating ? body.game : null,
        p_car_class: creating ? body.carClass.trim() : null,
        p_track: creating ? body.track.trim() : null,
        p_conditions: creating ? body.conditions : null,
        p_threshold_ms: body.thresholdMs,
        p_enabled: body.enabled,
        p_actor_user_id: user.id,
        p_actor_discord_id: actor,
      });
      if (result.error) {
        if (result.error.code === "23505") return respond("A threshold already exists for this category. Edit the existing entry.", 409);
        if (["This threshold has changed. Refresh before saving.",
             "Your Discord connection has changed. Refresh and try again.",
             "Enter a valid verification threshold.",
             "Select a valid simulator, class, circuit and condition."].includes(result.error.message))
          return respond(result.error.message, 409);
        return respond("Could not save the threshold. Try again.", 503);
      }
      const saved = Array.isArray(result.data) ? result.data[0] : result.data;
      if (!isUuid(saved?.id)) return respond("Could not confirm the saved threshold. Refresh before retrying.", 503);
      return respond("Verification threshold saved.", 200, {threshold: saved});
    }

    const detailKeys = ["game", "carClass", "track", "car", "conditions", "lap"];
    if (body.action === "submit" && (typeof body.recordId !== "string" || !body.recordId || body.recordId.length > 128 ||
        !["PS5", "Xbox", "PC"].includes(body.platform) || body.rulesAccepted !== true ||
        !Number.isSafeInteger(body.lapMs) || body.lapMs <= 0 || body.lapMs > 59999999 ||
        !body.details || detailKeys.some(k => typeof body.details[k] !== "string" || body.details[k].length > 200)))
      return respond("Select a saved personal best, platform and accept the verification rules.", 400);

    // Keep a unique temporary name only until the thread ID is durably saved.
    // Finished tickets show the saved platform gamertag, not the reference.
    const temporaryThreadName = (r: any) => "lap-" + r.reference.toLowerCase().slice(4);
    function displayThreadName(r: any): string {
      const tag = Array.from(String(r.gamertag ?? "")
        .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ")
        .trim()).slice(0, 90).join("");
      // Reserve the temporary-name pattern for crash recovery.
      return /^lap-[a-f0-9]{12}$/i.test(tag) ? "Driver " + tag : tag || "Driver";
    }
    const isPrivateBotThread = (t: any) => isId(t?.id) && t.guild_id === guild &&
      t.type === 12 && t.parent_id === channel && t.owner_id === botId &&
      t.thread_metadata?.invitable === false;
    const validTemporaryThread = (t: any, r: any) =>
      isPrivateBotThread(t) && t.name === temporaryThreadName(r);
    const validStoredThread = (t: any, r: any) =>
      isPrivateBotThread(t) && isId(r.ticket_channel_id) && t.id === r.ticket_channel_id &&
      (!r.ticket_parent_id || r.ticket_parent_id === channel);

    // Only the signed-in owner can retry or cancel their request.
    let row: any;
    if (body.action !== "submit") {
      if (!isUuid(body.requestId)) return respond("Invalid verification request.", 400);
      const found = await admin.from("lap_verification_requests").select("*")
        .eq("id", body.requestId).eq("user_id", user.id).maybeSingle();
      if (found.error) return respond("Could not load your request. Try again.", 503);
      if (!found.data) return respond("Verification request not found.", 404);
      row = found.data;
      if (row.status !== "awaiting_proof" && !(body.action === "cancel" && row.status === "rejected"))
        return respond("This request is no longer awaiting proof.", 409);
      if (body.action === "cancel") {
        const cancelled = await admin.rpc("cancel_lap_verification_ticket", {
          p_user_id: user.id, p_request_id: row.id,
        });
        if (cancelled.error || !cancelled.data?.[0])
          return respond("The ticket is being opened or its status has changed. Wait a moment and try again.", 409);
        row = cancelled.data[0];
        let closed = !row.ticket_channel_id;
        if (isId(row.ticket_channel_id)) {
          try {
            const found = await discord(`/channels/${row.ticket_channel_id}`);
            if (found.status === 404) closed = true;
            else if (found.ok) {
              const thread = await found.json();
              if (validStoredThread(thread, row)) {
                if (thread.thread_metadata.archived) {
                  const opened = await discord(`/channels/${thread.id}`, "PATCH", {archived: false});
                  if (!opened.ok) throw new Error("Could not open archived ticket");
                }
                const removed = await discord(`/channels/${thread.id}/thread-members/${row.discord_user_id}`, "DELETE");
                if (removed.ok || removed.status === 404) {
                  const archived = await discord(`/channels/${thread.id}`, "PATCH", {locked: true, archived: true});
                  closed = archived.ok;
                }
              }
            }
          } catch { /* The request is cancelled; staff can close an interrupted ticket. */ }
        }
        // Only legacy posts in the known parent channel may be removed.
        const legacyId = row.legacy_submission_message_id ||
          (row.submission_channel_id === channel ? row.submission_message_id : null);
        if (isId(legacyId)) {
          try { await discord(`/channels/${channel}/messages/${legacyId}`, "DELETE"); } catch { /* best effort */ }
        }
        if (closed) await admin.from("lap_verification_requests").update({ticket_closed_at: new Date().toISOString()})
          .eq("id", row.id).eq("status", "cancelled");
        return respond(closed ? "Verification request cancelled." :
          "Request cancelled. The Discord ticket still needs to be closed by staff.", 200,
          { request: publicRequest(row) });
      }
    }

    const link = await admin.from("discord_links").select("discord_user_id")
      .eq("user_id", user.id).maybeSingle();
    if (link.error) return respond("Could not check your Discord link. Try again.", 503);
    if (!isId(link.data?.discord_user_id))
      return respond("Link Discord in your Driver Profile first.", 409);
    const discordId = link.data.discord_user_id;
    if (row && row.discord_user_id !== discordId)
      return respond("This request belongs to your previous Discord connection. Cancel it before submitting again.", 409);

    const memberResponse = await discord(`/guilds/${guild}/members/${discordId}`);
    if (memberResponse.status === 404)
      return respond("Join the ExO PITWALL Discord server before requesting verification.", 409);
    if (!memberResponse.ok) return respond("Could not check your Discord membership. Try again.", 503);
    const member = await memberResponse.json();
    if (member.user?.id !== discordId || member.user?.bot || member.pending !== false)
      return respond("Accept the rules in the ExO PITWALL Discord server first.", 409);
    if (!Array.isArray(member.roles) || !member.roles.includes(memberRole))
      return respond("Wait for your Pitwall Member role to appear in Discord, then try again.", 409);

    // Confirm the configured destination is a text channel in the intended server.
    const channelResponse = await discord(`/channels/${channel}`);
    if (!channelResponse.ok) return respond("The Discord submission channel is unavailable. Try again.", 503);
    const destination = await channelResponse.json();
    if (destination.id !== channel || destination.guild_id !== guild || destination.type !== 0 ||
        destination.name !== "lap-submissions")
      return respond("The Discord submission channel needs to be configured.", 503);

    if (body.action === "submit") {
      const details = Object.fromEntries(detailKeys.map(k => [k, body.details[k]]));
      const created = await admin.rpc("create_lap_verification_request", {
        p_user_id: user.id, p_discord_user_id: discordId, p_record_id: body.recordId,
        p_platform: body.platform, p_expected_lap_ms: body.lapMs,
        p_rules_accepted: true, p_expected_details: details,
      });
      if (created.error) {
        if (knownErrors.has(created.error.message)) return respond(created.error.message, 409);
        if (created.error.code === "23505") return respond("A request already exists. Refresh your personal bests.", 409);
        return respond("Could not create the verification request. Try again.", 503);
      }
      row = Array.isArray(created.data) ? created.data[0] : created.data;
      if (!row || !isUuid(row.id) || !isReference(row.reference))
        return respond("Could not confirm the request. Refresh before trying again.", 503);
    }

    if (row.ticket_ready_at && isId(row.ticket_channel_id))
      return respond("Your private ticket is ready.", 200, {request: publicRequest(row)});
    if (!isReference(row.reference)) return respond("Invalid request reference.", 500);

    const claimed = await admin.rpc("claim_lap_verification_ticket", {
      p_user_id: user.id, p_request_id: row.id,
    });
    if (claimed.error) return respond("Request saved. Could not start the private ticket; retry shortly.", 202,
      {request: publicRequest(row), deliveryPending: true});
    if (!claimed.data?.[0])
      return respond("Your request is saved. A ticket may already be opening; try again shortly.", 202,
        {request: publicRequest(row), deliveryPending: true});
    row = claimed.data[0];
    const lease = row.ticket_lease_token;
    let retrySeconds = 30;
    let failure = "Could not open your private Discord ticket. Try again shortly.";
    let ready = false;

    async function updateTicket(values: Record<string, unknown>) {
      const saved = await admin.from("lap_verification_requests").update(values)
        .eq("id", row.id).eq("status", "awaiting_proof").eq("ticket_lease_token", lease)
        .select("*").maybeSingle();
      if (saved.error || !saved.data) throw new Error("Ticket update interrupted");
      row = saved.data;
    }
    async function checkLease() {
      const current = await admin.from("lap_verification_requests").select("status,ticket_lease_token,ticket_lease_until")
        .eq("id", row.id).maybeSingle();
      if (current.error || current.data?.status !== "awaiting_proof" ||
          current.data.ticket_lease_token !== lease || Date.parse(current.data.ticket_lease_until) - Date.now() < 15000)
        throw new Error("Ticket lease no longer active");
      const linked = await admin.from("discord_links").select("discord_user_id").eq("user_id", row.user_id).maybeSingle();
      if (linked.error || linked.data?.discord_user_id !== row.discord_user_id)
        throw new Error("Discord account no longer linked");
    }
    async function requireOk(response: Response) {
      if (response.ok) return response;
      if (response.status === 429) {
        const info = await response.json().catch(() => ({}));
        retrySeconds = Math.max(30, Math.ceil(Number(info.retry_after) || Number(response.headers.get("Retry-After")) || 30) + 1);
        failure = "Discord is busy. Your request is saved; retry when the wait has passed.";
      } else if (response.status === 403) {
        failure = "ExO Engineer could not open the private ticket. Staff need to check its thread permissions.";
      }
      throw new Error("Discord ticket request failed");
    }

    // Recover an interrupted opening by searching for the unique bot-owned
    // ticket name before creating another thread. Search the private archives
    // only for retries, and fail safely if a bounded search cannot establish
    // that there is no existing thread.
    async function recoverThread() {
      const active = await (await requireOk(await discord(`/guilds/${guild}/threads/active`))).json();
      if (!Array.isArray(active.threads)) throw new Error("Could not list active threads");
      const candidates = active.threads.filter((t: any) => validTemporaryThread(t, row));
      if (candidates.length > 1) throw new Error("Duplicate ticket names require staff review");
      if (candidates.length === 1) return candidates[0];
      let before = "";
      for (let i = 0; i < 5; i++) {
        const page = await (await requireOk(await discord(`/channels/${channel}/threads/archived/private?limit=100${before}`))).json();
        if (!Array.isArray(page.threads)) throw new Error("Could not list private archives");
        const match = page.threads.filter((t: any) => validTemporaryThread(t, row));
        if (match.length > 1) throw new Error("Duplicate archived tickets");
        if (match.length === 1) return match[0];
        if (!page.has_more) return null;
        const last = page.threads.at(-1)?.thread_metadata?.archive_timestamp;
        if (!last || !Number.isFinite(Date.parse(last))) throw new Error("Could not safely search archives");
        if (Date.parse(last) < Date.parse(row.created_at)) return null;
        before = "&before=" + encodeURIComponent(last);
      }
      throw new Error("Ticket history needs staff review");
    }

    try {
      let thread: any = null;
      if (isId(row.ticket_channel_id)) {
        const existing = await discord(`/channels/${row.ticket_channel_id}`);
        if (existing.status !== 404) {
          thread = await (await requireOk(existing)).json();
          if (!validStoredThread(thread, row)) throw new Error("Existing ticket is not a private ExO thread");
        }
      }
      if (!thread && Number(row.ticket_attempts) > 1) thread = await recoverThread();
      if (!thread) {
        await checkLease();
        thread = await (await requireOk(await discord(`/channels/${channel}/threads`, "POST", {
          name: temporaryThreadName(row), type: 12, invitable: false, auto_archive_duration: 1440,
        }))).json();
        if (!validTemporaryThread(thread, row)) throw new Error("Discord did not return a private ticket");
      }
      if (row.ticket_channel_id !== thread.id) {
        if (!validTemporaryThread(thread, row)) throw new Error("Invalid temporary private ticket");
        await updateTicket({ticket_channel_id: thread.id, ticket_parent_id: channel, ticket_message_id: null});
      }
      if (!validStoredThread(thread, row)) throw new Error("Invalid stored private ticket");
      if (thread.thread_metadata?.archived) {
        await checkLease();
        await requireOk(await discord(`/channels/${thread.id}`, "PATCH", {archived: false}));
      }

      // A saved Discord ID, not the visible name, identifies each request.
      // Multiple drivers (or multiple laps) can safely use the same gamertag.
      const displayName = displayThreadName(row);
      if (thread.name !== displayName) {
        await checkLease();
        const renamed = await (await requireOk(await discord(
          `/channels/${thread.id}`, "PATCH", {name: displayName},
        ))).json();
        if (!validStoredThread(renamed, row) || renamed.name !== displayName)
          throw new Error("Could not confirm ticket name");
      }

      // Send the bot's instructions before inviting the driver; retries can
      // find this exact message without duplicating tickets or exposing a PB.
      let messageId = row.ticket_message_id;
      if (!isId(messageId)) {
        const messages = await (await requireOk(await discord(`/channels/${thread.id}/messages?limit=25`))).json();
        const previous = Array.isArray(messages) && messages.find((m: any) =>
          m.author?.id === botId && m.channel_id === thread.id &&
          m.embeds?.some((e: any) => e.title === "Lap verification ticket" &&
            e.fields?.some((f: any) => f.name === "Reference" && f.value === row.reference)));
        if (previous && isId(previous.id)) messageId = previous.id;
        else {
          await checkLease();
          const posted = await (await requireOk(await discord(`/channels/${thread.id}/messages`, "POST", {
            nonce: row.reference + "-T", enforce_nonce: true, allowed_mentions: {parse: []},
            embeds: [{
              title: "Lap verification ticket", color: 0x00d4ff,
              description: "Post one full, unedited lap video or a YouTube, Twitch or Streamable link here. Right-click your video message (or use its three-dot menu) → Apps → Submit Lap Evidence. Staff will review your recording.",
              fields: [
                {name:"Driver",value:plain(row.driver_name),inline:true},
                {name:"Lap time",value:plain(row.lap_time),inline:true},
                {name:"Simulator",value:plain(row.game),inline:false},
                {name:"Circuit",value:plain(row.track),inline:true},
                {name:"Car class",value:plain(row.car_class),inline:true},
                {name:"Car",value:plain(row.car),inline:false},
                {name:"Conditions",value:plain(row.conditions),inline:true},
                {name:"Platform",value:plain(row.platform),inline:true},
                {name:"Gamertag",value:plain(row.gamertag),inline:false},
                {name:"Reference",value:row.reference,inline:false},
              ],
              footer:{text:"ExO Engineer • Private lap verification"},
              timestamp:row.created_at,
            }],
          }))).json();
          if (!isId(posted.id) || posted.channel_id !== thread.id || posted.author?.id !== botId)
            throw new Error("Could not confirm ticket message");
          messageId = posted.id;
        }
        await updateTicket({ticket_message_id: messageId});
      }
      await checkLease();
      await requireOk(await discord(`/channels/${thread.id}/thread-members/${discordId}`, "PUT"));
      // Invite active role holders directly; Discord role IDs are never hardcoded.
      await addCurrentTicketStaff(async (path,method,payload)=>{
        const response=await requireOk(await discord(path,method,payload));
        return response.status===204?null:await response.json();
      },guild,thread.id,discordId,"lap",[guild,memberRole,env("DISCORD_COMMUNITY_ROLE_ID"),env("DISCORD_VERIFIED_ROLE_ID")],checkLease);


      // Preserve the ID of the original public test post until deletion has
      // succeeded. New requests never publish their lap details in the parent.
      const legacy = row.submission_channel_id === channel && row.submission_guild_id === guild &&
        isId(row.submission_message_id) ? row.submission_message_id : row.legacy_submission_message_id;
      await updateTicket({
        ticket_ready_at: new Date().toISOString(),
        ticket_last_error: null, ticket_next_attempt_at: null,
        submission_message_id: messageId, submission_channel_id: thread.id, submission_guild_id: guild,
        ...(isId(legacy) ? {
          legacy_submission_message_id: legacy, legacy_submission_channel_id: channel, legacy_submission_guild_id: guild,
        } : {}),
        ticket_lease_token: null, ticket_lease_until: null,
      });
      ready = true;

      if (isId(legacy)) {
        try {
          const deleted = await discord(`/channels/${channel}/messages/${legacy}`, "DELETE");
          if (deleted.ok || deleted.status === 404)
            await admin.from("lap_verification_requests").update({
              legacy_submission_message_id: null, legacy_submission_channel_id: null, legacy_submission_guild_id: null,
            }).eq("id", row.id).eq("legacy_submission_message_id", legacy);
        } catch { /* the driver's private ticket remains usable */ }
      }
      return respond("Your private verification ticket is ready.", 200, {request: publicRequest(row)});
    } catch {
      if (!ready) {
        const reset = await admin.from("lap_verification_requests").update({
          ticket_lease_token: null, ticket_lease_until: null,
          ticket_next_attempt_at: new Date(Date.now() + retrySeconds * 1000).toISOString(),
          ticket_last_error: failure,
        }).eq("id", row.id).eq("ticket_lease_token", lease).select("*").maybeSingle();
        if (reset.data) row = reset.data;
      }
      return respond(failure, 202, {request: publicRequest(row), deliveryPending: true});
    }
  } catch {
    return respond("Could not complete the request. Try again.", 503);
  }
});
