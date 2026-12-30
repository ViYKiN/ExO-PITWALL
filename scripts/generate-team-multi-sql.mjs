import {readFileSync,writeFileSync} from 'node:fs'

const root=new URL('../',import.meta.url)
const read=path=>readFileSync(new URL(path,root),'utf8')
const path=new URL('supabase/sql/ExOPITWALL-V5-team-multi-membership.sql',root)
const stage=read('supabase/sql/ExOPITWALL-V5-team-hub-stage1.sql')
const follow=read('supabase/sql/ExOPITWALL-V5-team-hub-followup.sql')
const capacity=read('supabase/sql/ExOPITWALL-V5-team-capacity.sql')
const one=(text,name)=>{
 const expression=new RegExp(`CREATE (?:OR REPLACE )?FUNCTION public\\.${name}\\(`,'g')
 let match,last
 while((match=expression.exec(text)))last=match.index
 if(last===undefined)throw Error('Missing function '+name)
 const end=text.indexOf('$$;',text.indexOf('AS $$',last))+3
 if(end<3)throw Error('Missing end '+name)
 return text.slice(last,end).replace(/^CREATE FUNCTION/,'CREATE OR REPLACE FUNCTION')
}
const change=(text,before,after)=>{
 if(!text.includes(before))throw Error('Missing patch: '+before)
 return text.replaceAll(before,after)
}
let action=one(stage,'exo_team_action')
action=change(action,' SELECT * INTO mine FROM public.exo_team_members WHERE user_id=me;','')
action=change(action,"  IF mine.user_id IS NOT NULL THEN RAISE EXCEPTION 'Leave your current team before joining another.'; END IF;","  IF (SELECT count(*) FROM public.exo_team_members WHERE user_id=me)>=public.exo_team_member_limit(me) THEN RAISE EXCEPTION 'Team membership limit reached.'; END IF;")
action=change(action,' SELECT * INTO t FROM public.exo_teams WHERE id=p_team FOR UPDATE;',' SELECT * INTO mine FROM public.exo_team_members WHERE user_id=me AND team_id=p_team;\n SELECT * INTO t FROM public.exo_teams WHERE id=p_team FOR UPDATE;')
action=change(action,' manages:=coalesce('," IF (public.exo_team_policy(t.id)->>'status')='suspended' AND p_action NOT IN ('leave','remove','transfer','disband') THEN RAISE EXCEPTION 'Team suspended pending eligible PRO ownership.'; END IF;\n IF (public.exo_team_policy(t.id)->>'status')='grace' AND p_action IN ('apply','invite','accept_request') THEN RAISE EXCEPTION 'Admissions are paused during the team grace period.'; END IF;\n IF mine.user_id IS NOT NULL AND (public.exo_team_member_state(me,t.id)->>'status')='suspended' AND p_action NOT IN ('leave','transfer','disband') THEN RAISE EXCEPTION 'This membership is suspended. Retain one team or renew PRO.'; END IF;\n manages:=coalesce(")
action=change(action,"IF EXISTS(SELECT 1 FROM public.exo_team_members WHERE user_id=target) THEN RAISE EXCEPTION 'Driver is already in a team.'; END IF;","IF (SELECT count(*) FROM public.exo_team_members WHERE user_id=target)>=public.exo_team_member_limit(target) THEN RAISE EXCEPTION 'Driver''s team membership limit reached.'; END IF;")
action=change(action,'UPDATE public.exo_team_members SET role=p_role WHERE user_id=target;','UPDATE public.exo_team_members SET role=p_role WHERE user_id=target AND team_id=t.id;')
action=change(action,"UPDATE public.exo_team_members SET role='manager' WHERE user_id=me;","UPDATE public.exo_team_members SET role='manager' WHERE user_id=me AND team_id=t.id;")
action=change(action,"UPDATE public.exo_team_members SET role='owner' WHERE user_id=target;","UPDATE public.exo_team_members SET role='owner' WHERE user_id=target AND team_id=t.id;")
action=change(action,"    UPDATE public.exo_team_members SET role='manager' WHERE user_id=me AND team_id=t.id;","    IF (SELECT count(*) FROM public.exo_team_members WHERE team_id=t.id)>5 AND NOT public.exo_driver_pro_badge_for(target) THEN RAISE EXCEPTION 'The new owner needs PRO for this team size.'; END IF;\n    UPDATE public.exo_team_members SET role='manager' WHERE user_id=me AND team_id=t.id;")
let state=one(capacity,'exo_team_state')
state=change(state,"  'membership',(SELECT jsonb_build_object('teamId',m.team_id,'role',m.role) FROM public.exo_team_members m WHERE m.user_id=me),","  'membership',(SELECT jsonb_build_object('teamId',m.team_id,'role',m.role) FROM public.exo_team_members m WHERE m.user_id=me ORDER BY m.joined_at,m.team_id LIMIT 1),\n  'memberships',coalesce((SELECT jsonb_agg(jsonb_build_object('teamId',m.team_id,'role',m.role,'name',t.name,'tag',t.tag,'status',public.exo_team_member_state(me,m.team_id),'teamStatus',public.exo_team_policy(m.team_id)) ORDER BY m.joined_at,m.team_id) FROM public.exo_team_members m JOIN public.exo_teams t ON t.id=m.team_id WHERE m.user_id=me),'[]'::jsonb),\n  'memberLimit',public.exo_team_member_limit(me),'serverNow',now(),")
state=change(state,"'capacity',public.exo_team_capacity_snapshot(t.id)","'capacity',public.exo_team_policy(t.id)")
let detail=one(capacity,'exo_team_detail')
detail=change(detail,' manages:=coalesce(my_role'," IF (public.exo_team_policy(p_team)->>'status')='suspended' THEN\n  RETURN (SELECT jsonb_build_object('id',t.id,'name',t.name,'tag',t.tag,'status','suspended','capacity',public.exo_team_policy(t.id),'myRole',my_role,'members',CASE WHEN my_role='owner' THEN coalesce((SELECT jsonb_agg(jsonb_build_object('publicId',p.public_id,'name',p.display_name,'role',m.role,'mine',m.user_id=me)) FROM public.exo_team_members m JOIN public.member_driver_profiles p ON p.user_id=m.user_id WHERE m.team_id=t.id),'[]'::jsonb) ELSE '[]'::jsonb END,'requests','[]'::jsonb) FROM public.exo_teams t WHERE t.id=p_team);\n END IF;\n IF my_role IS NOT NULL AND (public.exo_team_member_state(me,p_team)->>'status')='suspended' THEN\n  RETURN (SELECT jsonb_build_object('id',t.id,'name',t.name,'tag',t.tag,'status','member_suspended','capacity',public.exo_team_policy(t.id),'myRole',my_role,'members','[]'::jsonb,'requests','[]'::jsonb) FROM public.exo_teams t WHERE t.id=p_team);\n END IF;\n manages:=coalesce(my_role")
detail=change(detail,"  'capacity',public.exo_team_capacity_snapshot(t.id),'myRole'","  'capacity',public.exo_team_policy(t.id),'status',(public.exo_team_policy(t.id)->>'status'),'myRole'")
let invite=one(follow,'exo_team_accept_invite_link')
invite=change(invite,"IF EXISTS(SELECT 1 FROM public.exo_team_members WHERE user_id=me) THEN RAISE EXCEPTION 'Leave your current team before joining another.'; END IF;","IF (SELECT count(*) FROM public.exo_team_members WHERE user_id=me)>=public.exo_team_member_limit(me) THEN RAISE EXCEPTION 'Team membership limit reached.'; END IF;")
invite=change(invite," IF NOT FOUND OR t.recruitment='closed' THEN RAISE EXCEPTION 'Recruitment is closed.'; END IF;"," IF NOT FOUND OR t.recruitment='closed' OR (public.exo_team_policy(t.id)->>'status')<>'active' THEN RAISE EXCEPTION 'Recruitment is closed.'; END IF;")
let link=one(follow,'exo_team_link_valid')
link=change(link,"AND NOT public.driver_is_restricted(l.issuer_id,'full')","AND NOT public.driver_is_restricted(l.issuer_id,'full') AND (public.exo_team_policy(t.id)->>'status')='active'")
let createLink=one(follow,'exo_team_create_invite_link')
createLink=change(createLink," IF NOT EXISTS(SELECT 1 FROM public.exo_teams WHERE id=p_team AND recruitment<>'closed') THEN RAISE EXCEPTION 'Recruitment is closed.'; END IF;"," IF NOT EXISTS(SELECT 1 FROM public.exo_teams WHERE id=p_team AND recruitment<>'closed') OR (public.exo_team_policy(p_team)->>'status')<>'active' THEN RAISE EXCEPTION 'Recruitment is closed.'; END IF;")
let saveLogo=one(follow,'exo_team_save_logo')
saveLogo=change(saveLogo," IF p_image IS NULL THEN DELETE", " IF (public.exo_team_policy(p_team)->>'status')='suspended' OR (public.exo_team_member_state(me,p_team)->>'status')='suspended' THEN RAISE EXCEPTION 'Team suspended.'; END IF;\n IF p_image IS NULL THEN DELETE")
let listLinks=one(follow,'exo_team_list_invite_links')
listLinks=change(listLinks," RETURN coalesce((SELECT jsonb_agg", " IF (public.exo_team_policy(p_team)->>'status')='suspended' OR (public.exo_team_member_state(auth.uid(),p_team)->>'status')='suspended' THEN RAISE EXCEPTION 'Team suspended.'; END IF;\n RETURN coalesce((SELECT jsonb_agg")
const base=readFileSync(path,'utf8').split('\n-- Updated RPCs preserve')[0].replace(/\nCOMMIT;\s*$/,'')
const blocks=[state,detail,action,invite,link,createLink,saveLogo,listLinks]
writeFileSync(path,base+'\n\n-- Updated RPCs preserve the existing signatures and grants.\n'+blocks.join('\n\n')+'\n\nCOMMIT;\n')
