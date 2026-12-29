-- ExOPITWALL V5: BASIC 5 / PRO 50 team capacity, including the owner.
-- Requires Team Hub Stage 1 + follow-up and Driver PRO membership migrations.
-- Additive enforcement; existing members, pending requests and permissions retained.
BEGIN;

-- Single authoritative policy; owner entitlement, never the joining driver's plan.
CREATE OR REPLACE FUNCTION public.exo_team_capacity_snapshot(p_team uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('tier',CASE WHEN allowance.is_pro THEN 'PRO' ELSE 'BASIC' END,
  'limit',CASE WHEN allowance.is_pro THEN 50 ELSE 5 END,
  'members',(SELECT count(*) FROM public.exo_team_members m WHERE m.team_id=t.id))
 FROM public.exo_teams t
 CROSS JOIN LATERAL (SELECT public.exo_driver_pro_badge_for(t.owner_id) AS is_pro) allowance
 WHERE t.id=p_team;
$$;
REVOKE ALL ON FUNCTION public.exo_team_capacity_snapshot(uuid) FROM PUBLIC,anon,authenticated;

-- Guard the shared write path, including old clients and all invitation types.
-- Admission updates the parent row even when its values are unchanged: competing
-- admissions serialize; stale repeatable-read writers fail rather than overfill.
-- The existing RPC advisory lock and permission checks are left untouched.
-- No checks on deletion, role-only changes, entitlement changes or owner transfer.
CREATE OR REPLACE FUNCTION public.exo_team_capacity_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE capacity jsonb;
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.team_id=OLD.team_id AND NEW.user_id=OLD.user_id THEN RETURN NEW; END IF;
 END IF;
 IF TG_TABLE_NAME='exo_team_members' THEN
  UPDATE public.exo_teams SET updated_at=updated_at WHERE id=NEW.team_id;
 ELSE
  PERFORM 1 FROM public.exo_teams WHERE id=NEW.team_id FOR UPDATE;
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Team no longer available.'; END IF;
 -- Order an existing entitlement's revocation/upgrade against the check.
 PERFORM 1 FROM public.exo_driver_pro_entitlements e
 JOIN public.exo_teams t ON t.owner_id=e.user_id WHERE t.id=NEW.team_id FOR SHARE OF e;
 capacity:=public.exo_team_capacity_snapshot(NEW.team_id);
 IF capacity IS NULL OR (capacity->>'members')::bigint >= (capacity->>'limit')::integer
 THEN RAISE EXCEPTION 'Team driver limit reached.'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.exo_team_capacity_guard() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS exo_team_capacity_members ON public.exo_team_members;
CREATE TRIGGER exo_team_capacity_members BEFORE INSERT OR UPDATE OF team_id,user_id ON public.exo_team_members
 FOR EACH ROW EXECUTE FUNCTION public.exo_team_capacity_guard();
DROP TRIGGER IF EXISTS exo_team_capacity_requests ON public.exo_team_requests;
CREATE TRIGGER exo_team_capacity_requests BEFORE INSERT ON public.exo_team_requests
 FOR EACH ROW EXECUTE FUNCTION public.exo_team_capacity_guard();
DROP TRIGGER IF EXISTS exo_team_capacity_links ON public.exo_team_invite_links;
CREATE TRIGGER exo_team_capacity_links BEFORE INSERT ON public.exo_team_invite_links
 FOR EACH ROW EXECUTE FUNCTION public.exo_team_capacity_guard();

-- Extend the supplied existing projections only. No owner UUID, grant dates,
-- billing source or private records returned. Existing roster visibility stays.
CREATE OR REPLACE FUNCTION public.exo_team_detail(p_team uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); my_role text; result jsonb; manages boolean;
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 SELECT role INTO my_role FROM public.exo_team_members WHERE user_id=me AND team_id=p_team;
 manages:=coalesce(my_role IN ('owner','manager'),false);
 SELECT jsonb_build_object('id',t.id,'name',t.name,'tag',t.tag,'about',t.about,'recruitment',t.recruitment,'require_public_laps',t.require_public_laps,'platforms',t.platforms,'simulators',t.simulators,
  'capacity',public.exo_team_capacity_snapshot(t.id),'myRole',my_role,'myRequest',(SELECT jsonb_build_object('id',r.id,'kind',r.kind) FROM public.exo_team_requests r WHERE r.team_id=t.id AND r.user_id=me),
  'members',coalesce((SELECT jsonb_agg(jsonb_build_object('publicId',p.public_id,'name',
    CASE WHEN public.driver_is_restricted(m.user_id,'full') THEN 'Unavailable driver' ELSE coalesce(p.display_name,'Unavailable driver') END,
    'role',m.role,'mine',m.user_id=me) ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END,lower(p.display_name),p.public_id)
    FROM public.exo_team_members m LEFT JOIN public.member_driver_profiles p ON p.user_id=m.user_id
    WHERE m.team_id=t.id AND (manages OR (p.public_id IS NOT NULL AND NOT public.driver_is_restricted(m.user_id,'full')))),'[]'::jsonb),
  'requests',CASE WHEN manages THEN coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.id,'kind',r.kind,'publicId',p.public_id,
    'experience',r.experience,'format',r.format,'message',r.message,
    'hasPublicLaps',public.exo_team_has_public_laps(r.user_id),
    'name',CASE WHEN public.driver_is_restricted(r.user_id,'full') THEN 'Unavailable driver' ELSE coalesce(p.display_name,'Unavailable driver') END) ORDER BY r.created_at)
    FROM public.exo_team_requests r LEFT JOIN public.member_driver_profiles p ON p.user_id=r.user_id WHERE r.team_id=t.id),'[]'::jsonb) ELSE '[]'::jsonb END)
 INTO result FROM public.exo_teams t WHERE t.id=p_team;
 RETURN result;
