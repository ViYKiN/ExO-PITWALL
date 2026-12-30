-- TEST ONLY. Use psql on a NEW EMPTY local PostgreSQL 15+ database named
-- exo_team_test_... . Never run on hosted Supabase or production.
-- Requires a local superuser because it creates test roles and schemas.
\set ON_ERROR_STOP on
DO $$ BEGIN
 IF current_database() NOT LIKE 'exo_team_test_%' OR to_regclass('auth.users') IS NOT NULL
 THEN RAISE EXCEPTION 'Use a new empty local exo_team_test_ database only.'; END IF;
END $$;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END $$;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY,is_anonymous boolean DEFAULT false);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated,anon;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated,anon;
CREATE TABLE public.driver_profiles(user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,driver_name text,gamertags jsonb);
CREATE TABLE public.member_driver_profiles(user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,public_id uuid UNIQUE,display_name text,nationality text DEFAULT '',platforms jsonb DEFAULT '[]',primary_simulator text DEFAULT '');
CREATE TABLE public.driver_data(user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,records jsonb);
CREATE TABLE public.leaderboard_visibility(user_id uuid PRIMARY KEY,enabled boolean NOT NULL);
CREATE TABLE public.test_laps(user_id uuid,driver_name text,car text,track text,car_class text,game text,platform text,conditions text,lap_ms integer,verified boolean);
CREATE VIEW public.leaderboard_eligible_laps AS SELECT l.* FROM public.test_laps l JOIN public.leaderboard_visibility v USING(user_id) WHERE v.enabled;
CREATE TABLE public.test_suspended(user_id uuid PRIMARY KEY);
CREATE FUNCTION public.driver_is_restricted(p_user_id uuid,p_feature text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT EXISTS(SELECT 1 FROM public.test_suspended WHERE user_id=p_user_id) $$;
CREATE FUNCTION public.exo_member_profiles_allowed() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT EXISTS(SELECT 1 FROM auth.users WHERE id=auth.uid() AND NOT is_anonymous) AND NOT public.driver_is_restricted(auth.uid(),'full') $$;
GRANT SELECT,UPDATE ON public.driver_profiles,public.driver_data TO authenticated;
INSERT INTO auth.users(id) SELECT ('00000000-0000-4000-8000-00000000000'||n)::uuid FROM generate_series(1,6) n;
UPDATE auth.users SET is_anonymous=true WHERE id='00000000-0000-4000-8000-000000000005';
INSERT INTO public.driver_profiles SELECT id,'Driver '||right(id::text,1),'{}'::jsonb FROM auth.users;
INSERT INTO public.member_driver_profiles(user_id,public_id,display_name) SELECT id,('10000000-0000-4000-8000-00000000000'||right(id::text,1))::uuid,'Driver '||right(id::text,1) FROM auth.users;
INSERT INTO public.leaderboard_visibility SELECT id,true FROM auth.users;
INSERT INTO public.test_laps SELECT id,'Driver','Car','Spa','GT3','Assetto Corsa Competizione','PC','Dry',140000,false FROM auth.users WHERE NOT is_anonymous;
INSERT INTO public.driver_data SELECT id,'[]'::jsonb FROM auth.users;
\ir ../sql/ExOPITWALL-V5-team-hub-stage1.sql
\ir ../sql/ExOPITWALL-V5-team-hub-followup.sql
CREATE TABLE public.exo_driver_pro_entitlements (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 granted_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz,
 revoked_at timestamptz,
 source text NOT NULL CHECK(source IN ('complimentary','subscription')),
 CHECK(expires_at IS NULL OR expires_at>granted_at)
);
CREATE FUNCTION public.exo_driver_pro_badge_for(p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS (
  SELECT 1 FROM public.exo_driver_pro_entitlements e
  JOIN auth.users u ON u.id=e.user_id
  WHERE e.user_id=p_user_id
   AND coalesce(to_jsonb(u)->>'is_anonymous','false')='false'
   AND e.revoked_at IS NULL AND e.granted_at<=now()
   AND (e.expires_at IS NULL OR e.expires_at>now())
   AND NOT public.driver_is_restricted(e.user_id,'full')
 );
$$;

\ir ../sql/ExOPITWALL-V5-team-capacity.sql
BEGIN;

ALTER TABLE public.exo_team_members DROP CONSTRAINT exo_team_members_pkey;
ALTER TABLE public.exo_team_members ADD PRIMARY KEY(team_id,user_id);
ALTER TABLE public.exo_team_members ADD COLUMN retain_on_basic boolean NOT NULL DEFAULT false;
ALTER TABLE public.exo_teams ADD COLUMN suspension_latched_at timestamptz;
CREATE UNIQUE INDEX exo_team_one_basic_choice ON public.exo_team_members(user_id) WHERE retain_on_basic;
CREATE INDEX exo_team_members_user ON public.exo_team_members(user_id);

CREATE TABLE public.exo_team_downgrades(
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 started_at timestamptz NOT NULL
);
ALTER TABLE public.exo_team_downgrades ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.exo_team_downgrades FROM PUBLIC,anon,authenticated;

-- A confirmed renewal clears the recorded downgrade. Natural expiry is read
-- from the entitlement timestamp, so a scheduled job or client clock is not trusted.
CREATE FUNCTION public.exo_team_entitlement_transition()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ended timestamptz;
BEGIN
 IF TG_OP='DELETE' THEN
  ended:=least(coalesce(OLD.revoked_at,OLD.expires_at,now()),now());
  INSERT INTO public.exo_team_downgrades(user_id,started_at) VALUES(OLD.user_id,ended)
   ON CONFLICT(user_id) DO UPDATE SET started_at=least(public.exo_team_downgrades.started_at,excluded.started_at);
  RETURN OLD;
 END IF;
 IF NEW.revoked_at IS NULL AND NEW.granted_at<=now() AND (NEW.expires_at IS NULL OR NEW.expires_at>now()) THEN
  IF TG_OP='INSERT' OR OLD.revoked_at IS NOT NULL OR OLD.expires_at<=now() THEN
   DELETE FROM public.exo_team_downgrades WHERE user_id=NEW.user_id;
   UPDATE public.exo_teams SET suspension_latched_at=NULL WHERE owner_id=NEW.user_id;
  END IF;
 ELSE
  ended:=least(coalesce(NEW.revoked_at,NEW.expires_at,now()),now());
  INSERT INTO public.exo_team_downgrades(user_id,started_at) VALUES(NEW.user_id,ended)
   ON CONFLICT(user_id) DO UPDATE SET started_at=least(public.exo_team_downgrades.started_at,excluded.started_at);
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.exo_team_entitlement_transition() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER exo_team_entitlement_transition AFTER INSERT OR UPDATE OR DELETE ON public.exo_driver_pro_entitlements
 FOR EACH ROW EXECUTE FUNCTION public.exo_team_entitlement_transition();

CREATE FUNCTION public.exo_team_downgrade_start(p_user uuid)
RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN public.exo_driver_pro_badge_for(p_user) THEN NULL
 ELSE (SELECT min(ended) FROM (VALUES
       ((SELECT CASE WHEN e.revoked_at IS NOT NULL AND e.expires_at IS NOT NULL THEN least(e.revoked_at,e.expires_at)
                     ELSE coalesce(e.revoked_at,e.expires_at) END FROM public.exo_driver_pro_entitlements e WHERE e.user_id=p_user)),
       ((SELECT d.started_at FROM public.exo_team_downgrades d WHERE d.user_id=p_user))) times(ended)) END;
$$;
REVOKE ALL ON FUNCTION public.exo_team_downgrade_start(uuid) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.exo_team_member_limit(p_user uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN public.exo_driver_pro_badge_for(p_user) THEN 2 ELSE 1 END;
$$;
REVOKE ALL ON FUNCTION public.exo_team_member_limit(uuid) FROM PUBLIC,anon,authenticated;

-- Existing memberships are never deleted. A BASIC driver with two memberships
-- can select one to retain; until grace ends both remain visible and usable.
CREATE FUNCTION public.exo_team_member_state(p_user uuid,p_team uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE total integer; started timestamptz; keep uuid;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.exo_team_members WHERE user_id=p_user AND team_id=p_team) THEN RETURN NULL; END IF;
 SELECT count(*) INTO total FROM public.exo_team_members WHERE user_id=p_user;
 IF public.exo_team_member_limit(p_user)=2 OR total<=1 THEN RETURN jsonb_build_object('status','active','serverNow',now()); END IF;
 started:=public.exo_team_downgrade_start(p_user);
 IF started IS NULL THEN started:=now(); END IF;
 IF now()<started+interval '7 days' THEN RETURN jsonb_build_object('status','grace','serverNow',now(),'graceEndsAt',started+interval '7 days'); END IF;
 SELECT team_id INTO keep FROM public.exo_team_members WHERE user_id=p_user AND retain_on_basic LIMIT 1;
 IF keep IS NULL THEN SELECT team_id INTO keep FROM public.exo_team_members WHERE user_id=p_user ORDER BY joined_at,team_id LIMIT 1; END IF;
 RETURN jsonb_build_object('status',CASE WHEN keep=p_team THEN 'active' ELSE 'suspended' END,'serverNow',now(),'retainedTeamId',keep);
END $$;
REVOKE ALL ON FUNCTION public.exo_team_member_state(uuid,uuid) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.exo_team_choose_basic_membership(p_team uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); started timestamptz;
BEGIN
 PERFORM pg_advisory_xact_lock(673241,1);
 IF NOT public.exo_member_profiles_allowed() OR NOT EXISTS(SELECT 1 FROM public.exo_team_members WHERE user_id=me AND team_id=p_team)
 THEN RAISE EXCEPTION 'Team membership required.'; END IF;
 IF public.exo_team_member_limit(me)=2 THEN RAISE EXCEPTION 'Your PRO membership is active.'; END IF;
 IF (SELECT count(*) FROM public.exo_team_members WHERE user_id=me)<2 THEN RAISE EXCEPTION 'No excess membership to choose.'; END IF;
 started:=public.exo_team_downgrade_start(me);
 IF started IS NULL OR now()>=started+interval '7 days' THEN RAISE EXCEPTION 'The choice window has ended.'; END IF;
 IF EXISTS(SELECT 1 FROM public.exo_team_members WHERE user_id=me AND role='owner' AND team_id<>p_team)
 THEN RAISE EXCEPTION 'Transfer ownership before choosing another team.'; END IF;
 UPDATE public.exo_team_members SET retain_on_basic=false WHERE user_id=me AND retain_on_basic;
 UPDATE public.exo_team_members SET retain_on_basic=true WHERE user_id=me AND team_id=p_team;
 RETURN jsonb_build_object('ok',true,'teamId',p_team,'serverNow',now());
END $$;
REVOKE ALL ON FUNCTION public.exo_team_choose_basic_membership(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_team_choose_basic_membership(uuid) TO authenticated;

CREATE FUNCTION public.exo_team_policy(p_team uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE owner uuid; total integer; owned integer; started timestamptz; pro boolean; latched timestamptz;
BEGIN
 SELECT owner_id,suspension_latched_at INTO owner,latched FROM public.exo_teams WHERE id=p_team;
 IF owner IS NULL THEN RETURN NULL; END IF;
 SELECT count(*) INTO total FROM public.exo_team_members WHERE team_id=p_team;
 SELECT count(*) INTO owned FROM public.exo_teams WHERE owner_id=owner;
 pro:=public.exo_driver_pro_badge_for(owner);
 IF pro OR (latched IS NULL AND owned<=1 AND total<=5) THEN
  RETURN jsonb_build_object('status','active','tier',CASE WHEN pro THEN 'PRO' ELSE 'BASIC' END,'limit',CASE WHEN pro THEN 50 ELSE 5 END,'members',total,'serverNow',now());
 END IF;
 started:=public.exo_team_downgrade_start(owner);
 IF started IS NULL THEN started:=now(); END IF;
 RETURN jsonb_build_object('status',CASE WHEN latched IS NOT NULL OR now()>=started+interval '7 days' THEN 'suspended' ELSE 'grace' END,
  'tier','BASIC','limit',5,'members',total,'serverNow',now(),'graceEndsAt',started+interval '7 days','ownedTeams',owned);
END $$;
REVOKE ALL ON FUNCTION public.exo_team_policy(uuid) FROM PUBLIC,anon,authenticated;

-- Existing BASIC teams over capacity get an initial grace timestamp. The old
-- single-team schema cannot contain two owned teams before this migration.
INSERT INTO public.exo_team_downgrades(user_id,started_at)
 SELECT t.owner_id,now() FROM public.exo_teams t WHERE NOT public.exo_driver_pro_badge_for(t.owner_id)
 AND (SELECT count(*) FROM public.exo_team_members WHERE team_id=t.id)>5
 ON CONFLICT(user_id) DO NOTHING;

-- All team joins and ownership changes are serialized even for trusted direct
-- writes, and cannot bypass the entitlement or current team policy.
CREATE FUNCTION public.exo_team_member_admission()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(673241,1);
 IF TG_OP='UPDATE' AND OLD.team_id=NEW.team_id AND OLD.user_id=NEW.user_id THEN RETURN NEW; END IF;
 IF (SELECT count(*) FROM public.exo_team_members WHERE user_id=NEW.user_id)>=public.exo_team_member_limit(NEW.user_id)
 THEN RAISE EXCEPTION 'Team membership limit reached.'; END IF;
 IF (public.exo_team_policy(NEW.team_id)->>'status') IS DISTINCT FROM 'active'
 THEN RAISE EXCEPTION 'This team is not accepting new members.'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.exo_team_member_admission() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER exo_team_member_admission BEFORE INSERT OR UPDATE OF team_id,user_id ON public.exo_team_members
 FOR EACH ROW EXECUTE FUNCTION public.exo_team_member_admission();

CREATE FUNCTION public.exo_team_latch_on_leave()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF (public.exo_team_policy(OLD.team_id)->>'status')='suspended' THEN
  UPDATE public.exo_teams SET suspension_latched_at=coalesce(suspension_latched_at,now()) WHERE id=OLD.team_id;
 END IF;
 RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.exo_team_latch_on_leave() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER exo_team_latch_on_leave BEFORE DELETE ON public.exo_team_members
 FOR EACH ROW EXECUTE FUNCTION public.exo_team_latch_on_leave();

CREATE FUNCTION public.exo_team_owner_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(673241,1);
 IF TG_OP='UPDATE' AND NEW.owner_id=OLD.owner_id THEN RETURN NEW; END IF;
 IF (SELECT count(*) FROM public.exo_teams WHERE owner_id=NEW.owner_id)>=public.exo_team_member_limit(NEW.owner_id)
 THEN RAISE EXCEPTION 'Team ownership limit reached.'; END IF;
 IF TG_OP='UPDATE' AND (public.exo_team_policy(OLD.id)->>'status')='suspended' AND NOT public.exo_driver_pro_badge_for(NEW.owner_id)
 THEN RAISE EXCEPTION 'A suspended team requires an eligible PRO owner.'; END IF;
 IF TG_OP='UPDATE' AND (public.exo_team_policy(OLD.id)->>'status')='suspended' THEN
  UPDATE public.exo_teams SET suspension_latched_at=coalesce(suspension_latched_at,now())
   WHERE owner_id=OLD.owner_id AND id<>OLD.id;
  NEW.suspension_latched_at:=NULL;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.exo_team_owner_limit() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER exo_team_owner_limit BEFORE INSERT OR UPDATE OF owner_id ON public.exo_teams
 FOR EACH ROW EXECUTE FUNCTION public.exo_team_owner_limit();







-- Updated RPCs preserve the existing signatures and grants.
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
  'membership',(SELECT jsonb_build_object('teamId',m.team_id,'role',m.role) FROM public.exo_team_members m WHERE m.user_id=me ORDER BY m.joined_at,m.team_id LIMIT 1),
  'memberships',coalesce((SELECT jsonb_agg(jsonb_build_object('teamId',m.team_id,'role',m.role,'name',t.name,'tag',t.tag,'status',public.exo_team_member_state(me,m.team_id),'teamStatus',public.exo_team_policy(m.team_id)) ORDER BY m.joined_at,m.team_id) FROM public.exo_team_members m JOIN public.exo_teams t ON t.id=m.team_id WHERE m.user_id=me),'[]'::jsonb),
  'memberLimit',public.exo_team_member_limit(me),'serverNow',now(),
  'requests',coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.id,'kind',r.kind,'teamId',t.id,'name',t.name,'tag',t.tag,'capacity',public.exo_team_policy(t.id)) ORDER BY r.created_at DESC)
   FROM public.exo_team_requests r JOIN public.exo_teams t ON t.id=r.team_id WHERE r.user_id=me),'[]'::jsonb)) INTO result;
 RETURN result;
