import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, isAllowedOrigin } from "../_shared/allowed-origin.js";
import { betaInviteFailure } from "../_shared/beta-invite-error.js";

const baseHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-region, x-supabase-api-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "Vary": "Origin",
};
const env = (key: string) => Deno.env.get(key)?.trim() || "";
const snowflake = (v: unknown): v is string => typeof v==="string" && /^[1-9]\d{0,19}$/.test(v);
const uuid = (v: unknown): v is string => typeof v==="string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const clean = (v: unknown, max=100) => typeof v==="string"?v.replace(/[\x00-\x1f\x7f]/g," ").trim().slice(0,max):"";
const roleNames = ["Pitwall Founder","Pitwall Admin","Pitwall Staff"];
const features = ["leaderboards","verification","avatar","full"];
const validPage = (p: unknown) => typeof p==="number" && Number.isInteger(p) && p>=1 && p<=100000 ? p : 1;
const safeErrors = new Set(["Invalid restriction details.","Driver no longer exists.","An active restriction already exists for one of the selected features.","Invalid warning details.","A warning has already been recorded for this incident.","This report has already been decided.","Invalid decision."]);

Deno.serve(async req=>{
  const origin=req.headers.get("Origin");
  const headers=corsHeaders(origin,baseHeaders);
  const reply=(message: string,status=200,extra: Record<string, unknown>={})=>
    new Response(JSON.stringify({message,...extra}),{status,headers});
  if(!isAllowedOrigin(origin))return reply("Request origin not allowed.",403);
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
  if(req.method!=="POST")return reply("Method not allowed.",405);
  try{
    const bearer=req.headers.get("Authorization");
    if(!bearer?.startsWith("Bearer ")||bearer.length<20)return reply("Please sign in.",401);
    const guild=env("DISCORD_GUILD_ID"),token=env("DISCORD_BOT_TOKEN");
    const url=env("SUPABASE_URL"),key=env("SUPABASE_SERVICE_ROLE_KEY");
    if(!url||!key||!token||!snowflake(guild))return reply("Driver Management is not configured.",503);
    const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(12000)})}});
    const auth=await db.auth.getUser(bearer.slice(7));
    const user=auth.data.user;
    if(auth.error||!user||user.is_anonymous)return reply("Please sign in again.",401);
    const suspended=await db.rpc("driver_is_restricted",{p_user_id:user.id,p_feature:"full"});
    if(suspended.error||typeof suspended.data!=="boolean")return reply("Could not confirm account access.",503);
    if(suspended.data)return reply("Your account is suspended.",403);
    const contentLength=Number(req.headers.get("content-length")||0);
    if(contentLength>8192)return reply("Request is too large.",413);
    const raw=await req.text();
    if(raw.length>8192)return reply("Request is too large.",413);
    let b:any;
    try{b=JSON.parse(raw)}catch{return reply("Invalid request.",400)}
    if(!b||typeof b!=="object"||!["access","list","detail","activity","restrict","lift","warnings","issue_warning","overturn_warning","picture_reports","picture_report_detail","picture_report_decide","team_logo_reports","team_logo_report_detail","team_logo_report_decide","coach_reports","coach_add_answer","coach_resolve","change_identity","beta_list","beta_invite","beta_pro"].includes(b.action))return reply("Invalid request.",400);

    // Read live Discord membership/roles on EVERY call. No browser supplied
    // permission, role or staff identity is trusted.
    async function discord(path:string, allowAbsent=false){
      const response=await fetch("https://discord.com/api/v10"+path,{headers:{Authorization:"Bot "+token},redirect:"error",signal:AbortSignal.timeout(10000)});
      if(response.status===404&&allowAbsent)return null;
      if(!response.ok)throw new Error("Discord access check failed.");
      return await response.json();
    }
    const actorLink=await db.from("discord_links").select("discord_user_id").eq("user_id",user.id).maybeSingle();
    if(actorLink.error)return reply("Could not check staff access.",503);
    const actorId=actorLink.data?.discord_user_id;
    if(!snowflake(actorId))return reply("Staff access required.",403);
    const [guildRoles,member]=await Promise.all([discord("/guilds/"+guild+"/roles"),discord("/guilds/"+guild+"/members/"+actorId,true)]);
    if(!Array.isArray(guildRoles))return reply("Could not check staff roles.",503);
    const reserved=[guild,env("DISCORD_COMMUNITY_ROLE_ID"),env("DISCORD_MEMBER_ROLE_ID"),env("DISCORD_VERIFIED_ROLE_ID")];
    const ids=roleNames.map(name=>{
      const matches=guildRoles.filter((r:any)=>r.name===name&&snowflake(r.id)&&!r.managed&&!reserved.includes(r.id));
      if(matches.length!==1)throw new Error("Staff role configuration is incomplete.");
      return matches[0].id;
    });
    if(!member||member.user?.id!==actorId||member.user?.bot||member.pending===true||!Array.isArray(member.roles))return reply("Staff access required.",403);
    const authority=(m:any)=>!m||!Array.isArray(m.roles)?0:ids.reduce((highest:number,id:string,i:number)=>m.roles.includes(id)?Math.max(highest,3-i):highest,0);
    const rank=authority(member);
    if(rank<1)return reply("Staff access required.",403);
    const role=roleNames[3-rank], actorName=clean(member.nick||member.user.global_name||member.user.username,80)||"Pitwall staff";
    if(b.action==="access")return reply("Staff access confirmed.",200,{role,canRestrict:rank>=2});
    if(["beta_list","beta_invite","beta_pro"].includes(b.action)){
      if(rank<2)return reply("Only Founder or Admin can manage beta access.",403);
      if(b.action==="beta_list"){
        const rows=await db.from("exo_beta_invites").select("user_id,email,invited_at,pro_managed,pro_updated_at").order("invited_at",{ascending:false}).limit(100);
        if(rows.error)return reply("Could not load beta invitations.",503);
        const ids=(rows.data||[]).map((row:any)=>row.user_id);
        const grants=ids.length?await db.from("exo_driver_pro_entitlements").select("user_id,expires_at,revoked_at,source").in("user_id",ids):{data:[],error:null};
        if(grants.error)return reply("Could not load beta entitlements.",503);
        const byId=new Map((grants.data||[]).map((grant:any)=>[grant.user_id,grant]));
        return reply("OK",200,{result:(rows.data||[]).map((row:any)=>({...row,entitlement:byId.get(row.user_id)||null}))});
      }
      if(b.action==="beta_invite"){
        const email=typeof b.email==="string"?b.email.trim().toLowerCase():"";
        if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||b.confirmed!==true)return reply("Enter and confirm a valid email address.",400);
        const invited=await db.auth.admin.inviteUserByEmail(email,{redirectTo:`${origin || "https://exo-pitwall.vercel.app"}/?beta-invite=1`});
        if(invited.error||!invited.data.user){
          const failure=betaInviteFailure(invited.error);
          console.error("beta_invite Auth failure",{code:failure.code,status:failure.status});
          return reply(failure.message,invited.error?failure.status||502:502);
        }
        const saved=await db.from("exo_beta_invites").insert({user_id:invited.data.user.id,email,invited_by:user.id});
        if(saved.error)return reply("Invitation sent, but beta tracking failed. Do not grant PRO until this is resolved.",503);
        return reply("Invitation sent. BASIC access only until PRO is granted.");
      }
      if(!uuid(b.userId)||typeof b.grant!=="boolean"||b.confirmed!==true||b.userId===user.id)return reply("Select and confirm a valid tester.",400);
      if(b.grant&&(!Number.isInteger(b.days)||b.days<1||b.days>90))return reply("Choose a PRO duration from 1 to 90 days.",400);
      const changed=await db.rpc("exo_beta_set_pro",{p_user:b.userId,p_days:b.grant?b.days:null,p_grant:b.grant});
      if(changed.error)return reply("PRO change was rejected. Check that this is an invited tester without a pre-existing entitlement.",409);
      return reply(b.grant?"Temporary PRO granted.":"Temporary PRO revoked.");
    }
    if(b.action==="coach_reports"){
      const rows=await db.from("race_coach_reports").select("id,kind,question,answer_key,reason,created_at,reviewed_at").order("created_at",{ascending:false}).limit(50);
      if(rows.error)return reply("Could not load coach reports.",503);
      return reply("OK",200,{result:rows.data});
    }
    if(b.action==="coach_add_answer"){
      const question=clean(b.question,200),answer=clean(b.answer,2000),source=clean(b.source,500);
      const aliases=Array.isArray(b.aliases)?b.aliases.map((value:unknown)=>clean(value,100)).filter(Boolean):[];
      if(question.length<5||answer.length<20||aliases.length<1||aliases.length>10||aliases.some((value:string)=>value.length<3)||!/^https:\/\/[^\s]+$/.test(source))return reply("Question, answer, search phrases and an HTTPS source are required.",400);
      const inserted=await db.from("race_coach_custom_answers").insert({question,answer,aliases,source}).select("id").single();
      if(inserted.error)return reply("Could not add coach answer.",503);
      return reply("Answer added.",200,{result:inserted.data});
    }
    if(b.action==="coach_resolve"){
      if(!uuid(b.reportId))return reply("Select a valid report.",400);
      const updated=await db.from("race_coach_reports").update({reviewed_at:new Date().toISOString()}).eq("id",b.reportId).is("reviewed_at",null).select("id").single();
      if(updated.error)return reply("Could not resolve coach report.",503);
      return reply("Report resolved.",200,{result:updated.data});
    }

    async function result(fn:string,args:Record<string,unknown>){
      const r=await db.rpc(fn,args);
      if(r.error){if(safeErrors.has(r.error.message))return reply(r.error.message,409);return reply("Could not complete the request. Try again.",503)}
      return reply("OK",200,{result:r.data,role,canRestrict:rank>=2});
    }
    if(b.action==="list"){
      const link=["all","linked","unlinked"].includes(b.link)?b.link:"all";
      const verification=["all","Verified","Under review","Not verified"].includes(b.verification)?b.verification:"all";
      const account=["all","active","restricted","suspended"].includes(b.account)?b.account:"all";
      return await result("admin_list_drivers",{p_search:clean(b.search,100),p_link:link,p_verification:verification,p_account:account,p_page:validPage(b.page)});
    }
    if(b.action==="activity"){
      if(b.userId!==null&&b.userId!==undefined&&!uuid(b.userId))return reply("Select a valid driver.",400);
      return await result("admin_driver_activity",{p_user:b.userId||null,p_page:validPage(b.page)});
    }

    // The directory does not call Discord for every registered account. On
    // an individual detail page (and again on writes), check target hierarchy.
    async function targetCanBeManaged(target:string){
      if(rank<2||target===user.id)return false;
      const targetLink=await db.from("discord_links").select("discord_user_id").eq("user_id",target).maybeSingle();
      if(targetLink.error)throw new Error("Could not check target authority.");
      const targetId=targetLink.data?.discord_user_id;
      if(targetId!==undefined&&targetId!==null&&!snowflake(targetId))throw new Error("Could not check target authority.");
      const [guildInfo,targetMember]=await Promise.all([discord("/guilds/"+guild),snowflake(targetId)?discord("/guilds/"+guild+"/members/"+targetId,true):Promise.resolve(null)]);
      if(!snowflake(guildInfo?.owner_id))throw new Error("Could not check server ownership.");
      if(targetMember&&(targetMember.user?.id!==targetId||!Array.isArray(targetMember.roles)))throw new Error("Could not check target authority.");
      return targetId!==guildInfo.owner_id&&targetId!==actorId&&authority(targetMember)<rank;
    }
    if(b.action==="team_logo_reports")return await result("exo_admin_team_logo_list",{p_page:validPage(b.page)});
    if(b.action==="team_logo_report_detail"||b.action==="team_logo_report_decide"){
      if(!uuid(b.reportId))return reply("Select a valid report.",400);
      const row=await db.from("exo_team_logo_reports").select("team_id,uploader_id,status").eq("id",b.reportId).maybeSingle();
      if(row.error||!row.data)return reply("Report unavailable.",404);
      const owner=row.data.team_id?await db.from("exo_teams").select("owner_id").eq("id",row.data.team_id).maybeSingle():null;
      if(owner?.error)return reply("Could not check team authority.",503);
      const ownerId=owner?.data?.owner_id||null,uploaderId=row.data.uploader_id||null;
      let canManageTarget=false;
      try{canManageTarget=rank>=2&&row.data.status==="pending"&&(!ownerId||await targetCanBeManaged(ownerId))&&(!uploaderId||await targetCanBeManaged(uploaderId))}catch{}
      if(b.action==="team_logo_report_detail"){
        const detail=await db.rpc("exo_admin_team_logo_detail",{p_id:b.reportId});
        if(detail.error||!detail.data)return reply("Could not load report.",503);
        return reply("OK",200,{result:detail.data,role,canManageTarget});
      }
      if(!canManageTarget)return reply("Only authorised Founder or Admin may decide this report.",403);
      if(b.confirmed!==true||typeof b.uphold!=="boolean"||typeof b.reason!=="string"||!b.reason.trim()||b.reason.trim().length>500)return reply("Confirm your decision and enter a reason.",400);
      return await result("exo_admin_team_logo_decide",{p_id:b.reportId,p_uphold:b.uphold,p_reason:clean(b.reason,500),p_actor:actorId,p_expected_owner:ownerId,p_expected_uploader:uploaderId});
    }
    if(b.action==="picture_reports"){
      return await result("admin_picture_report_list",{p_status:["pending","upheld","dismissed","all"].includes(b.status)?b.status:"pending",p_page:validPage(b.page)});
    }
    if(b.action==="picture_report_detail"||b.action==="picture_report_decide"){
      if(!uuid(b.reportId))return reply("Select a valid report.",400);
      const row=await db.from("profile_picture_reports").select("target_user_id,status").eq("id",b.reportId).maybeSingle();
      if(row.error)return reply("Could not load the report.",503);
      if(!row.data)return reply("Report no longer exists.",404);
      const target=row.data.target_user_id;
      if(b.action==="picture_report_detail"){
        const detail=await db.rpc("admin_picture_report_detail",{p_id:b.reportId});
        if(detail.error||!detail.data)return reply("Could not load the report.",503);
        let canManageTarget=false;
        try{canManageTarget=row.data.status==="pending"&&await targetCanBeManaged(target)}catch{}
        return reply("OK",200,{result:detail.data,role,canRestrict:rank>=2,canManageTarget});
      }
      if(rank<2||!await targetCanBeManaged(target))return reply("Only Founder or Admin may decide reports against a lower-ranked driver.",403);
      if(b.confirmed!==true||typeof b.uphold!=="boolean"||typeof b.reason!=="string"||!b.reason.trim()||b.reason.trim().length>500)return reply("Confirm your decision and enter a reason.",400);
      return await result("admin_decide_picture_report",{p_id:b.reportId,p_target:target,p_uphold:b.uphold,p_reason:clean(b.reason,500),p_actor:actorId,p_actor_name:actorName,p_role:role});
    }
    if(!uuid(b.userId))return reply("Select a valid driver.",400);
    if(b.action==="warnings")return await result("admin_driver_warning_list",{p_user:b.userId,p_page:validPage(b.page)});
    if(b.action==="detail"){
      const detail=await db.rpc("admin_driver_detail",{p_user:b.userId,p_history_page:validPage(b.page)});
      if(detail.error)return reply("Could not load the driver. Try again.",503);
      let canManageTarget=false;
      try{canManageTarget=await targetCanBeManaged(b.userId)}catch{/* Read-only detail on an unavailable target check. */}
      let identityHistory=[];
      if(rank>=2&&canManageTarget){
        const history=await db.rpc("exo_admin_identity_history",{p_user:b.userId});
        if(history.error)return reply("Could not load identity audit. Try again.",503);
        identityHistory=history.data||[];
      }
      return reply("OK",200,{result:{...detail.data,identityHistory},role,canRestrict:rank>=2,canManageTarget});
    }
    // Authorisation is checked again here; the UI is not the security boundary.
    if(rank<2)return reply("Only Founder or Admin can manage restrictions.",403);
    if(!await targetCanBeManaged(b.userId))return reply("You cannot manage your own account or someone of equal or higher authority.",403);
    const reason=clean(b.reason,500);
    if(!reason||typeof b.reason!=="string"||b.reason.trim().length>500)return reply("Enter a reason of 1 to 500 characters.",400);
    if(b.action==="change_identity"){
      if(b.confirmed!==true)return reply("Confirm the identity change.",400);
      if(!uuid(b.ticket)||typeof b.name!=="string"||b.name.length>40
        ||!Array.isArray(b.platforms)||b.platforms.length>3
        ||!b.platforms.every((p:any)=>["PS5","Xbox","PC"].includes(p))
        ||!b.gamertags||typeof b.gamertags!=="object"||Array.isArray(b.gamertags))
        return reply("Enter a valid private ticket and identity.",400);
      return await result("exo_staff_change_identity",{
        p_user:b.userId,p_actor:actorId,p_role:role,p_ticket:b.ticket,p_reason:reason,
        p_name:b.name,p_platforms:b.platforms,p_gamertags:b.gamertags
      });
    }
    if(b.action==="issue_warning"){
      if(b.confirmed!==true)return reply("Confirm that the violation has been reviewed.",400);
      if(!["lap_integrity","community_conduct","reporting_abuse"].includes(b.category))return reply("Select an available warning category.",400);
      const reference=clean(b.reference,200);
      if(typeof b.reference!=="string"||b.reference.trim().length>200||reference.length<3)return reply("Enter a unique incident reference (3 to 200 characters).",400);
      return await result("admin_issue_driver_warning",{p_user:b.userId,p_category:b.category,p_reference:reference,p_reason:reason,p_actor:actorId,p_actor_name:actorName,p_role:role});
    }
    if(b.action==="overturn_warning"){
      if(!uuid(b.warningId))return reply("Select a valid warning.",400);
      return await result("admin_overturn_driver_warning",{p_user:b.userId,p_warning:b.warningId,p_reason:reason,p_actor:actorId,p_actor_name:actorName,p_role:role});
    }
    if(b.action==="restrict"){
      if(!Array.isArray(b.features)||b.features.length<1||b.features.length>4||!b.features.every((f:any)=>features.includes(f)))return reply("Choose at least one valid restriction.",400);
      if(b.minutes!==null&&(!Number.isInteger(b.minutes)||b.minutes<1||b.minutes>525600))return reply("Choose a duration from one minute to 365 days, or indefinite.",400);
      return await result("admin_add_driver_restrictions",{p_user:b.userId,p_features:[...new Set(b.features)],p_duration_minutes:b.minutes,p_reason:reason,p_actor:actorId,p_actor_name:actorName,p_role:role});
    }
    if(!uuid(b.restrictionId))return reply("Select a valid restriction.",400);
    return await result("admin_lift_driver_restriction",{p_user:b.userId,p_restriction:b.restrictionId,p_reason:reason,p_actor:actorId,p_actor_name:actorName,p_role:role});
  }catch{return reply("Could not verify staff access or complete the request. Please try again.",503)}
});
