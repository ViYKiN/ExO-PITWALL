import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, isAllowedOrigin } from "../_shared/allowed-origin.js";

const baseHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-region, x-supabase-api-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "Vary": "Origin",
};

function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function randomValue() {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

async function sha256(value: string) {
  return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}

async function discordRequest(url: string, options: RequestInit) {
  return fetch(url, { ...options, signal: AbortSignal.timeout(12000), redirect: "error" });
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  const headers = corsHeaders(origin, baseHeaders);
  const respond = (message: string, status = 200, data: Record<string, unknown> = {}) =>
    new Response(JSON.stringify({ message, ...data }), { status, headers });
  if (!isAllowedOrigin(origin)) return respond("Request origin not allowed.", 403);
  const redirectUri = origin! + "/discord-link";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return respond("Method not allowed.", 405);

  try {
    const bearer = req.headers.get("Authorization");
    if (!bearer?.startsWith("Bearer ")) return respond("Please sign in.", 401);
    const url = Deno.env.get("SUPABASE_URL");
    const adminKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const clientId = Deno.env.get("DISCORD_CLIENT_ID")?.trim();
    const clientSecret = Deno.env.get("DISCORD_CLIENT_SECRET")?.trim();
    if (!url || !adminKey || !clientId || !clientSecret || !/^\d{17,20}$/.test(clientId)) {
      return respond("Discord linking is not configured yet.", 503);
    }

    const admin = createClient(url, adminKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await admin.auth.getUser(bearer.slice(7));
    if (authError || !user) return respond("Please sign in again.", 401);
    const suspended = await admin.rpc("driver_is_restricted", {p_user_id:user.id,p_feature:"full"});
    if (suspended.error || typeof suspended.data !== "boolean") return respond("Could not check account access.", 503);
    if (suspended.data) return respond("Your ExOPITWALL account is suspended.", 403);

    if (Number(req.headers.get("content-length") || 0) > 8192) return respond("Request is too large.", 413);
    const raw = await req.text();
    if (raw.length > 8192) return respond("Request is too large.", 413);
    let body;
    try { body = JSON.parse(raw); } catch { return respond("Invalid request.", 400); }
    if (!body || typeof body !== "object") return respond("Invalid request.", 400);

    if (body.action === "start") {
      const existing = await admin.from("discord_links").select("user_id").eq("user_id", user.id).maybeSingle();
      if (existing.error) return respond("Could not check Discord connection. Try again.", 500);
      if (existing.data) return respond("Your Discord account is already linked.", 409);
      const state = randomValue();
      const verifier = randomValue();
      const expiry = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      const pending = await admin.from("discord_link_attempts").upsert({
        user_id: user.id,
        state_hash: await sha256(state),
        code_verifier: verifier,
        expires_at: expiry,
      }, { onConflict: "user_id" });
      if (pending.error) return respond("Could not start Discord linking. Try again.", 500);

      const authUrl = new URL("https://discord.com/oauth2/authorize");
      authUrl.search = new URLSearchParams({
        client_id: clientId,
        response_type: "code",
        redirect_uri: redirectUri,
        scope: "identify",
        state,
        code_challenge: await sha256(verifier),
        code_challenge_method: "S256",
        prompt: "consent",
      }).toString();
      return respond("Continue to Discord.", 200, { authorizationUrl: authUrl.toString(), state });
    }

    if (body.action === "finish") {
      const { state, code } = body;
      if (typeof state !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(state) ||
          typeof code !== "string" || !code || code.length > 2048) {
        return respond("Invalid Discord authorization. Start again.", 400);
      }
      // Atomically consume an unexpired attempt belonging to this signed-in user.
      const attempt = await admin.from("discord_link_attempts").delete()
        .eq("user_id", user.id).eq("state_hash", await sha256(state))
        .gt("expires_at", new Date().toISOString()).select("code_verifier").maybeSingle();
      if (attempt.error) return respond("Could not verify Discord linking. Try again.", 500);
      if (!attempt.data) return respond("This Discord link request has expired or was already used. Start again.", 400);

      const tokenResponse = await discordRequest("https://discord.com/api/oauth2/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: "authorization_code",
          code,
          redirect_uri: redirectUri,
          code_verifier: attempt.data.code_verifier,
        }),
      });
      if (!tokenResponse.ok) return respond("Discord could not confirm the connection. Start again.", 400);
      const token = await tokenResponse.json();
      if (typeof token.access_token !== "string" || !token.access_token ||
          String(token.token_type).toLowerCase() !== "bearer" ||
          !String(token.scope || "").split(/\s+/).includes("identify")) {
        return respond("Discord did not grant the required permission.", 400);
      }

      let identity;
      try {
        const profile = await discordRequest("https://discord.com/api/v10/users/@me", {
          headers: { Authorization: "Bearer " + token.access_token },
        });
        if (!profile.ok) return respond("Could not verify your Discord identity. Start again.", 400);
        identity = await profile.json();
      } finally {
        // Only the immutable Discord ID and username are retained. Discard the temporary grant.
        try {
          await discordRequest("https://discord.com/api/oauth2/token/revoke", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              client_id: clientId,
              client_secret: clientSecret,
              token: token.access_token,
              token_type_hint: "access_token",
            }),
          });
        } catch { /* No tokens are stored even if revocation is temporarily unavailable. */ }
      }

      if (typeof identity?.id !== "string" || !/^[1-9]\d{0,19}$/.test(identity.id) ||
          typeof identity.username !== "string" || !identity.username || identity.username.length > 80) {
        return respond("Discord returned an invalid identity. Start again.", 400);
      }
      const result = await admin.from("discord_links").insert({
        user_id: user.id,
        discord_user_id: identity.id,
        discord_username: identity.username,
      });
      if (result.error?.code === "23505") return respond("This Discord account or driver account is already linked.", 409);
      if (result.error) return respond("Could not save your Discord connection. Try again.", 500);
      return respond("Discord account linked successfully.");
    }

    if (body.action === "unlink") {
      const pending = await admin.from("discord_link_attempts").delete().eq("user_id", user.id);
      if (pending.error) return respond("Could not clear pending Discord requests. Try again.", 500);
      const result = await admin.from("discord_links").delete().eq("user_id", user.id);
      if (result.error) return respond("Could not unlink your Discord account. Try again.", 500);
      return respond("Discord account unlinked.");
    }

    return respond("Unknown action.", 400);
  } catch {
    // Do not log tokens, codes, secrets or personal data.
    return respond("Discord linking could not be completed. Please try again.", 500);
  }
});