END; $$;

CREATE OR REPLACE FUNCTION public.exo_team_detail(p_team uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); my_role text; result jsonb; manages boolean;
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 SELECT role INTO my_role FROM public.exo_team_members WHERE user_id=me AND team_id=p_team;
 IF (public.exo_team_policy(p_team)->>'status')='suspended' THEN
  RETURN (SELECT jsonb_build_object('id',t.id,'name',t.name,'tag',t.tag,'status','suspended','capacity',public.exo_team_policy(t.id),'myRole',my_role,'members',CASE WHEN my_role='owner' THEN coalesce((SELECT jsonb_agg(jsonb_build_object('publicId',p.public_id,'name',p.display_name,'role',m.role,'mine',m.user_id=me)) FROM public.exo_team_members m JOIN public.member_driver_profiles p ON p.user_id=m.user_id WHERE m.team_id=t.id),'[]'::jsonb) ELSE '[]'::jsonb END,'requests','[]'::jsonb) FROM public.exo_teams t WHERE t.id=p_team);
 END IF;
 IF my_role IS NOT NULL AND (public.exo_team_member_state(me,p_team)->>'status')='suspended' THEN
  RETURN (SELECT jsonb_build_object('id',t.id,'name',t.name,'tag',t.tag,'status','member_suspended','capacity',public.exo_team_policy(t.id),'myRole',my_role,'members','[]'::jsonb,'requests','[]'::jsonb) FROM public.exo_teams t WHERE t.id=p_team);
 END IF;
 manages:=coalesce(my_role IN ('owner','manager'),false);
 SELECT jsonb_build_object('id',t.id,'name',t.name,'tag',t.tag,'about',t.about,'recruitment',t.recruitment,'require_public_laps',t.require_public_laps,'platforms',t.platforms,'simulators',t.simulators,
  'capacity',public.exo_team_policy(t.id),'status',(public.exo_team_policy(t.id)->>'status'),'myRole',my_role,'myRequest',(SELECT jsonb_build_object('id',r.id,'kind',r.kind) FROM public.exo_team_requests r WHERE r.team_id=t.id AND r.user_id=me),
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

CREATE OR REPLACE FUNCTION public.exo_team_action(
 p_action text,p_team uuid DEFAULT NULL,p_driver uuid DEFAULT NULL,p_request uuid DEFAULT NULL,
 p_name text DEFAULT NULL,p_tag text DEFAULT NULL,p_about text DEFAULT NULL,
 p_recruitment text DEFAULT NULL,p_role text DEFAULT NULL,
 p_require_public_laps boolean DEFAULT false,p_platforms jsonb DEFAULT '[]',p_simulators jsonb DEFAULT '[]',
 p_experience text DEFAULT NULL,p_format text DEFAULT NULL,p_message text DEFAULT '')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); mine public.exo_team_members%ROWTYPE; t public.exo_teams%ROWTYPE;
 r public.exo_team_requests%ROWTYPE; target uuid; target_role text; manages boolean:=false;
 team_name text:=btrim(coalesce(p_name,'')); team_tag text:=upper(btrim(coalesce(p_tag,''))); about_text text:=btrim(coalesce(p_about,''));
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 -- A small stage-one global mutation lock makes simultaneous joins, invitations,
 -- ownership transfers and role checks deterministic. Reads do not use this lock.
 PERFORM pg_advisory_xact_lock(673241,1);
 PERFORM 1 FROM auth.users WHERE id=me FOR UPDATE;
 IF NOT FOUND OR NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 IF p_action IN ('create','apply','invite','accept_request','transfer') AND NOT EXISTS(SELECT 1 FROM public.member_driver_profiles WHERE user_id=me)
 THEN RAISE EXCEPTION 'Save your member driver profile first.'; END IF;

 IF p_action IN ('create','update') THEN
  IF char_length(team_name) NOT BETWEEN 2 AND 80 OR team_tag !~ '^[A-Z0-9]{2,16}$' OR char_length(about_text)>500
   OR p_recruitment IS NULL OR p_recruitment NOT IN ('applications','invite_only','closed')
   OR p_require_public_laps IS NULL OR jsonb_typeof(p_platforms) IS DISTINCT FROM 'array' OR NOT (p_platforms <@ '["PS5","Xbox","PC"]'::jsonb) OR jsonb_array_length(p_platforms)>3
   OR jsonb_typeof(p_simulators) IS DISTINCT FROM 'array' OR NOT (p_simulators <@ '["Assetto Corsa Competizione","Gran Turismo 7","Le Mans Ultimate","iRacing"]'::jsonb) OR jsonb_array_length(p_simulators)>4
  THEN RAISE EXCEPTION 'Invalid team details.'; END IF;
  IF NOT (public.exo_no_promotion(team_name) AND public.exo_no_promotion(team_tag) AND public.exo_no_promotion(about_text))
  THEN RAISE EXCEPTION 'No links, advertising or external promotion are allowed on ExOPITWALL.'; END IF;
 END IF;
 IF p_action='create' THEN
  IF (SELECT count(*) FROM public.exo_team_members WHERE user_id=me)>=public.exo_team_member_limit(me) THEN RAISE EXCEPTION 'Team membership limit reached.'; END IF;
  INSERT INTO public.exo_teams(owner_id,name,tag,about,recruitment,require_public_laps,platforms,simulators) VALUES(me,team_name,team_tag,about_text,p_recruitment,p_require_public_laps,p_platforms,p_simulators) RETURNING * INTO t;
  INSERT INTO public.exo_team_members(user_id,team_id,role) VALUES(me,t.id,'owner');
  DELETE FROM public.exo_team_requests WHERE user_id=me;
  RETURN jsonb_build_object('ok',true,'teamId',t.id);
 END IF;
 IF p_action IN ('accept_request','decline_request','cancel_request') THEN
  SELECT * INTO r FROM public.exo_team_requests WHERE id=p_request;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request no longer available.'; END IF;
  -- Request ID alone is insufficient: must prove recipient or management role below.
  p_team:=r.team_id;
 END IF;
 SELECT * INTO mine FROM public.exo_team_members WHERE user_id=me AND team_id=p_team;
 SELECT * INTO t FROM public.exo_teams WHERE id=p_team FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Team no longer available.'; END IF;
 IF (public.exo_team_policy(t.id)->>'status')='suspended' AND p_action NOT IN ('leave','remove','transfer','disband') THEN RAISE EXCEPTION 'Team suspended pending eligible PRO ownership.'; END IF;
 IF (public.exo_team_policy(t.id)->>'status')='grace' AND p_action IN ('apply','invite','accept_request') THEN RAISE EXCEPTION 'Admissions are paused during the team grace period.'; END IF;
 IF mine.user_id IS NOT NULL AND (public.exo_team_member_state(me,t.id)->>'status')='suspended' AND p_action NOT IN ('leave','transfer','disband') THEN RAISE EXCEPTION 'This membership is suspended. Retain one team or renew PRO.'; END IF;
 manages:=coalesce(mine.team_id=t.id AND mine.role IN ('owner','manager'),false);
 IF p_action='update' THEN
  IF NOT manages THEN RAISE EXCEPTION 'Team management permission required.'; END IF;
  UPDATE public.exo_teams SET name=team_name,tag=team_tag,about=about_text,recruitment=p_recruitment,require_public_laps=p_require_public_laps,platforms=p_platforms,simulators=p_simulators,updated_at=now() WHERE id=t.id;
  IF p_recruitment<>'applications' THEN
   PERFORM public.exo_team_notice(rq.user_id,team_name,rq.kind,'Recruitment settings changed') FROM public.exo_team_requests rq WHERE rq.team_id=t.id AND (rq.kind='application' OR p_recruitment='closed');
   DELETE FROM public.exo_team_requests WHERE team_id=t.id AND (kind='application' OR p_recruitment='closed');
  END IF;
 ELSIF p_action='apply' THEN
  IF (SELECT count(*) FROM public.exo_team_members WHERE user_id=me)>=public.exo_team_member_limit(me) THEN RAISE EXCEPTION 'Team membership limit reached.'; END IF;
  IF t.recruitment<>'applications' THEN RAISE EXCEPTION 'This team is not accepting applications.'; END IF;
  IF t.require_public_laps AND NOT public.exo_team_has_public_laps(me) THEN RAISE EXCEPTION 'This team requires at least one publicly shared eligible lap.'; END IF;
  IF p_experience IS NULL OR p_experience NOT IN ('Beginner','Intermediate','Experienced') OR p_format IS NULL OR p_format NOT IN ('Sprint','Endurance','Both') OR char_length(coalesce(p_message,''))>500 THEN RAISE EXCEPTION 'Invalid application details.'; END IF;
  IF NOT public.exo_no_promotion(p_message) THEN RAISE EXCEPTION 'No links, advertising or external promotion are allowed on ExOPITWALL.'; END IF;
  IF (SELECT count(*) FROM public.exo_team_requests WHERE user_id=me)>=20 OR
     (SELECT count(*) FROM public.exo_team_requests WHERE team_id=t.id)>=100
  THEN RAISE EXCEPTION 'Pending request limit reached.'; END IF;
  INSERT INTO public.exo_team_requests(team_id,user_id,kind,experience,format,message) VALUES(t.id,me,'application',p_experience,p_format,btrim(coalesce(p_message,''))) ON CONFLICT(team_id,user_id) DO NOTHING;
 ELSIF p_action='invite' THEN
  IF NOT manages THEN RAISE EXCEPTION 'Team management permission required.'; END IF;
  IF t.recruitment='closed' THEN RAISE EXCEPTION 'Recruitment is closed.'; END IF;
  SELECT user_id INTO target FROM public.member_driver_profiles WHERE public_id=p_driver;
  IF target IS NULL OR target=me THEN RAISE EXCEPTION 'Driver not available.'; END IF;
  PERFORM 1 FROM auth.users u WHERE u.id=target AND coalesce(to_jsonb(u)->>'is_anonymous','false')='false' FOR UPDATE;
  IF NOT FOUND OR public.driver_is_restricted(target,'full') THEN RAISE EXCEPTION 'Driver not available.'; END IF;
  IF t.require_public_laps AND NOT public.exo_team_has_public_laps(target) THEN RAISE EXCEPTION 'This team requires at least one publicly shared eligible lap.'; END IF;
  IF (SELECT count(*) FROM public.exo_team_members WHERE user_id=target)>=public.exo_team_member_limit(target) THEN RAISE EXCEPTION 'Driver''s team membership limit reached.'; END IF;
  IF (SELECT count(*) FROM public.exo_team_requests WHERE user_id=target)>=20 OR
     (SELECT count(*) FROM public.exo_team_requests WHERE team_id=t.id)>=100
  THEN RAISE EXCEPTION 'Pending request limit reached.'; END IF;
  INSERT INTO public.exo_team_requests(team_id,user_id,kind) VALUES(t.id,target,'invitation') ON CONFLICT(team_id,user_id) DO NOTHING;
 ELSIF p_action IN ('accept_request','decline_request','cancel_request') THEN
  IF p_action='cancel_request' THEN
   IF NOT coalesce((r.kind='application' AND r.user_id=me) OR (r.kind='invitation' AND manages),false)
   THEN RAISE EXCEPTION 'Request permission required.'; END IF;
  ELSE
   IF NOT coalesce((r.kind='invitation' AND r.user_id=me) OR (r.kind='application' AND manages),false)
   THEN RAISE EXCEPTION 'Request permission required.'; END IF;
  END IF;
  IF p_action='accept_request' THEN
   target:=r.user_id;
   PERFORM 1 FROM auth.users u WHERE u.id=target AND coalesce(to_jsonb(u)->>'is_anonymous','false')='false' FOR UPDATE;
   IF NOT FOUND OR public.driver_is_restricted(target,'full') OR NOT EXISTS(SELECT 1 FROM public.member_driver_profiles WHERE user_id=target)
   THEN RAISE EXCEPTION 'Driver not available.'; END IF;
   IF t.recruitment='closed' OR (r.kind='application' AND t.recruitment<>'applications') THEN RAISE EXCEPTION 'This team is not accepting applications.'; END IF;
   IF t.require_public_laps AND NOT public.exo_team_has_public_laps(target) THEN RAISE EXCEPTION 'This team requires at least one publicly shared eligible lap.'; END IF;
   IF (SELECT count(*) FROM public.exo_team_members WHERE user_id=target)>=public.exo_team_member_limit(target) THEN RAISE EXCEPTION 'Driver''s team membership limit reached.'; END IF;
   IF (SELECT count(*) FROM public.exo_team_members WHERE team_id=t.id)>=100 THEN RAISE EXCEPTION 'Team driver limit reached.'; END IF;
   INSERT INTO public.exo_team_members(user_id,team_id,role) VALUES(target,t.id,'driver');
   PERFORM public.exo_team_notice(target,t.name,r.kind,'Accepted');
   DELETE FROM public.exo_team_requests WHERE user_id=target;
  ELSE
   PERFORM public.exo_team_notice(r.user_id,t.name,r.kind,CASE WHEN p_action='decline_request' THEN 'Declined' ELSE 'Withdrawn or cancelled' END);
   DELETE FROM public.exo_team_requests WHERE id=r.id;
  END IF;
 ELSIF p_action IN ('remove','set_role','transfer') THEN
  IF NOT manages THEN RAISE EXCEPTION 'Team management permission required.'; END IF;
  SELECT m.user_id,m.role INTO target,target_role FROM public.exo_team_members m JOIN public.member_driver_profiles p ON p.user_id=m.user_id
  WHERE m.team_id=t.id AND p.public_id=p_driver;
  IF target IS NULL OR target=me OR target_role='owner' THEN RAISE EXCEPTION 'Driver not available.'; END IF;
  IF p_action='remove' THEN
   IF mine.role='manager' AND target_role<>'driver' THEN RAISE EXCEPTION 'Only the owner can remove managers.'; END IF;
   DELETE FROM public.exo_team_members WHERE user_id=target AND team_id=t.id;
  ELSE
   IF mine.role<>'owner' OR t.owner_id<>me THEN RAISE EXCEPTION 'Only the team owner can change roles.'; END IF;
   PERFORM 1 FROM auth.users u WHERE u.id=target AND coalesce(to_jsonb(u)->>'is_anonymous','false')='false' FOR UPDATE;
   IF NOT FOUND OR public.driver_is_restricted(target,'full') THEN RAISE EXCEPTION 'Driver not available.'; END IF;
   IF p_action='set_role' THEN
    IF p_role IS NULL OR p_role NOT IN ('manager','driver') THEN RAISE EXCEPTION 'Invalid driver role.'; END IF;
    UPDATE public.exo_team_members SET role=p_role WHERE user_id=target AND team_id=t.id;
   ELSE
    IF (SELECT count(*) FROM public.exo_team_members WHERE team_id=t.id)>5 AND NOT public.exo_driver_pro_badge_for(target) THEN RAISE EXCEPTION 'The new owner needs PRO for this team size.'; END IF;
    UPDATE public.exo_team_members SET role='manager' WHERE user_id=me AND team_id=t.id;
    UPDATE public.exo_team_members SET role='owner' WHERE user_id=target AND team_id=t.id;
    UPDATE public.exo_teams SET owner_id=target,updated_at=now() WHERE id=t.id;
   END IF;
  END IF;
 ELSIF p_action='leave' THEN
  IF mine.team_id IS DISTINCT FROM t.id OR mine.role='owner' THEN RAISE EXCEPTION 'Owners must transfer ownership or disband the team.'; END IF;
  DELETE FROM public.exo_team_members WHERE user_id=me AND team_id=t.id;
 ELSIF p_action='disband' THEN
  IF t.owner_id<>me OR mine.team_id IS DISTINCT FROM t.id OR mine.role IS DISTINCT FROM 'owner'
  THEN RAISE EXCEPTION 'Only the team owner can disband the team.'; END IF;
  DELETE FROM public.exo_teams WHERE id=t.id;
 ELSE
  RAISE EXCEPTION 'Invalid team action.';
 END IF;
 RETURN jsonb_build_object('ok',true,'teamId',t.id);
