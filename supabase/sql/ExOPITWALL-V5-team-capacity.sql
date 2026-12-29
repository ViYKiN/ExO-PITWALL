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

COMMIT;
SELECT true AS team_capacity_ready;