END; $$;
REVOKE ALL ON FUNCTION public.exo_team_detail(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_team_detail(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.exo_team_state()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); result jsonb;
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 SELECT jsonb_build_object('published',EXISTS(SELECT 1 FROM public.member_driver_profiles WHERE user_id=me),
  'profile',(SELECT jsonb_build_object('public_id',p.public_id,'display_name',p.display_name,'nationality',p.nationality,'platforms',p.platforms,'primary_simulator',p.primary_simulator) FROM public.member_driver_profiles p WHERE p.user_id=me),
  'hasPublicLaps',public.exo_team_has_public_laps(me),
  'notices',coalesce((SELECT jsonb_agg(jsonb_build_object('id',n.id,'name',n.team_name,'kind',n.kind,'outcome',n.outcome,'date',n.created_at) ORDER BY n.created_at DESC) FROM public.exo_team_notices n WHERE n.user_id=me),'[]'::jsonb),
  'incomingCount',(SELECT count(*) FROM public.exo_team_requests r JOIN public.exo_team_members m ON m.team_id=r.team_id WHERE m.user_id=me AND m.role IN ('owner','manager') AND r.kind='application'),
  'membership',(SELECT jsonb_build_object('teamId',m.team_id,'role',m.role) FROM public.exo_team_members m WHERE m.user_id=me),
  'requests',coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.id,'kind',r.kind,'teamId',t.id,'name',t.name,'tag',t.tag,'capacity',public.exo_team_capacity_snapshot(t.id)) ORDER BY r.created_at DESC)
   FROM public.exo_team_requests r JOIN public.exo_teams t ON t.id=r.team_id WHERE r.user_id=me),'[]'::jsonb)) INTO result;
 RETURN result;
END; $$;
REVOKE ALL ON FUNCTION public.exo_team_state() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_team_state() TO authenticated;