EXCEPTION WHEN unique_violation THEN
 RAISE EXCEPTION 'That team name, abbreviation or membership is already in use.';
END; $$;

CREATE OR REPLACE FUNCTION public.exo_team_accept_invite_link(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); link public.exo_team_invite_links%ROWTYPE; t public.exo_teams%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(673241,1);
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 PERFORM 1 FROM auth.users WHERE id=me FOR UPDATE;
 IF NOT FOUND OR NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invite link no longer available.'; END IF;
 SELECT * INTO link FROM public.exo_team_invite_links WHERE token_hash=sha256(convert_to(p_token,'UTF8')) FOR UPDATE;
 IF NOT FOUND OR NOT public.exo_team_link_valid(link.id) THEN RAISE EXCEPTION 'Invite link no longer available.'; END IF;
 SELECT * INTO t FROM public.exo_teams WHERE id=link.team_id FOR UPDATE;
 IF NOT FOUND OR t.recruitment='closed' OR (public.exo_team_policy(t.id)->>'status')<>'active' THEN RAISE EXCEPTION 'Recruitment is closed.'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.member_driver_profiles WHERE user_id=me) THEN RAISE EXCEPTION 'Save your member driver profile first.'; END IF;
 IF (SELECT count(*) FROM public.exo_team_members WHERE user_id=me)>=public.exo_team_member_limit(me) THEN RAISE EXCEPTION 'Team membership limit reached.'; END IF;
 IF t.require_public_laps AND NOT public.exo_team_has_public_laps(me) THEN RAISE EXCEPTION 'This team requires at least one publicly shared eligible lap.'; END IF;
 IF (SELECT count(*) FROM public.exo_team_members WHERE team_id=t.id)>=100 THEN RAISE EXCEPTION 'Team driver limit reached.'; END IF;
 INSERT INTO public.exo_team_members(user_id,team_id,role) VALUES(me,t.id,'driver');
 UPDATE public.exo_team_invite_links SET used_at=now(),used_by=me WHERE id=link.id;
 PERFORM public.exo_team_notice(me,t.name,'invitation','Accepted');
 DELETE FROM public.exo_team_requests WHERE user_id=me;
 RETURN jsonb_build_object('ok',true,'teamId',t.id);
