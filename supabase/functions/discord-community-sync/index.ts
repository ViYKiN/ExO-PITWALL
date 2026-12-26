// Verify JWT with legacy secret: OFF for this function only.
// The function authenticates each call itself; no browser access or member data is returned.
const env = (name: string) => Deno.env.get(name) || "";
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const isId = (value: unknown): value is string =>
  typeof value === "string" && /^[1-9][0-9]{0,19}$/.test(value);

class DiscordError extends Error {
  status: number;
  code: number;
  constructor(status: number, code = 0) {
    super("Discord API returned " + status + (code ? " (code " + code + ")" : ""));
    this.status = status;
    this.code = code;
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let key: string | undefined;
  try { key = JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}").default; }
  catch { return json({ error: "Server authentication is not configured" }, 503); }
  const scheduledKey = env("DISCORD_ROLE_SYNC_SECRET");
  const scheduled = /^[A-Za-z0-9+/]{43}=$/.test(scheduledKey) &&
    req.headers.get("x-exo-role-sync") === scheduledKey;
  if (!scheduled && !(typeof key === "string" && key && req.headers.get("apikey") === key))
    return json({ error: "Secret key required" }, 403);

  const guild = env("DISCORD_GUILD_ID");
  const botId = env("DISCORD_CLIENT_ID");
  const roleId = env("DISCORD_COMMUNITY_ROLE_ID");
  const token = env("DISCORD_BOT_TOKEN");
  if (![guild, botId, roleId].every(isId) || roleId === guild || !token)
    return json({ error: "Community role configuration is incomplete" }, 503);

  async function discord(path: string, method = "GET") {
    const response = await fetch("https://discord.com/api/v10" + path, {
      method,
      headers: {
        Authorization: "Bot " + token,
        ...(method === "PUT" ? { "X-Audit-Log-Reason": "ExOPITWALL community membership" } : {}),
      },
      redirect: "error",
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) {
      let code = 0;
      try { code = Number((await response.json()).code) || 0; } catch {}
      throw new DiscordError(response.status, code);
    }
    return response.status === 204 ? null : await response.json();
  }

  const summary = {
    ok: true, scanned: 0, rolesAdded: 0, alreadyMember: 0,
    waitingForRules: 0, skippedBots: 0, skippedRestricted: 0,
    unknownScreening: 0, errors: [] as string[], moreToCheck: false,
  };
  const started = Date.now();
  const root = "/guilds/" + guild;
  const eligibleTime = (m: any) => !m.communication_disabled_until ||
    (Number.isFinite(Date.parse(m.communication_disabled_until)) &&
      Date.parse(m.communication_disabled_until) <= Date.now());

  try {
    const [bot, server, botMember] = await Promise.all([
      discord("/users/@me"), discord(root), discord(root + "/members/" + botId),
    ]);
    if (!bot?.bot || bot.id !== botId || server?.id !== guild)
      return json({ ...summary, ok: false, errors: ["Bot or server does not match configuration"] }, 400);
    if (!Array.isArray(server.features) ||
        !server.features.includes("MEMBER_VERIFICATION_GATE_ENABLED"))
      return json({ ...summary, ok: false, errors: ["Enable Discord Rules Screening before assigning Community Member"] }, 409);
    const roles = Array.isArray(server.roles) ? server.roles : await discord(root + "/roles");
    if (!Array.isArray(roles) || !Array.isArray(botMember?.roles))
      return json({ ...summary, ok: false, errors: ["Unable to read Discord role configuration"] }, 502);
    const own = roles.filter((r: any) => botMember.roles.includes(r.id));
    const everyone = roles.find((r: any) => r.id === guild);
    const role = roles.find((r: any) => r.id === roleId);
    const permissions = [everyone, ...own].filter(Boolean)
      .reduce((p: bigint, r: any) => p | BigInt(r.permissions), 0n);
    const highest = Math.max(0, ...own.map((r: any) => Number(r.position)));
    if (!role || role.name !== "Community Member" || role.managed ||
        role.position >= highest || (permissions & (1n << 28n)) === 0n ||
        (permissions & 8n) !== 0n || (BigInt(role.permissions) & ~permissions) !== 0n)
      return json({ ...summary, ok: false, errors: ["Check Community Member role and bot permissions"] }, 400);

    // Paginate small and medium servers. Repeated scheduled runs handle bounded batches.
    // No Discord member list is stored or exposed.
    let after = "0";
    const pageSize = 1000;
    const maxWrites = 15;
    let finished = false;
    while (!finished && Date.now() - started < 35000) {
      const page = await discord(root + "/members?limit=" + pageSize + "&after=" + after);
      if (!Array.isArray(page)) throw new Error("Invalid member list");
      if (!page.length) { finished = true; break; }

      let highestId = BigInt(after);
      for (const entry of page) {
        if (Date.now() - started >= 35000 || summary.rolesAdded >= maxWrites) {
          summary.moreToCheck = true;
          summary.ok = summary.errors.length === 0;
          return json(summary);
        }
        summary.scanned++;
        const id = entry?.user?.id;
        if (!isId(id)) continue;
        if (BigInt(id) > highestId) highestId = BigInt(id);
        if (entry.user.bot || entry.user.system) { summary.skippedBots++; continue; }
        if (!Array.isArray(entry.roles)) continue;
        if (entry.roles.includes(roleId)) { summary.alreadyMember++; continue; }
        if (entry.pending === true) { summary.waitingForRules++; continue; }
        if (!entry.joined_at || !eligibleTime(entry)) { summary.skippedRestricted++; continue; }

        // Fetch the current member immediately before granting to avoid relying on stale list data.
        const path = root + "/members/" + id;
        try {
          const current = await discord(path);
          if (current?.user?.id !== id || !Array.isArray(current.roles) ||
              current.user.bot || current.user.system || !current.joined_at || !eligibleTime(current)) {
            summary.skippedRestricted++; continue;
          }
          if (current.roles.includes(roleId)) { summary.alreadyMember++; continue; }
          if (current.pending === true) { summary.waitingForRules++; continue; }
          if (current.pending !== false) { summary.unknownScreening++; continue; }
          // Recheck time after the membership call, and never grant any other role.
          if (Date.now() - started >= 35000) { summary.moreToCheck = true; summary.ok = summary.errors.length === 0; return json(summary); }
          await discord(path + "/roles/" + roleId, "PUT");
          summary.rolesAdded++;
        } catch (err) {
          if (err instanceof DiscordError && err.status === 404 && err.code === 10007) continue;
          if (err instanceof DiscordError && err.status === 403) {
            // Continue past an individual member whose role cannot be modified.
            summary.errors.push("One member could not be assigned Community Member (403)");
            if (summary.errors.length >= 5) break;
            continue;
          }
          throw err;
        }
      }
      if (summary.errors.length >= 5) { summary.moreToCheck = true; break; }
      if (page.length < pageSize) { finished = true; break; }
      if (highestId <= BigInt(after)) throw new Error("Invalid member pagination");
      after = highestId.toString();
    }
    summary.moreToCheck = summary.moreToCheck || !finished;
    summary.ok = summary.errors.length === 0;
    return json(summary);
  } catch (err) {
    summary.ok = false;
    summary.errors.push(err instanceof DiscordError ? err.message :
      "Community role check failed; the next scheduled run can retry");
    return json(summary, 502);
  }
});
