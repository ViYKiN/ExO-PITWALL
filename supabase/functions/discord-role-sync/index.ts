// Dashboard deployment: Verify JWT with legacy secret must be OFF for this function only.
import { createClient } from "npm:@supabase/supabase-js@2";

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

const env = (name: string) => Deno.env.get(name) || "";
const isDiscordId = (id: unknown): id is string =>
  typeof id === "string" && /^[1-9][0-9]{0,19}$/.test(id);

class DiscordFailure extends Error {
  status: number;
  code: number;
  retryAfter: number;
  constructor(status: number, code = 0, retryAfter = 0) {
    super("Discord API returned " + status + (code ? " (code " + code + ")" : ""));
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}
class JobChanged extends Error {}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  // The dashboard's Add secret key option sends the project's default secret as apikey.
  let secretKey: string | undefined;
  try { secretKey = JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}").default; }
  catch { return json({ error: "Server authentication is not configured" }, 503); }
  const scheduledKey = env("DISCORD_ROLE_SYNC_SECRET");
  const scheduled = /^[A-Za-z0-9+/]{43}=$/.test(scheduledKey) &&
    req.headers.get("x-exo-role-sync") === scheduledKey;
  if (typeof secretKey !== "string" || !secretKey ||
      (!scheduled && req.headers.get("apikey") !== secretKey)) {
    return json({ error: "Secret key required" }, 403);
  }

  const guild = env("DISCORD_GUILD_ID");
  const clientId = env("DISCORD_CLIENT_ID");
  const token = env("DISCORD_BOT_TOKEN");
  const community = env("DISCORD_COMMUNITY_ROLE_ID");
  const memberRole = env("DISCORD_MEMBER_ROLE_ID");
  const verified = env("DISCORD_VERIFIED_ROLE_ID");
  const url = env("SUPABASE_URL");
  const adminKey = env("SUPABASE_SERVICE_ROLE_KEY") || secretKey;

  if (![guild, clientId, community, memberRole, verified].every(isDiscordId) ||
      new Set([guild, community, memberRole, verified]).size !== 4 || !token || !url) {
    return json({ error: "Discord role configuration is incomplete" }, 503);
  }