END $$;

CREATE OR REPLACE FUNCTION public.exo_team_link_valid(p_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.exo_team_invite_links l
 JOIN public.exo_teams t ON t.id=l.team_id
 JOIN public.exo_team_members m ON m.team_id=l.team_id AND m.user_id=l.issuer_id AND m.role IN ('owner','manager')
 WHERE l.id=p_id AND l.used_at IS NULL AND l.revoked_at IS NULL AND l.expires_at>now() AND t.recruitment<>'closed'
 AND NOT public.driver_is_restricted(l.issuer_id,'full') AND (public.exo_team_policy(t.id)->>'status')='active')
$$;

CREATE OR REPLACE FUNCTION public.exo_team_create_invite_link(p_team uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); token text; link public.exo_team_invite_links%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(673241,1);
 IF NOT public.exo_member_profiles_allowed() OR NOT EXISTS(SELECT 1 FROM public.exo_team_members WHERE user_id=me AND team_id=p_team AND role IN ('owner','manager')) THEN RAISE EXCEPTION 'Team management permission required.'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.exo_teams WHERE id=p_team AND recruitment<>'closed') OR (public.exo_team_policy(p_team)->>'status')<>'active' THEN RAISE EXCEPTION 'Recruitment is closed.'; END IF;
 IF (SELECT count(*) FROM public.exo_team_invite_links WHERE team_id=p_team AND public.exo_team_link_valid(id))>=10
 OR (SELECT count(*) FROM public.exo_team_invite_links WHERE team_id=p_team AND created_at>now()-interval '24 hours')>=30 THEN RAISE EXCEPTION 'Invite link limit reached.'; END IF;
 DELETE FROM public.exo_team_invite_links WHERE team_id=p_team AND expires_at<now()-interval '30 days';
 token:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
 INSERT INTO public.exo_team_invite_links(team_id,issuer_id,token_hash) VALUES(p_team,me,sha256(convert_to(token,'UTF8'))) RETURNING * INTO link;
 RETURN jsonb_build_object('token',token,'id',link.id,'expiresAt',link.expires_at);