CREATE OR REPLACE FUNCTION public.exo_team_preview_invite_link(p_token text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE link public.exo_team_invite_links%ROWTYPE; result jsonb;
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
 SELECT * INTO link FROM public.exo_team_invite_links WHERE token_hash=sha256(convert_to(p_token,'UTF8'));
 IF NOT FOUND OR NOT public.exo_team_link_valid(link.id) THEN RETURN NULL; END IF;
 SELECT jsonb_build_object('teamId',link.team_id,'name',name,'tag',tag,'about',about,'requirePublicLaps',require_public_laps,'expiresAt',link.expires_at,'capacity',public.exo_team_capacity_snapshot(link.team_id))
 INTO result FROM public.exo_teams WHERE id=link.team_id;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.exo_team_preview_invite_link(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_team_preview_invite_link(text) TO authenticated;


-- Rollback-only integration tests. Use an isolated/staging Supabase database,
-- not production. Fixtures use generated UUIDs; no real account is changed.
-- Abort if unknown auth triggers might perform external side effects.
DO $$
DECLARE ids uuid[]; t uuid:=gen_random_uuid(); tag text:=upper(left(replace(t::text,'-',''),14));
BEGIN
 IF EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='auth.users'::regclass AND NOT tgisinternal AND tgenabled<>'D')
 THEN RAISE EXCEPTION 'Use an isolated staging database without custom auth.users triggers for synthetic fixtures.'; END IF;
 SELECT array_agg(gen_random_uuid()) INTO ids FROM generate_series(1,54);
 INSERT INTO auth.users(id,aud,role,email,is_anonymous)
 SELECT u,'authenticated','authenticated',u::text||'@example.invalid',false FROM unnest(ids) u;
 INSERT INTO public.member_driver_profiles(user_id,display_mode,display_name)
 SELECT u,'driver_name','Capacity Test Driver '||n FROM unnest(ids) WITH ORDINALITY AS v(u,n);
 INSERT INTO public.exo_teams(id,owner_id,name,tag,recruitment) VALUES(t,ids[1],'Capacity Test '||tag,tag,'applications');
 INSERT INTO public.exo_team_members(user_id,team_id,role)
 VALUES(ids[1],t,'owner'),(ids[2],t,'manager'),(ids[3],t,'driver'),(ids[4],t,'driver');
 -- Owner BASIC, manager PRO: manager's plan must NOT raise the cap.
 INSERT INTO public.exo_driver_pro_entitlements(user_id,source) VALUES(ids[2],'complimentary');
 PERFORM set_config('exo.capacity.ids',ids::text,true);
 PERFORM set_config('exo.capacity.invitee_public',(SELECT public_id FROM public.member_driver_profiles WHERE user_id=ids[7])::text,true);
 PERFORM set_config('exo.capacity.team',t::text,true);
 IF public.exo_team_capacity_snapshot(t) IS DISTINCT FROM jsonb_build_object('tier','BASIC','limit',5,'members',4)
 THEN RAISE EXCEPTION 'BASIC capacity incorrect'; END IF;
 IF has_function_privilege('authenticated','public.exo_team_capacity_snapshot(uuid)','EXECUTE')
 OR has_function_privilege('anon','public.exo_team_capacity_snapshot(uuid)','EXECUTE')
 OR has_function_privilege('authenticated','public.exo_team_capacity_guard()','EXECUTE')
 OR has_function_privilege('anon','public.exo_team_detail(uuid)','EXECUTE')
 OR has_function_privilege('anon','public.exo_team_state()','EXECUTE')
 OR has_function_privilege('anon','public.exo_team_preview_invite_link(text)','EXECUTE')
 OR has_table_privilege('authenticated','public.exo_team_members','INSERT')
 OR has_table_privilege('authenticated','public.exo_teams','UPDATE')
 OR has_table_privilege('authenticated','public.exo_driver_pro_entitlements','SELECT')
 THEN RAISE EXCEPTION 'Capacity permission leak'; END IF;
END $$;

-- Create requests and link while a place remains, then fill the fifth slot.
SET LOCAL ROLE authenticated;
DO $$
DECLARE ids uuid[]:=current_setting('exo.capacity.ids')::uuid[]; t uuid:=current_setting('exo.capacity.team')::uuid;
 link jsonb; invite_id uuid; app_id uuid; d jsonb;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',ids[6]::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',ids[6],'role','authenticated')::text,true);
 PERFORM public.exo_team_action('apply',p_team=>t,p_experience=>'Intermediate',p_format=>'Both');
 PERFORM set_config('request.jwt.claim.sub',ids[1]::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',ids[1],'role','authenticated')::text,true);
 -- Obtain the recipient's public ID through the fixture owner below instead
 -- of bypassing the public-ID requirement in the production invitation RPC.
 PERFORM public.exo_team_action('invite',p_team=>t,p_driver=>current_setting('exo.capacity.invitee_public')::uuid);
 link:=public.exo_team_create_invite_link(t);
 PERFORM set_config('exo.capacity.link',link->>'token',true);
 d:=public.exo_team_detail(t);
 SELECT (r->>'id')::uuid INTO app_id FROM jsonb_array_elements(d->'requests') r WHERE r->>'kind'='application';
 SELECT (r->>'id')::uuid INTO invite_id FROM jsonb_array_elements(d->'requests') r WHERE r->>'kind'='invitation';
 IF app_id IS NULL OR invite_id IS NULL THEN RAISE EXCEPTION 'Request fixtures missing'; END IF;
 PERFORM set_config('exo.capacity.application',app_id::text,true);
 PERFORM set_config('exo.capacity.invitation',invite_id::text,true);
END $$;
RESET ROLE;
INSERT INTO public.exo_team_members(user_id,team_id,role)
 VALUES((current_setting('exo.capacity.ids')::uuid[])[5],current_setting('exo.capacity.team')::uuid,'driver');
SET LOCAL ROLE authenticated;
DO $$
DECLARE ids uuid[]:=current_setting('exo.capacity.ids')::uuid[]; t uuid:=current_setting('exo.capacity.team')::uuid;
 app uuid:=current_setting('exo.capacity.application')::uuid; inv uuid:=current_setting('exo.capacity.invitation')::uuid; token text:=current_setting('exo.capacity.link'); d jsonb;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',ids[2]::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',ids[2],'role','authenticated')::text,true);
 d:=public.exo_team_detail(t)->'capacity';
 IF d IS DISTINCT FROM jsonb_build_object('tier','BASIC','limit',5,'members',5) THEN RAISE EXCEPTION 'BASIC boundary wrong'; END IF;
 BEGIN
  PERFORM public.exo_team_action('accept_request',p_request=>app);
  RAISE EXCEPTION 'Application accepted at capacity';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Team driver limit reached.' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.exo_team_create_invite_link(t);
  RAISE EXCEPTION 'Link created at capacity';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Team driver limit reached.' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claim.sub',ids[7]::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',ids[7],'role','authenticated')::text,true);
 IF (public.exo_team_state()->'requests'->0->'capacity') IS DISTINCT FROM d THEN RAISE EXCEPTION 'Invite capacity missing'; END IF;
 BEGIN
  PERFORM public.exo_team_action('accept_request',p_request=>inv);
  RAISE EXCEPTION 'Invitation accepted at capacity';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Team driver limit reached.' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claim.sub',ids[8]::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',ids[8],'role','authenticated')::text,true);
 IF (public.exo_team_preview_invite_link(token)->'capacity') IS DISTINCT FROM d THEN RAISE EXCEPTION 'Link capacity missing'; END IF;
 IF public.exo_team_detail(t)->'requests' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'Private requests leaked'; END IF;
 BEGIN
  PERFORM public.exo_team_accept_invite_link(token);
  RAISE EXCEPTION 'Invite link accepted at capacity';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Team driver limit reached.' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.exo_team_action('apply',p_team=>t,p_experience=>'Intermediate',p_format=>'Both');
  RAISE EXCEPTION 'New application accepted at capacity';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Team driver limit reached.' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.exo_team_action('accept_request',p_request=>app);
  RAISE EXCEPTION 'Outsider can accept application';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Request permission required.' THEN RAISE; END IF; END;
