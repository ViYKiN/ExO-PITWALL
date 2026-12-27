// Scheduled server-only reconciliation. JWT verification OFF; uses existing role-sync secret.
import { createClient } from "npm:@supabase/supabase-js@2";
import { isSnowflake, resolveTicketRoles, eligibleTicketStaff, listGuildStaff, listThreadMembers, validTicketThread, type TicketKind } from "../_shared/private-ticket-access.ts";
const env=(key:string)=>Deno.env.get(key)?.trim()||"";
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
function equal(a:string,b:string){if(!a||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0}
class DiscordFailure extends Error{
 constructor(public status:number,public code:number){super("Discord API request failed")}
}
Deno.serve(async req=>{
 if(req.method!=="POST")return json({error:"POST only"},405);
 const secret=env("DISCORD_ROLE_SYNC_SECRET");
 if(!secret||!equal(req.headers.get("x-exo-role-sync")||"",secret))return json({error:"Forbidden"},403);
 const guild=env("DISCORD_GUILD_ID"),bot=env("DISCORD_CLIENT_ID"),lap=env("DISCORD_SUBMISSIONS_CHANNEL_ID"),token=env("DISCORD_BOT_TOKEN"),url=env("SUPABASE_URL"),service=env("SUPABASE_SERVICE_ROLE_KEY");
 if(![guild,bot,lap].every(isSnowflake)||!token||!url||!service)return json({error:"Ticket access configuration incomplete"},503);
 const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(8000)})}});
 async function discord(path:string,method="GET",body?:unknown){
  const response=await fetch("https://discord.com/api/v10"+path,{method,redirect:"error",signal:AbortSignal.timeout(6000),headers:{Authorization:"Bot "+token,"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});
  if(!response.ok){const error=await response.json().catch(()=>({}));throw new DiscordFailure(response.status,Number(error.code)||0)}
  return response.status===204?null:response.json();
 }
 const summary={checked:0,added:0,removed:0,retry:0};
 const started=Date.now();
 try{
  const [self,roles,channels]=await Promise.all([discord("/users/@me"),discord(`/guilds/${guild}/roles`),discord(`/guilds/${guild}/channels`)]);
  if(self?.id!==bot||self.bot!==true||!Array.isArray(channels))throw Error("Invalid bot or guild");
  const support=channels.filter(c=>c.name==="account-support"&&c.type===0&&isSnowflake(c.id));
  if(support.length!==1||support[0].id===lap)throw Error("Invalid support channel");
  const lapChannel=channels.find(c=>c.id===lap&&c.type===0&&c.name==="lap-submissions");
  if(!lapChannel)throw Error("Invalid lap channel");
  const excluded=[guild,env("DISCORD_MEMBER_ROLE_ID"),env("DISCORD_COMMUNITY_ROLE_ID"),env("DISCORD_VERIFIED_ROLE_ID")];
  const roleSets={lap:resolveTicketRoles(roles,"lap",excluded),support:resolveTicketRoles(roles,"support",excluded)};
  // Resolve members once; recheck role membership immediately before every change.
  const staff=await listGuildStaff(discord,guild,roleSets.lap);
  const claimed=await db.rpc("claim_private_ticket_access_checks");
  if(claimed.error||!Array.isArray(claimed.data))throw Error("Could not claim ticket checks");
  for(const job of claimed.data){
   const kind=job.kind as TicketKind;
   if(!["lap","support"].includes(kind)||!isSnowflake(job.thread_id)||!isSnowflake(job.driver_id))continue;
   const thread=job.thread_id,parent=kind==="lap"?lap:support[0].id,allowed=roleSets[kind];
   async function save(values:Record<string,unknown>){
    const result=await db.from("private_ticket_access_checks").update(values).eq("thread_id",thread).eq("lease_token",job.lease_token).select("thread_id").maybeSingle();
    if(result.error||!result.data)throw Error("Check lease lost");
   }
   // Time-bound each scheduled run; unprocessed leases expire and are retried.
   if(Date.now()-started>37000){await save({lease_token:null,lease_until:null});continue}
   let restore=job.restore_archive===true;
   let gone=false,success=false;
   async function currentMember(id:string){
    try{return await discord(`/guilds/${guild}/members/${id}`)}
    catch(e){if(e instanceof DiscordFailure&&e.status===404&&e.code===10007)return null;throw e}
   }
   async function readThread(){
    const t=await discord(`/channels/${thread}`);
    if(!validTicketThread(t,thread,guild,parent,bot))throw Error("Invalid private ticket");
    return t;
   }
   async function restoreArchive(){
    const t=await readThread();
    if(!t.thread_metadata.archived){
     const result=await discord(`/channels/${thread}`,"PATCH",{archived:true});
     if(!validTicketThread(result,thread,guild,parent,bot)||!result.thread_metadata.archived)throw Error("Archive restore not confirmed");
    }
    await save({restore_archive:false});restore=false;
   }
   try{
    let t=await readThread();
    if(restore){await restoreArchive();t=await readThread()}
    const existing=new Set(await listThreadMembers(discord,thread));
    // A current Lap Verifier can already review laps; preserve their manually
    // joined lap-ticket membership, but never automatically invite that role.
    const verifiers=Array.isArray(roles)?roles.filter(r=>r.name==="Lap Verifier"&&!r.managed&&isSnowflake(r.id)&&!excluded.includes(r.id)):[];
    const keepRoles=new Set(allowed);
    if(kind==="lap"&&verifiers.length===1)keepRoles.add(verifiers[0].id);
    for(const member of existing){
     if(member===bot||member===job.driver_id)continue;
     if(Date.now()-started>42000)throw Error("Retry remaining checks");
     if(eligibleTicketStaff(await currentMember(member),keepRoles,member))continue;
     const route=`/channels/${thread}/thread-members/${member}`;
     try{await discord(route,"DELETE")}
     catch(e){
      if(e instanceof DiscordFailure&&e.status===404)continue;
      // Discord can reject member removal from archived threads. Record a
      // durable restoration flag BEFORE reopening, preserving the locked state.
      if(!(e instanceof DiscordFailure&&e.code===50083&&t.thread_metadata.archived))throw e;
      await save({restore_archive:true});restore=true;
      const opened=await discord(`/channels/${thread}`,"PATCH",{archived:false});
      if(!validTicketThread(opened,thread,guild,parent,bot)||opened.thread_metadata.archived)throw Error("Could not reopen archived ticket for removal");
      try{await discord(route,"DELETE")}finally{await restoreArchive()}
     }
     summary.removed++;
    }
    // Never reopen archived or completed tickets merely to invite new staff.
    if(!job.closed&&!t.thread_metadata.archived&&!t.thread_metadata.locked){
     for(const member of staff){
      if(member===job.driver_id||existing.has(member))continue;
      if(Date.now()-started>42000)throw Error("Retry remaining checks");
      if(!eligibleTicketStaff(await currentMember(member),allowed,member))continue;
      const latest=await readThread();
      const row=await db.from("private_ticket_access_checks").select("closed").eq("thread_id",thread).eq("lease_token",job.lease_token).maybeSingle();
      if(row.error||!row.data)throw Error("Check lease lost");
      if(row.data.closed||latest.thread_metadata.archived||latest.thread_metadata.locked)break;
      await discord(`/channels/${thread}/thread-members/${member}`,"PUT");
      summary.added++;
     }
    }
    success=true;summary.checked++;
   }catch(e){
    if(e instanceof DiscordFailure&&e.status===404&&e.code===10003){gone=true;restore=false}
    else summary.retry++;
   }finally{
    if(restore&&!gone){try{await restoreArchive()}catch{success=false;summary.retry++}}
    await save({gone,restore_archive:restore,due_at:new Date(Date.now()+(success?(job.closed?600000:120000):60000)).toISOString(),lease_token:null,lease_until:null});
   }
  }
  return json({ok:summary.retry===0,...summary},summary.retry?502:200);
 }catch{return json({ok:false,...summary,error:"Ticket reconciliation could not complete; scheduled retry will continue."},502)}
});
