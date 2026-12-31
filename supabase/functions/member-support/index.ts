import { createClient } from "npm:@supabase/supabase-js@2";
import { addCurrentTicketStaff, validTicketThread } from "../_shared/private-ticket-access.ts";
import { corsHeaders, isAllowedOrigin } from "../_shared/allowed-origin.js";

const baseHeaders={"Access-Control-Allow-Headers":"authorization, apikey, x-client-info, content-type, x-region, x-supabase-api-version","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin"};
const env=(name:string)=>Deno.env.get(name)?.trim()||"";
const snow=(v:unknown):v is string=>typeof v==="string"&&/^[1-9]\d{0,19}$/.test(v);
function secureEqual(a:string,b:string){if(!a||!b||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0}
class DiscordError extends Error { status:number; constructor(status:number){super("Discord request failed");this.status=status} }
Deno.serve(async req=>{
 const origin=req.headers.get("Origin");
 const headers=corsHeaders(origin,baseHeaders);
 const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers});
 if(req.method==="OPTIONS")return isAllowedOrigin(origin)?new Response(null,{status:204,headers}):reply(403,{message:"Origin not allowed."});
 if(req.method!=="POST")return reply(405,{message:"Method not allowed."});
 const scheduled=secureEqual(req.headers.get("x-exo-role-sync")||"",env("DISCORD_ROLE_SYNC_SECRET"));
 if(!scheduled&&!isAllowedOrigin(origin))return reply(403,{message:"Origin not allowed."});
 try{
  const raw=await req.text();if(raw.length>1024)return reply(413,{message:"Request too large."});
  const body=JSON.parse(raw);
  const guild=env("DISCORD_GUILD_ID"), token=env("DISCORD_BOT_TOKEN"),url=env("SUPABASE_URL"),key=env("SUPABASE_SERVICE_ROLE_KEY");
  if(!snow(guild)||!token||!url||!key)return reply(503,{message:"Support is not configured."});
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(12000)})}});
  async function discord(path:string,method="GET",body?:unknown){
   const response=await fetch("https://discord.com/api/v10"+path,{method,headers:{Authorization:"Bot "+token,"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:"error",signal:AbortSignal.timeout(8000)});
   if(!response.ok)throw new DiscordError(response.status);
   return response.status===204?null:await response.json();
  }
  async function channel(name:string){
   const channels=await discord("/guilds/"+guild+"/channels");
   const candidates=Array.isArray(channels)?channels.filter(c=>c.name===name&&c.type===0&&snow(c.id)):[];
   if(candidates.length!==1)throw Error("Channel missing or ambiguous");
   return candidates[0].id as string;
  }
  if(scheduled){
   if(body?.action!=="notify")return reply(400,{message:"Invalid scheduled action."});
   const channelId=await channel("profile-picture-reports");
   const claimed=await db.rpc("claim_picture_report_notifications");
   if(claimed.error||!Array.isArray(claimed.data))throw Error("Claim failed");
   let sent=0, retry=0;
   for(const r of claimed.data){
    try{
     const name=String(r.display_name).replace(/[\x00-\x1f\x7f]/g," ").slice(0,80);
     const message=await discord("/channels/"+channelId+"/messages","POST",{embeds:[{title:"Profile picture report",color:0x00d4ff,description:"A member has reported a profile picture. No punishment has been applied.",fields:[{name:"Driver",value:name||"Member"},{name:"Review",value:"Website → Admin Panel → Moderation → Profile Picture Reports"},{name:"Reference",value:r.id}]}],allowed_mentions:{parse:[]},nonce:String(r.id).replace(/-/g,"").slice(0,24),enforce_nonce:true});
     if(!snow(message?.id))throw Error("No message ID");
     const saved=await db.from("profile_picture_reports").update({notification_id:message.id,notify_lease_until:null}).eq("id",r.id).eq("notify_attempts",r.notify_attempts);
     if(saved.error)throw saved.error;sent++;
    }catch{
     retry++;
     await db.from("profile_picture_reports").update({notify_lease_until:null,notify_after:new Date(Date.now()+Math.min(3600000,60000*Math.pow(2,Math.min(6,r.notify_attempts-1)))).toISOString()}).eq("id",r.id).eq("notify_attempts",r.notify_attempts);
    }
   }
   return reply(200,{ok:true,sent,retry});
  }
  if(body?.action!=="suspension-ticket"&&body?.action!=="identity-support")return reply(400,{message:"Invalid request."});
  const bearer=req.headers.get("Authorization");
  if(!bearer?.startsWith("Bearer "))return reply(401,{message:"Sign in again."});
  const auth=await db.auth.getUser(bearer.slice(7));const user=auth.data.user;
  if(auth.error||!user||user.is_anonymous)return reply(401,{message:"Sign in again."});
  if(body.action==="suspension-ticket"){
   const suspended=await db.rpc("driver_is_restricted",{p_user_id:user.id,p_feature:"full"});
   if(suspended.error||suspended.data!==true)return reply(403,{message:"This support option is for suspended accounts."});
  }
  const parent=await channel("account-support");
   const botId=env("DISCORD_CLIENT_ID");if(!snow(botId))throw Error("Bot configuration missing");
  const supportUrl="https://discord.com/channels/"+guild+"/"+parent;
  const invite=env("DISCORD_SUPPORT_INVITE_URL");
  const inviteUrl=/^https:\/\/(discord\.gg\/|discord\.com\/invite\/)[A-Za-z0-9_-]+$/.test(invite)?invite:null;
  const link=await db.from("discord_links").select("discord_user_id").eq("user_id",user.id).maybeSingle();
  if(link.error)throw link.error;
  const discordId=link.data?.discord_user_id;
  if(!snow(discordId))return reply(200,{manual:true,supportUrl,inviteUrl,message:"Your Discord account is not linked. Open account support and ask a Pitwall Admin or Founder for a private ticket. Do not post your account details publicly."});
  let member;
  try{member=await discord("/guilds/"+guild+"/members/"+discordId)}catch(e){if(e instanceof DiscordError&&e.status===404)return reply(200,{manual:true,supportUrl,inviteUrl,message:"Join ExO PITWALL in Discord first, then return here and create your ticket."});throw e}
  if(member?.pending===true||member?.user?.id!==discordId||member?.user?.bot)return reply(200,{manual:true,supportUrl,inviteUrl,message:"Complete the Discord joining rules, then return here to create your ticket."});
  const identity=body.action==="identity-support";
  const claim=await db.rpc(identity?"claim_identity_support":"claim_suspension_support",{p_user:user.id});
  if(claim.error)throw claim.error;
  const ticket=claim.data?.[0];
  if(!ticket)return reply(409,{message:"Your ticket is being prepared. Wait a moment and try again."});
  async function save(values:Record<string,unknown>){
   const saved=await db.from(identity?"identity_support_tickets":"suspension_support_tickets").update(values).eq(identity?"user_id":"restriction_id",identity?user.id:ticket.restriction_id).eq("lease_until",ticket.lease_until).select(identity?"user_id":"restriction_id").maybeSingle();
   if(saved.error||!saved.data)throw Error("Ticket state could not be saved");
  }
  try{
   // Never give a different Discord account access to a previously created ticket.
   if(ticket.discord_user_id&&ticket.discord_user_id!==discordId)return reply(409,{message:"Your Discord link has changed. Ask a Pitwall Admin or Founder for a private support ticket.",supportUrl});
   if(!ticket.discord_user_id)await save({discord_user_id:discordId});
   const name="support-"+String(ticket.reference).replace(/-/g,"").slice(0,16);
   let threadId=ticket.thread_id;
   if(snow(threadId)){
    try{
     const existing=await discord("/channels/"+threadId);
     if(!validTicketThread(existing,threadId,guild,parent,botId))throw Error("Invalid ticket");
     if(ticket.ready)return reply(200,{url:"https://discord.com/channels/"+guild+"/"+threadId});
    }catch(e){if(e instanceof DiscordError&&e.status===404){threadId=null;await save({thread_id:null,ready:false})}else throw e}
   }
   if(!snow(threadId)){
    // Recover a thread created before a previous request timed out.
    const active=await discord("/guilds/"+guild+"/threads/active");
    const matches=active?.threads?.filter((t:any)=>validTicketThread(t,t.id,guild,parent,botId)&&t.name===name&&snow(t.id))||[];
    if(matches.length>1)throw Error("Ambiguous support thread");
    let created=matches[0];
    if(!created)created=await discord("/channels/"+parent+"/threads","POST",{name,type:12,auto_archive_duration:1440,invitable:false});
    if(!snow(created?.id)||!validTicketThread(created,created.id,guild,parent,botId))throw Error("Private ticket was not confirmed");
    threadId=created.id;
    await save({thread_id:threadId,ready:false});
   }
   await discord("/channels/"+threadId+"/thread-members/"+discordId,"PUT");
   await discord("/channels/"+threadId+"/messages","POST",{content:identity?"**Driver identity change request**\nTicket reference: "+ticket.reference+"\n\nThis is your private account support ticket. Tell a Pitwall Admin or Founder which driver identity needs correction. Do not share passwords or sign-in details.": "**Account suspension support**\n\nThis is your private support ticket. Ask a Pitwall Admin or Founder about your suspension or explain why you believe the decision should be reviewed. Please do not share passwords or sign-in details.",allowed_mentions:{parse:[]},nonce:String(ticket.reference).replace(/-/g,"").slice(0,24),enforce_nonce:true});
   await save({ready:true});
   return reply(200,{url:"https://discord.com/channels/"+guild+"/"+threadId,reference:identity?ticket.reference:undefined});
  }finally{await db.from(identity?"identity_support_tickets":"suspension_support_tickets").update({lease_until:null}).eq(identity?"user_id":"restriction_id",identity?user.id:ticket.restriction_id).eq("lease_until",ticket.lease_until)}
 }catch{return reply(503,{message:"Could not contact Discord or complete the request. Please try again."})}
});
