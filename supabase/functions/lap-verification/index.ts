// Development website only. JWT is verified with Supabase Auth inside this handler.
import { createClient } from "npm:@supabase/supabase-js@2";

const origin = "http://localhost:5174";
const headers = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "Vary": "Origin",
};
const respond = (message: string, status = 200, extra: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ message, ...extra }), { status, headers });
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
    discordUrl: isId(row.submission_message_id) && isId(row.submission_guild_id) && isId(row.submission_channel_id)
      ? `https://discord.com/channels/${row.submission_guild_id}/${row.submission_channel_id}/${row.submission_message_id}`
      : null,
  };
}

const knownErrors = new Set([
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
]);

Deno.serve(async (req) => {
  if (req.headers.get("Origin") !== origin) return respond("Request origin not allowed.", 403);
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
    });
    const { data: { user }, error: authError } = await admin.auth.getUser(bearer.slice(7));
    if (authError || !user) return respond("Please sign in again.", 401);

    if (Number(req.headers.get("content-length") || 0) > 8192)
      return respond("Request is too large.", 413);
    const raw = await req.text();
    if (raw.length > 8192) return respond("Request is too large.", 413);
    let body: any;
    try { body = JSON.parse(raw); } catch { return respond("Invalid request.", 400); }
    if (!body || typeof body !== "object" || !["submit", "retry", "cancel"].includes(body.action))
      return respond("Invalid request.", 400);

    async function discord(path: string, method = "GET", payload?: unknown) {
      return fetch("https://discord.com/api/v10" + path, {
        method, redirect: "error", signal: AbortSignal.timeout(10000),
        headers: { Authorization: "Bot " + token, "Content-Type": "application/json" },
        ...(payload ? { body: JSON.stringify(payload) } : {}),
      });
    }

    const detailKeys = ["game", "carClass", "track", "car", "conditions", "lap"];
    if (body.action === "submit" && (typeof body.recordId !== "string" || !body.recordId || body.recordId.length > 128 ||
        !["PS5", "Xbox", "PC"].includes(body.platform) || body.rulesAccepted !== true ||
        !Number.isSafeInteger(body.lapMs) || body.lapMs <= 0 || body.lapMs > 59999999 ||
        !body.details || detailKeys.some(k => typeof body.details[k] !== "string" || body.details[k].length > 200)))
      return respond("Select a saved personal best, platform and accept the verification rules.", 400);

    // Only the signed-in owner can retry or cancel their request.
    let row: any;
    if (body.action !== "submit") {
      if (!isUuid(body.requestId)) return respond("Invalid verification request.", 400);
      const found = await admin.from("lap_verification_requests").select("*")
        .eq("id", body.requestId).eq("user_id", user.id).maybeSingle();
      if (found.error) return respond("Could not load your request. Try again.", 503);
      if (!found.data) return respond("Verification request not found.", 404);
      row = found.data;
      if (row.status !== "awaiting_proof")
        return respond("This request is no longer awaiting proof.", 409);
      if (body.action === "cancel") {
        const cancelled = await admin.from("lap_verification_requests")
          .update({ status: "cancelled" }).eq("id", row.id).eq("user_id", user.id)
          .eq("status", "awaiting_proof").select("*").maybeSingle();
        if (cancelled.error || !cancelled.data) return respond("Could not cancel. Refresh and try again.", 409);
        row = cancelled.data;
        // Best effort: remove only the message this bot created for this request.
        let removed = !row.submission_message_id;
        if (isId(row.submission_message_id) && row.submission_guild_id === guild && isId(row.submission_channel_id)) {
          try {
            const deleted = await discord(`/channels/${row.submission_channel_id}/messages/${row.submission_message_id}`, "DELETE");
            removed = deleted.ok || deleted.status === 404;
          } catch { /* Cancellation remains recorded even if Discord is unavailable. */ }
        }
        return respond(removed ? "Verification request cancelled." :
          "Request cancelled. The Discord post could not be removed.", 200,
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
    if (destination.id !== channel || destination.guild_id !== guild || ![0, 5].includes(destination.type))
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

    if (isId(row.submission_message_id))
      return respond("Verification request sent to Discord.", 200, { request: publicRequest(row) });
    if (!isReference(row.reference)) return respond("Invalid request reference.", 500);

    // Same nonce for retries: Discord returns an existing recent message rather than duplicating it.
    // The request is already stored if Discord fails, so the website can offer retry.
    let messageId: string | null = null;
    try {
      const posted = await discord(`/channels/${channel}/messages`, "POST", {
        nonce: row.reference, enforce_nonce: true, allowed_mentions: { parse: [] },
        embeds: [{
          title: "Lap verification request",
          color: 0x00d4ff,
          description: "Awaiting video evidence. This lap is not verified yet.",
          fields: [
            { name: "Driver", value: plain(row.driver_name), inline: true },
            { name: "Lap time", value: plain(row.lap_time), inline: true },
            { name: "Simulator", value: plain(row.game), inline: false },
            { name: "Circuit", value: plain(row.track), inline: true },
            { name: "Car class", value: plain(row.car_class), inline: true },
            { name: "Car", value: plain(row.car), inline: false },
            { name: "Conditions", value: plain(row.conditions), inline: true },
            { name: "Platform", value: plain(row.platform), inline: true },
            { name: "Reference", value: row.reference, inline: false },
          ],
          footer: { text: "ExO Engineer • ExOPITWALL" },
          timestamp: row.created_at,
        }],
      });
      if (posted.ok) {
        const message = await posted.json();
        if (isId(message.id) && message.channel_id === channel && message.author?.id === botId)
          messageId = message.id;
      }
    } catch { /* Stored request can be retried. */ }

    if (!messageId)
      return respond("Request saved. Discord delivery failed; use Retry Discord post.", 202,
        { request: publicRequest(row), deliveryPending: true });

    const saved = await admin.from("lap_verification_requests")
      .update({ submission_message_id: messageId, submission_guild_id: guild, submission_channel_id: channel }).eq("id", row.id).eq("user_id", user.id)
      .eq("status", "awaiting_proof").is("submission_message_id", null).select("*").maybeSingle();
    if (saved.error || !saved.data) {
      // Handle a concurrent retry or cancellation without marking an unsaved post as delivered.
      const current = await admin.from("lap_verification_requests").select("*")
        .eq("id", row.id).eq("user_id", user.id).maybeSingle();
      if (current.data?.submission_message_id === messageId && current.data?.status === "awaiting_proof")
        return respond("Verification request sent to Discord.", 200, { request: publicRequest(current.data) });
      if (current.data?.status === "cancelled" || (current.data?.submission_message_id && current.data.submission_message_id !== messageId)) {
        try { await discord(`/channels/${channel}/messages/${messageId}`, "DELETE"); } catch { /* no retry here */ }
      }
      if (current.data?.status === "cancelled") return respond("This request was cancelled.", 409);
      return respond("Request saved, but Discord delivery could not be confirmed. Refresh before retrying.", 202,
        { request: publicRequest(current.data || row), deliveryPending: true });
    }

    return respond("Verification request sent to Discord.", 200,
      { request: publicRequest(saved.data) });
  } catch {
    return respond("Could not complete the request. Try again.", 503);
  }
});
