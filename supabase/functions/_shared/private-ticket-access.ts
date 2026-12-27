// The role names are intentional. IDs and members are resolved from the current guild.
export type TicketKind = "lap" | "support";
export type DiscordCall = (path: string, method?: string, body?: unknown) => Promise<any>;
export const isSnowflake = (v: unknown): v is string => typeof v === "string" && /^[1-9]\d{0,19}$/.test(v);
const roleNames = {lap:["Pitwall Founder","Pitwall Admin","Pitwall Staff"],support:["Pitwall Founder","Pitwall Admin"]};
export function resolveTicketRoles(roles: any, kind: TicketKind, excluded: string[]): Set<string> {
  if (!Array.isArray(roles)) throw Error("Could not read ticket roles");
  const ids = roleNames[kind].map(name => {
    const matches = roles.filter(r => r?.name === name);
    if (matches.length !== 1 || !isSnowflake(matches[0].id) || matches[0].managed || excluded.includes(matches[0].id))
      throw Error("Missing or ambiguous ticket role");
    return matches[0].id as string;
  });
  if (new Set(ids).size !== ids.length) throw Error("Invalid ticket roles");
  return new Set(ids);
}
export function eligibleTicketStaff(member: any, roles: Set<string>, expectedId?: string): boolean {
  return isSnowflake(member?.user?.id) && (!expectedId || expectedId === member.user.id) &&
    !member.user.bot && !member.user.system && member.pending !== true && Array.isArray(member.roles) &&
    member.roles.some((id: string) => roles.has(id));
}
export async function listGuildStaff(discord: DiscordCall, guild: string, roles: Set<string>): Promise<string[]> {
  const eligible = new Set<string>(); let after = "0";
  for (let i=0;i<100;i++) {
    const members = await discord(`/guilds/${guild}/members?limit=1000&after=${after}`);
    if (!Array.isArray(members)) throw Error("Invalid guild member list");
    let high=BigInt(after);
    for (const m of members) {
      if (!isSnowflake(m?.user?.id) || !Array.isArray(m.roles)) throw Error("Invalid guild member");
      if (BigInt(m.user.id)>high) high=BigInt(m.user.id);
      if (eligibleTicketStaff(m,roles)) eligible.add(m.user.id);
    }
    if (members.length<1000) return [...eligible];
    if (high<=BigInt(after)) throw Error("Invalid guild pagination");
    after=String(high);
  }
  throw Error("Guild member scan exceeded safe limit");
}
export async function addCurrentTicketStaff(discord: DiscordCall, guild: string, thread: string, driver: string, kind: TicketKind, excluded: string[], beforeWrite: ()=>Promise<void> = async()=>{}) {
  const roles=resolveTicketRoles(await discord(`/guilds/${guild}/roles`),kind,excluded);
  const members=await listGuildStaff(discord,guild,roles);
  for (const id of members) {
    if (id===driver) continue;
    await beforeWrite();
    const member=await discord(`/guilds/${guild}/members/${id}`);
    if (!eligibleTicketStaff(member,roles,id)) continue;
    await discord(`/channels/${thread}/thread-members/${id}`,"PUT");
  }
}
export function validTicketThread(t:any,id:string,guild:string,parent:string,bot:string):boolean {
  return t?.id===id && t.guild_id===guild && t.parent_id===parent && t.owner_id===bot && t.type===12 &&
    t.thread_metadata?.invitable===false && typeof t.thread_metadata?.archived==="boolean";
}
export async function listThreadMembers(discord:DiscordCall,thread:string):Promise<string[]> {
  const ids=new Set<string>();let after="0";
  for(let i=0;i<100;i++){
    const page=await discord(`/channels/${thread}/thread-members?with_member=true&limit=100&after=${after}`);
    if(!Array.isArray(page))throw Error("Invalid thread members");
    let high=BigInt(after);
    for(const m of page){
      if(!isSnowflake(m.user_id))throw Error("Invalid thread member");
      ids.add(m.user_id);
      if(BigInt(m.user_id)>high)high=BigInt(m.user_id);
    }
    if(page.length<100)return [...ids];
    if(high<=BigInt(after))throw Error("Invalid thread pagination");
    after=String(high);
  }
  throw Error("Thread scan exceeded safe limit");
}