END $$;

CREATE OR REPLACE FUNCTION public.exo_team_save_logo(p_team uuid,p_image text,p_acknowledged boolean DEFAULT false)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); bytes bytea; fingerprint_value text;
BEGIN
 PERFORM pg_advisory_xact_lock(673241,1);
 IF NOT public.exo_member_profiles_allowed() OR NOT EXISTS(SELECT 1 FROM public.exo_team_members WHERE user_id=me AND team_id=p_team AND role IN ('owner','manager')) THEN RAISE EXCEPTION 'Team management permission required.'; END IF;
 IF (public.exo_team_policy(p_team)->>'status')='suspended' OR (public.exo_team_member_state(me,p_team)->>'status')='suspended' THEN RAISE EXCEPTION 'Team suspended.'; END IF;
 IF p_image IS NULL THEN DELETE FROM public.exo_team_logos WHERE team_id=p_team; RETURN true; END IF;
 IF public.driver_is_restricted(me,'avatar') THEN RAISE EXCEPTION 'Picture uploads are restricted.'; END IF;
 IF p_acknowledged IS DISTINCT FROM true OR NOT EXISTS(SELECT 1 FROM public.exo_team_logo_rule_acceptance WHERE user_id=me AND version=public.exo_team_logo_rules_version()) THEN RAISE EXCEPTION 'Accept the team logo rules first.'; END IF;
 IF char_length(p_image)>87384 OR p_image !~ '^[A-Za-z0-9+/]+={0,2}$' THEN RAISE EXCEPTION 'Invalid team logo.'; END IF;
 bytes:=decode(p_image,'base64');
 IF octet_length(bytes)>65536 OR octet_length(bytes)<4 OR substring(bytes FROM 1 FOR 3)<>decode('ffd8ff','hex') OR substring(bytes FROM octet_length(bytes)-1 FOR 2)<>decode('ffd9','hex') THEN RAISE EXCEPTION 'Invalid team logo.'; END IF;
 fingerprint_value:=md5(bytes);
 IF EXISTS(SELECT 1 FROM public.exo_team_logo_reports r WHERE r.team_id=p_team AND r.fingerprint=fingerprint_value AND r.status='upheld') THEN RAISE EXCEPTION 'This logo was previously removed by staff.'; END IF;
 IF EXISTS(SELECT 1 FROM public.exo_team_logos WHERE team_id=p_team AND updated_at>now()-interval '10 seconds') THEN RAISE EXCEPTION 'Wait a few seconds before changing the logo.'; END IF;
 INSERT INTO public.exo_team_logos(team_id,uploaded_by,image,fingerprint) VALUES(p_team,me,encode(bytes,'base64'),fingerprint_value)
 ON CONFLICT(team_id) DO UPDATE SET uploaded_by=excluded.uploaded_by,image=excluded.image,fingerprint=excluded.fingerprint,revision=gen_random_uuid(),updated_at=now();
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.exo_team_list_invite_links(p_team uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT public.exo_member_profiles_allowed() OR NOT EXISTS(SELECT 1 FROM public.exo_team_members WHERE user_id=auth.uid() AND team_id=p_team AND role IN ('owner','manager')) THEN RAISE EXCEPTION 'Team management permission required.'; END IF;
 IF (public.exo_team_policy(p_team)->>'status')='suspended' OR (public.exo_team_member_state(auth.uid(),p_team)->>'status')='suspended' THEN RAISE EXCEPTION 'Team suspended.'; END IF;
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',l.id,'createdAt',l.created_at,'expiresAt',l.expires_at,
 'status',CASE WHEN l.used_at IS NOT NULL THEN 'Used' WHEN l.revoked_at IS NOT NULL THEN 'Cancelled' WHEN l.expires_at<=now() THEN 'Expired' WHEN public.exo_team_link_valid(l.id) THEN 'Active' ELSE 'Unavailable' END) ORDER BY l.created_at DESC,l.id)
 FROM (SELECT id,created_at,expires_at,used_at,revoked_at FROM public.exo_team_invite_links WHERE team_id=p_team ORDER BY (used_at IS NULL AND revoked_at IS NULL AND expires_at>now()) DESC,created_at DESC,id LIMIT 40) l),'[]'::jsonb);