  const db = createClient(url, adminKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(8000) }) },
  });

  async function discord(path: string, method = "GET") {
    const res = await fetch("https://discord.com/api/v10" + path, {
      method,
      headers: {
        Authorization: "Bot " + token,
        ...(method !== "GET" ? { "X-Audit-Log-Reason": "ExOPITWALL website account role sync" } : {}),
      },
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      let data: any = {};
      try { data = await res.json(); } catch { /* no JSON */ }
      const code = Number(data.code) || 0;
      const retryAfter = Math.max(0, Number(data.retry_after) || 0,
        Number(res.headers.get("Retry-After")) || 0);
      throw new DiscordFailure(res.status, code, retryAfter);
    }
    return res.status === 204 ? null : await res.json();
  }

  // Verify role IDs, names and hierarchy before any role changes.
  async function checkConfiguration() {
    const bot = await discord("/users/@me");
    if (!bot?.bot || bot.id !== clientId) throw new Error("Bot token does not match the application");
    const [roles, botMember] = await Promise.all([
      discord("/guilds/" + guild + "/roles"),
      discord("/guilds/" + guild + "/members/" + clientId),
    ]);
    if (!Array.isArray(roles) || !Array.isArray(botMember?.roles))
      throw new Error("Could not read bot roles");
    const botRoles = roles.filter((r: any) => botMember.roles.includes(r.id));
    const everyone = roles.find((r: any) => r.id === guild);
    const highest = Math.max(0, ...botRoles.map((r: any) => Number(r.position)));
    const permissions = [everyone, ...botRoles].filter(Boolean)
      .reduce((p: bigint, r: any) => p | BigInt(r.permissions), 0n);
    if (!(permissions & (1n << 28n)) || (permissions & 8n))
      throw new Error("Bot must have Manage Roles without Administrator");
    for (const [id, name] of [[community, "Community Member"], [memberRole, "Pitwall Member"], [verified, "Verified Driver"]]) {
      const role = roles.find((r: any) => r.id === id);
      if (!role || role.name !== name || role.managed || role.position >= highest ||
          (BigInt(role.permissions) & ~permissions) !== 0n) {
        throw new Error("Check the " + name + " role and its position");
      }
    }
  }

  // Recheck the lease and revision before each write to Discord.
  async function checkJob(job: any) {
    const { data, error } = await db.from("discord_role_jobs")
      .select("revision,desired_linked,lease_until,lease_token")
      .eq("discord_user_id", job.discord_user_id).maybeSingle();
    if (error) throw new Error("Could not confirm the queued role change");
    if (!data || data.lease_token !== job.lease_token ||
        String(data.revision) !== String(job.revision) ||
        data.desired_linked !== job.desired_linked ||
        Date.parse(data.lease_until) - Date.now() < 15000)
      throw new JobChanged();
  }

  const summary = {
    ok: true, processed: 0, synced: 0, rolesAdded: 0, rolesRemoved: 0,
    waitingForServer: 0, waitingForRules: 0, retry: 0, changed: 0,
    errors: [] as string[],
  };
  const started = Date.now();
  let configured = false;
  const noMember = (err: unknown) =>
    err instanceof DiscordFailure && err.status === 404 && err.code === 10007;

  for (let i = 0; i < 8 && Date.now() - started < 35000; i++) {
    const claim = await db.rpc("claim_discord_role_job");
    if (claim.error) return json({ ...summary, ok: false, error: "Could not claim a queued account" }, 502);
    const job = claim.data?.[0];
    if (!job) break;

    summary.processed++;
    let status = "synced";
    let delay = 3600;
    let error: string | null = null;
    let stop = false;

    try {
      if (!isDiscordId(job.discord_user_id) || typeof job.desired_linked !== "boolean")
        throw new Error("Invalid queued account");

      if (!configured) {
        await checkConfiguration();
        configured = true;
      }
      await checkJob(job);
      // An approved lap must belong to BOTH the current website account and its
      // currently linked Discord identity. No approval is inferred from a PB,
      // a pending review, a rejected clip or a previous owner's Discord link.
      let eligible = false;
      if (job.desired_linked) {
        const result = await db.rpc("discord_role_verification_eligible", {
          p_discord_id: job.discord_user_id,
        });
        if (result.error || typeof result.data !== "boolean")
          throw new Error("Could not confirm approved lap eligibility");
        eligible = result.data;
      }
      const path = "/guilds/" + guild + "/members/" + job.discord_user_id;
      let target: any = null;
      try { target = await discord(path); }
      catch (err) { if (!noMember(err)) throw err; }

      if (!target) {
        if (job.desired_linked) { status = "waiting_for_server"; delay = 120; }
        // An unlinked user absent from the server already has no server roles.
      } else {
        if (!Array.isArray(target.roles) || target.user?.id !== job.discord_user_id ||
            (target.pending !== undefined && typeof target.pending !== "boolean"))
          throw new Error("Discord returned an invalid member");
        if (target.user.bot) throw new Error("Bot accounts cannot receive driver roles");

        if (job.desired_linked) {
          // Remove outdated verification independently of membership roles.
          // Retain Verified Driver if another approved lap still qualifies.
          if (target.roles.includes(verified) && (!eligible || target.pending === true)) {
            await checkJob(job);
            await discord(path + "/roles/" + verified, "DELETE");
            summary.rolesRemoved++;
          }
          if (target.pending === true) {
            status = "waiting_for_rules"; delay = 120;
          } else {
            for (const roleId of [community, memberRole, ...(eligible ? [verified] : [])]) {
              if (target.roles.includes(roleId)) continue;
              await checkJob(job);
              await discord(path + "/roles/" + roleId, "PUT");
              summary.rolesAdded++;
            }
          }
        } else {
          // Never remove Community Member or any manually assigned staff role.
          for (const roleId of [verified, memberRole]) {
            if (!target.roles.includes(roleId)) continue;
            await checkJob(job);
            await discord(path + "/roles/" + roleId, "DELETE");
            summary.rolesRemoved++;
          }
        }
      }
    } catch (err) {
      if (err instanceof JobChanged) {
        summary.changed++;
        status = "retry"; delay = 15;
        error = "Account changed while processing";
      } else {
        status = "retry";
        delay = Math.min(3600, 30 * Math.pow(2, Math.min(Number(job.attempts) || 0, 7)));
        // Report only controlled messages, never tokens, request URLs or user data.
        error = err instanceof Error ? err.message : "Role sync failed";
        if (!(err instanceof DiscordFailure) && ![
          "Invalid queued account", "Bot token does not match the application",
          "Could not read bot roles", "Bot must have Manage Roles without Administrator",
          "Could not confirm the queued role change", "Could not confirm approved lap eligibility",
          "Discord returned an invalid member",
          "Bot accounts cannot receive driver roles",
          "Check the Community Member role and its position",
          "Check the Pitwall Member role and its position",
          "Check the Verified Driver role and its position",
        ].includes(error)) error = "Role sync request failed; will retry";
        if (err instanceof DiscordFailure && err.status === 429) {
          delay = Math.max(delay, Math.ceil(err.retryAfter) + 1);
          stop = true;
        }
        if (!configured) stop = true;
      }
    }

    const finish = await db.rpc("finish_discord_role_job", {
      p_discord_id: job.discord_user_id, p_lease: job.lease_token,
      p_revision: job.revision, p_status: status,
      p_delay_seconds: delay, p_error: error,
    });
    if (finish.error || finish.data !== true) {
      return json({ ...summary, ok: false, error: "Could not finish the queued account; it will be retried" }, 502);
    }
    if (status === "synced") summary.synced++;
    if (status === "waiting_for_server") summary.waitingForServer++;
    if (status === "waiting_for_rules") summary.waitingForRules++;
    if (status === "retry") {
      summary.retry++;
      if (error && !summary.errors.includes(error)) summary.errors.push(error);
    }
    if (stop) break;
  }

  summary.ok = summary.retry === 0;
  return json(summary);
});