END $$;
RESET ROLE;

-- Upgrade owner; the same pending app, invite and link work and do not grant PRO.
INSERT INTO public.exo_driver_pro_entitlements(user_id,source,expires_at)
 VALUES((current_setting('exo.capacity.ids')::uuid[])[1],'complimentary',now()+interval '1 day');
SET LOCAL ROLE authenticated;
DO $$
DECLARE ids uuid[]:=current_setting('exo.capacity.ids')::uuid[]; t uuid:=current_setting('exo.capacity.team')::uuid;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',ids[2]::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',ids[2],'role','authenticated')::text,true);
 PERFORM public.exo_team_action('accept_request',p_request=>current_setting('exo.capacity.application')::uuid);
 PERFORM set_config('request.jwt.claim.sub',ids[7]::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',ids[7],'role','authenticated')::text,true);
 PERFORM public.exo_team_action('accept_request',p_request=>current_setting('exo.capacity.invitation')::uuid);
 PERFORM set_config('request.jwt.claim.sub',ids[8]::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',ids[8],'role','authenticated')::text,true);
 PERFORM public.exo_team_accept_invite_link(current_setting('exo.capacity.link'));
 IF public.exo_my_driver_pro() THEN RAISE EXCEPTION 'Team member inherited PRO'; END IF;
 IF public.exo_team_detail(t)->'capacity' IS DISTINCT FROM jsonb_build_object('tier','PRO','limit',50,'members',8)
 THEN RAISE EXCEPTION 'PRO upgrade or joins incorrect'; END IF;
END $$;
RESET ROLE;
DO $$
DECLARE ids uuid[]:=current_setting('exo.capacity.ids')::uuid[]; t uuid:=current_setting('exo.capacity.team')::uuid;
BEGIN
 INSERT INTO public.exo_team_members(user_id,team_id,role) SELECT u,t,'driver' FROM unnest(ids[9:50]) u;
 IF public.exo_team_capacity_snapshot(t) IS DISTINCT FROM jsonb_build_object('tier','PRO','limit',50,'members',50)
 THEN RAISE EXCEPTION 'PRO boundary incorrect'; END IF;
 BEGIN
  INSERT INTO public.exo_team_members(user_id,team_id,role) VALUES(ids[51],t,'driver');
  RAISE EXCEPTION '51st driver admitted';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Team driver limit reached.' THEN RAISE; END IF; END;
 -- Expiry, revocation and ownership transfer do not delete or demote members.
 UPDATE public.exo_driver_pro_entitlements SET granted_at=now()-interval '2 days',expires_at=now()-interval '1 day' WHERE user_id=ids[1];
 IF public.exo_team_capacity_snapshot(t) IS DISTINCT FROM jsonb_build_object('tier','BASIC','limit',5,'members',50) THEN RAISE EXCEPTION 'Expiry lost existing members'; END IF;
 UPDATE public.exo_driver_pro_entitlements SET expires_at=NULL,revoked_at=now() WHERE user_id=ids[1];
 IF public.exo_team_capacity_snapshot(t) IS DISTINCT FROM jsonb_build_object('tier','BASIC','limit',5,'members',50) THEN RAISE EXCEPTION 'Revocation lost existing members'; END IF;
 UPDATE public.exo_driver_pro_entitlements SET revoked_at=NULL WHERE user_id=ids[1];
 PERFORM set_config('exo.capacity.transfer_public',(SELECT public_id FROM public.member_driver_profiles WHERE user_id=ids[3])::text,true);
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE ids uuid[]:=current_setting('exo.capacity.ids')::uuid[]; t uuid:=current_setting('exo.capacity.team')::uuid;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',ids[1]::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',ids[1],'role','authenticated')::text,true);
 PERFORM public.exo_team_action('transfer',p_team=>t,p_driver=>current_setting('exo.capacity.transfer_public')::uuid);
 IF public.exo_team_detail(t)->'capacity' IS DISTINCT FROM jsonb_build_object('tier','BASIC','limit',5,'members',50) THEN RAISE EXCEPTION 'Transfer lost existing members'; END IF;
 IF public.exo_team_state()->'membership'->>'role' IS DISTINCT FROM 'manager' THEN RAISE EXCEPTION 'Former owner role changed unexpectedly'; END IF;
 PERFORM set_config('request.jwt.claim.sub',ids[50]::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',ids[50],'role','authenticated')::text,true);
 PERFORM public.exo_team_action('leave',p_team=>t);
END $$;
RESET ROLE;
DO $$
DECLARE ids uuid[]:=current_setting('exo.capacity.ids')::uuid[]; t uuid:=current_setting('exo.capacity.team')::uuid;
BEGIN
 IF (public.exo_team_capacity_snapshot(t)->>'members')::integer<>49 THEN RAISE EXCEPTION 'Over-capacity leave blocked'; END IF;
 BEGIN
  INSERT INTO public.exo_team_members(user_id,team_id,role) VALUES(ids[51],t,'driver');
  RAISE EXCEPTION 'Over-capacity admission allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Team driver limit reached.' THEN RAISE; END IF; END;
 DELETE FROM public.exo_team_members WHERE team_id=t AND user_id=ANY(ids[5:49]);
 IF public.exo_team_capacity_snapshot(t) IS DISTINCT FROM jsonb_build_object('tier','BASIC','limit',5,'members',4) THEN RAISE EXCEPTION 'Capacity did not recover'; END IF;
 INSERT INTO public.exo_team_members(user_id,team_id,role) VALUES(ids[51],t,'driver');
 IF (public.exo_team_capacity_snapshot(t)->>'members')::integer<>5 THEN RAISE EXCEPTION 'Reopened space cannot be filled'; END IF;
END $$;
ROLLBACK;
SELECT true AS team_capacity_rollback_passed;