END $$;

DO $$ DECLARE first_team uuid; second_team uuid; result jsonb; BEGIN
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
 first_team:=(public.exo_team_action('create',p_name=>'Basic One',p_tag=>'BONE',p_recruitment=>'applications')->>'teamId')::uuid;
 BEGIN
  PERFORM public.exo_team_action('create',p_name=>'Basic Two',p_tag=>'BTWO',p_recruitment=>'applications');
  RAISE EXCEPTION 'BASIC created two teams';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Team membership limit reached.' AND SQLERRM<>'Team ownership limit reached.' THEN RAISE; END IF; END;
 INSERT INTO public.exo_driver_pro_entitlements(user_id,granted_at,expires_at,source) VALUES('00000000-0000-4000-8000-000000000001',now()-interval '30 days',now()+interval '30 days','subscription');
 second_team:=(public.exo_team_action('create',p_name=>'Pro Two',p_tag=>'PTWO',p_recruitment=>'applications')->>'teamId')::uuid;
 result:=public.exo_team_state();
 IF (SELECT count(*) FROM jsonb_array_elements(result->'memberships') m WHERE m->>'role'='owner' AND ((m->>'name'='Basic One' AND m->>'tag'='BONE') OR (m->>'name'='Pro Two' AND m->>'tag'='PTWO')))<>2 THEN RAISE EXCEPTION 'Owned team labels missing'; END IF;
 IF public.exo_team_detail(first_team)->>'name'<>'Basic One' OR public.exo_team_detail(second_team)->>'name'<>'Pro Two' THEN RAISE EXCEPTION 'Switching owned team details failed'; END IF;
 PERFORM set_config('exo.multi.first',first_team::text,true);
 INSERT INTO public.exo_driver_pro_entitlements(user_id,granted_at,expires_at,source) VALUES('00000000-0000-4000-8000-000000000002',now()-interval '30 days',now()+interval '30 days','subscription');
 INSERT INTO public.exo_team_members(user_id,team_id,role) VALUES('00000000-0000-4000-8000-000000000002',first_team,'driver');
 result:=public.exo_team_state();
 IF jsonb_array_length(result->'memberships')<>2 OR result->>'memberLimit'<>'2' THEN RAISE EXCEPTION 'PRO two-team state missing'; END IF;
 BEGIN
  PERFORM public.exo_team_action('create',p_name=>'Pro Three',p_tag=>'PTHREE',p_recruitment=>'applications');
  RAISE EXCEPTION 'PRO created three teams';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Team membership limit reached.' AND SQLERRM<>'Team ownership limit reached.' THEN RAISE; END IF; END;
 UPDATE public.exo_driver_pro_entitlements SET expires_at=now()-interval '1 hour' WHERE user_id='00000000-0000-4000-8000-000000000001';
 IF (public.exo_team_policy(first_team)->>'status')<>'grace' OR (public.exo_team_policy(second_team)->>'status')<>'grace' THEN RAISE EXCEPTION 'Downgrade grace missing'; END IF;
 BEGIN
  PERFORM public.exo_team_action('invite',p_team=>first_team,p_driver=>'10000000-0000-4000-8000-000000000002');
  RAISE EXCEPTION 'Grace admitted a new driver';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Admissions are paused during the team grace period.' THEN RAISE; END IF; END;
 UPDATE public.exo_driver_pro_entitlements SET expires_at=now()-interval '8 days' WHERE user_id='00000000-0000-4000-8000-000000000001';
 IF (public.exo_team_policy(first_team)->>'status')<>'suspended' OR (public.exo_team_policy(second_team)->>'status')<>'suspended' THEN RAISE EXCEPTION 'Team suspension missing'; END IF;
 IF public.exo_team_detail(first_team)->'requests'<>'[]'::jsonb THEN RAISE EXCEPTION 'Suspended team workspace leaked'; END IF;
 BEGIN
  PERFORM public.exo_team_action('update',p_team=>first_team,p_name=>'Changed',p_tag=>'CHANGED',p_recruitment=>'applications');
  RAISE EXCEPTION 'Suspended team updated';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Team suspended pending eligible PRO ownership.' THEN RAISE; END IF; END;
 PERFORM public.exo_team_action('transfer',p_team=>first_team,p_driver=>'10000000-0000-4000-8000-000000000002');
 IF (public.exo_team_policy(first_team)->>'status')<>'active' OR (public.exo_team_policy(second_team)->>'status')<>'suspended' THEN RAISE EXCEPTION 'Transfer recovery or remaining suspension failed'; END IF;
 UPDATE public.exo_driver_pro_entitlements SET granted_at=now()-interval '1 minute',expires_at=now()+interval '30 days',revoked_at=NULL WHERE user_id='00000000-0000-4000-8000-000000000001';
 IF (public.exo_team_policy(second_team)->>'status')<>'active' THEN RAISE EXCEPTION 'Renewal did not restore access'; END IF;
 INSERT INTO public.exo_team_members(user_id,team_id,role) SELECT ('00000000-0000-4000-8000-00000000000'||n)::uuid,first_team,'driver' FROM generate_series(3,6) n;
 UPDATE public.exo_driver_pro_entitlements SET expires_at=now()-interval '1 hour' WHERE user_id='00000000-0000-4000-8000-000000000002';
 IF (public.exo_team_policy(first_team)->>'status')<>'grace' OR (public.exo_team_policy(second_team)->>'status')<>'active' THEN RAISE EXCEPTION 'Over-capacity downgrade did not isolate affected team'; END IF;
 UPDATE public.exo_driver_pro_entitlements SET expires_at=now()-interval '8 days' WHERE user_id='00000000-0000-4000-8000-000000000002';
 IF (public.exo_team_policy(first_team)->>'status')<>'suspended' THEN RAISE EXCEPTION 'Over-capacity team did not suspend'; END IF;
 UPDATE public.exo_driver_pro_entitlements SET granted_at=now()-interval '1 minute',expires_at=now()+interval '30 days' WHERE user_id='00000000-0000-4000-8000-000000000002';
 IF (public.exo_team_policy(first_team)->>'status')<>'active' THEN RAISE EXCEPTION 'Over-capacity team renewal failed'; END IF;
 INSERT INTO public.exo_driver_pro_entitlements(user_id,granted_at,expires_at,source) VALUES('00000000-0000-4000-8000-000000000003',now()-interval '30 days',now()+interval '30 days','subscription');
 INSERT INTO public.exo_team_members(user_id,team_id,role) VALUES('00000000-0000-4000-8000-000000000003',second_team,'driver');
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
 UPDATE public.exo_driver_pro_entitlements SET expires_at=now()-interval '1 hour' WHERE user_id='00000000-0000-4000-8000-000000000003';
 IF (public.exo_team_member_state(auth.uid(),second_team)->>'status')<>'grace' THEN RAISE EXCEPTION 'Regular membership grace missing'; END IF;
 PERFORM public.exo_team_choose_basic_membership(first_team);
 UPDATE public.exo_driver_pro_entitlements SET expires_at=now()-interval '8 days' WHERE user_id='00000000-0000-4000-8000-000000000003';
 IF (public.exo_team_member_state(auth.uid(),second_team)->>'status')<>'suspended' OR (public.exo_team_policy(second_team)->>'status')<>'active' THEN RAISE EXCEPTION 'Excess regular membership was not independently suspended'; END IF;
 PERFORM public.exo_team_action('leave',p_team=>second_team);
 IF (SELECT count(*) FROM public.exo_team_members WHERE user_id=auth.uid())<>1 THEN RAISE EXCEPTION 'Suspended member could not leave'; END IF;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
DO $$ BEGIN
 IF has_table_privilege(current_user,'public.exo_team_members','INSERT') OR has_table_privilege(current_user,'public.exo_team_downgrades','SELECT')
 THEN RAISE EXCEPTION 'Direct team or downgrade table access leaked'; END IF;
 BEGIN
  PERFORM public.exo_team_choose_basic_membership(current_setting('exo.multi.first')::uuid);
  RAISE EXCEPTION 'Unauthorised member changed retention';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'No excess membership to choose.' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.exo_team_action('update',p_team=>current_setting('exo.multi.first')::uuid,p_name=>'Hijack',p_tag=>'HIJACK',p_recruitment=>'applications');
  RAISE EXCEPTION 'Unauthorised team update';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Team management permission required.' THEN RAISE; END IF; END;
END $$;
RESET ROLE;
ROLLBACK;
SELECT 'Team multi-membership rollback passed' AS result;
