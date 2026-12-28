-- ExOPITWALL V5 Team Hub Stage 1. REVIEW FIRST. Apply once, after member experience update.
-- Transactional; no existing user content is deleted. No direct team table access.
BEGIN;

-- Shared content policy. Explicit links and common advertising calls to action.
-- Semantic/visual advertising and sophisticated evasion need human moderation.
CREATE OR REPLACE FUNCTION public.exo_no_promotion(p_text text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE s text;
BEGIN
 s:=lower(normalize(coalesce(p_text,''),NFKC));
 s:=translate(s,chr(173)||chr(8203)||chr(8204)||chr(8205)||chr(8206)||chr(8207)||
  chr(8234)||chr(8235)||chr(8236)||chr(8237)||chr(8238)||chr(8288)||chr(8289)||chr(8290)||chr(8291)||
  chr(8292)||chr(8293)||chr(8294)||chr(8295)||chr(8296)||chr(8297)||chr(8298)||chr(8299)||chr(8300)||chr(8301)||chr(8302)||chr(8303)||chr(65279),'');
 s:=regexp_replace(s,'[[:space:]]*(\[[[:space:]]*dot[[:space:]]*\]|\([[:space:]]*dot[[:space:]]*\)|\[\.\]|\(\.\))[[:space:]]*','.','g');
 RETURN NOT (
  s ~ '(https?|hxxps?|ftp)[[:space:]]*:[[:space:]]*/+|www[[:space:]]*\.'
  OR s ~ 'discord[[:space:]]*(\.|[[:space:]]+dot[[:space:]]+)[[:space:]]*(gg|com|app)|discord[[:space:]]+(invite|server[[:space:]]+link)|(discord|joinchat)[[:space:]]*/'
  OR s ~ '(^|[^a-z0-9])([a-z0-9-]+[[:space:]]*\.[[:space:]]*)+(com|net|org|gg|io|co|uk|tv|me|dev|app|xyz|link|info|racing|club|shop|store|online|social|live|eu|us|de|fr|au|ca|ly|bio|site|page)($|[^a-z0-9])'
  OR s ~ '(^|[^a-z0-9])(twitch|youtube|tiktok|instagram|facebook|discord)[[:space:]]*:[[:space:]]*[@a-z0-9]|(^|[^a-z0-9])(check out|visit)[[:space:]]+(my|our)[[:space:]]+(channel|website|shop|store|server)'
  OR s ~ '[a-z0-9._%+-]+[[:space:]]*@[[:space:]]*[a-z0-9.-]+[[:space:]]*\.[[:space:]]*[a-z]{2,}'
  OR s ~ '(^|[^a-z0-9])(follow|subscribe)[[:space:]]+(me|us|our|my|to[[:space:]]+(my|our))|(^|[^a-z0-9])join[[:space:]]+(my|our|the)[[:space:]]+(discord|server|community|league)|(^|[^a-z0-9])(promo|discount|referral|affiliate)[[:space:]]+code|(^|[^a-z0-9])(buy now|shop now|paid promotion|sponsored by|advertise here)($|[^a-z0-9])'
 );
END; $$;
REVOKE ALL ON FUNCTION public.exo_no_promotion(text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.exo_json_no_promotion(p_value jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE k text; v jsonb;
BEGIN
 CASE jsonb_typeof(p_value)
 WHEN 'string' THEN RETURN public.exo_no_promotion(p_value #>> '{}');
 WHEN 'object' THEN
  FOR k,v IN SELECT key,value FROM jsonb_each(p_value) LOOP
   IF NOT public.exo_no_promotion(k) OR NOT public.exo_json_no_promotion(v) THEN RETURN false; END IF;
  END LOOP;
 WHEN 'array' THEN
  FOR v IN SELECT value FROM jsonb_array_elements(p_value) LOOP
   IF NOT public.exo_json_no_promotion(v) THEN RETURN false; END IF;
  END LOOP;
 ELSE NULL;
 END CASE;
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.exo_json_no_promotion(jsonb) FROM PUBLIC,anon,authenticated;

-- Existing public identities must be reviewed, never silently modified.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.driver_profiles p WHERE NOT public.exo_no_promotion(p.driver_name) OR NOT public.exo_json_no_promotion(to_jsonb(p.gamertags)))
 OR EXISTS(SELECT 1 FROM public.member_driver_profiles p WHERE NOT public.exo_no_promotion(p.display_name))
 OR EXISTS(SELECT 1 FROM public.leaderboard_eligible_laps l WHERE NOT public.exo_no_promotion(l.driver_name)
   OR NOT public.exo_no_promotion(l.car) OR NOT public.exo_no_promotion(l.track) OR NOT public.exo_no_promotion(l.car_class)
   OR NOT public.exo_no_promotion(l.game) OR NOT public.exo_no_promotion(l.platform))
 THEN RAISE EXCEPTION 'Existing driver identities or published lap fields contain possible promotion. Review and correct them before applying this migration.'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.exo_profile_no_promotion_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_TABLE_NAME='driver_profiles' THEN
  IF NOT public.exo_no_promotion(NEW.driver_name) OR NOT public.exo_json_no_promotion(to_jsonb(NEW.gamertags))
  THEN RAISE EXCEPTION 'No links, advertising or external promotion are allowed on ExOPITWALL.'; END IF;
 ELSE
  IF NOT public.exo_no_promotion(NEW.display_name)
  THEN RAISE EXCEPTION 'No links, advertising or external promotion are allowed on ExOPITWALL.'; END IF;
 END IF;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.exo_profile_no_promotion_guard() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS exo_profile_no_promotion_guard ON public.driver_profiles;
CREATE TRIGGER exo_profile_no_promotion_guard BEFORE INSERT OR UPDATE OF driver_name,gamertags ON public.driver_profiles FOR EACH ROW EXECUTE FUNCTION public.exo_profile_no_promotion_guard();
DROP TRIGGER IF EXISTS exo_profile_no_promotion_guard ON public.member_driver_profiles;
CREATE TRIGGER exo_profile_no_promotion_guard BEFORE INSERT OR UPDATE OF display_name ON public.member_driver_profiles FOR EACH ROW EXECUTE FUNCTION public.exo_profile_no_promotion_guard();

-- Protect text, including arbitrary hardware settings, in new or changed records.
-- Existing private records can still be edited (remove prohibited text), exported or deleted.
CREATE OR REPLACE FUNCTION public.exo_driver_data_no_promotion_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE old_records jsonb:='[]'::jsonb; v jsonb;
BEGIN
 IF TG_OP='UPDATE' THEN old_records:=coalesce(to_jsonb(OLD.records),'[]'::jsonb); END IF;
 IF jsonb_typeof(to_jsonb(NEW.records)) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid record list.'; END IF;
 FOR v IN SELECT value FROM jsonb_array_elements(to_jsonb(NEW.records))
  EXCEPT SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(old_records)='array' THEN old_records ELSE '[]'::jsonb END)
 LOOP
  IF NOT public.exo_json_no_promotion(v) THEN RAISE EXCEPTION 'No links, advertising or external promotion are allowed on ExOPITWALL.'; END IF;
 END LOOP;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.exo_driver_data_no_promotion_guard() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS exo_driver_data_no_promotion_guard ON public.driver_data;
CREATE TRIGGER exo_driver_data_no_promotion_guard BEFORE INSERT OR UPDATE OF records ON public.driver_data FOR EACH ROW EXECUTE FUNCTION public.exo_driver_data_no_promotion_guard();

CREATE TABLE IF NOT EXISTS public.exo_teams(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 name text NOT NULL CHECK(char_length(btrim(name)) BETWEEN 2 AND 80 AND public.exo_no_promotion(name)),
 tag text NOT NULL CHECK(tag ~ '^[A-Z0-9]{2,16}$' AND public.exo_no_promotion(tag)),
 about text NOT NULL DEFAULT '' CHECK(char_length(about)<=500 AND public.exo_no_promotion(about)),
 recruitment text NOT NULL CHECK(recruitment IN ('applications','invite_only','closed')),
 require_public_laps boolean NOT NULL DEFAULT false,
 platforms jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(platforms)='array' AND platforms <@ '["PS5","Xbox","PC"]'::jsonb),
 simulators jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(simulators)='array' AND simulators <@ '["Assetto Corsa Competizione","Gran Turismo 7","Le Mans Ultimate","iRacing"]'::jsonb),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS exo_teams_name_unique ON public.exo_teams(lower(btrim(name)));
CREATE UNIQUE INDEX IF NOT EXISTS exo_teams_tag_unique ON public.exo_teams(tag);
CREATE TABLE IF NOT EXISTS public.exo_team_members(
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 team_id uuid NOT NULL REFERENCES public.exo_teams(id) ON DELETE CASCADE,
 role text NOT NULL CHECK(role IN ('owner','manager','driver')),
 joined_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS exo_team_single_owner ON public.exo_team_members(team_id) WHERE role='owner';
CREATE INDEX IF NOT EXISTS exo_team_members_team ON public.exo_team_members(team_id);
CREATE TABLE IF NOT EXISTS public.exo_team_requests(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 team_id uuid NOT NULL REFERENCES public.exo_teams(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('application','invitation')),
 experience text CHECK(experience IN ('Beginner','Intermediate','Experienced')),
 format text CHECK(format IN ('Sprint','Endurance','Both')),
 message text NOT NULL DEFAULT '' CHECK(char_length(message)<=500 AND public.exo_no_promotion(message)),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(team_id,user_id)
);
CREATE INDEX IF NOT EXISTS exo_team_requests_user ON public.exo_team_requests(user_id);
ALTER TABLE public.exo_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exo_team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exo_team_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.exo_teams,public.exo_team_members,public.exo_team_requests FROM PUBLIC,anon,authenticated;
-- No direct policies: RPCs are the only authenticated path. No client auth IDs in projections.

CREATE TABLE public.exo_team_notices(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 team_name text NOT NULL, kind text NOT NULL, outcome text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX exo_team_notices_user ON public.exo_team_notices(user_id,created_at DESC);
ALTER TABLE public.exo_team_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.exo_team_notices FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.exo_team_notice(p_user uuid,p_name text,p_kind text,p_outcome text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 INSERT INTO public.exo_team_notices(user_id,team_name,kind,outcome) VALUES(p_user,p_name,p_kind,p_outcome);
 DELETE FROM public.exo_team_notices WHERE id IN(SELECT id FROM public.exo_team_notices WHERE user_id=p_user ORDER BY created_at DESC,id OFFSET 30);
END $$;
REVOKE ALL ON FUNCTION public.exo_team_notice(uuid,text,text,text) FROM PUBLIC,anon,authenticated;

-- Read only the existing public leaderboard projection, never private PB records.
CREATE FUNCTION public.exo_team_has_public_laps(p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT NOT public.driver_is_restricted(p_user,'full') AND EXISTS(SELECT 1 FROM public.leaderboard_visibility WHERE user_id=p_user AND enabled)
 AND EXISTS(SELECT 1 FROM public.leaderboard_eligible_laps WHERE user_id=p_user)
$$;
REVOKE ALL ON FUNCTION public.exo_team_has_public_laps(uuid) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.exo_public_driver_laps(p_public_id uuid,p_page integer DEFAULT 1)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE target uuid; total integer; page integer; shared boolean;
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 SELECT user_id INTO target FROM public.member_driver_profiles WHERE public_id=p_public_id AND NOT public.driver_is_restricted(user_id,'full');
 IF target IS NULL THEN RETURN NULL; END IF;
 shared:=EXISTS(SELECT 1 FROM public.leaderboard_visibility WHERE user_id=target AND enabled);
 SELECT count(*) INTO total FROM public.leaderboard_eligible_laps WHERE user_id=target AND shared;
 page:=least(greatest(1,coalesce(p_page,1)),greatest(1,ceil(total/20.0)::integer));
 RETURN jsonb_build_object('sharingEnabled',shared,'total',total,'page',page,'pageSize',20,'laps',
 coalesce((SELECT jsonb_agg(to_jsonb(l) ORDER BY l.game,l.car_class,l.track,l.conditions,l.lap_ms,l.car) FROM
 (SELECT game,car_class,track,conditions,car,lap_ms,verified,platform FROM public.leaderboard_eligible_laps
 WHERE user_id=target AND shared ORDER BY game,car_class,track,conditions,lap_ms,car LIMIT 20 OFFSET ((page-1)*20)) l),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.exo_public_driver_laps(uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_public_driver_laps(uuid,integer) TO authenticated;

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
  'requests',coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.id,'kind',r.kind,'teamId',t.id,'name',t.name,'tag',t.tag) ORDER BY r.created_at DESC)
   FROM public.exo_team_requests r JOIN public.exo_teams t ON t.id=r.team_id WHERE r.user_id=me),'[]'::jsonb)) INTO result;
 RETURN result;
END; $$;
REVOKE ALL ON FUNCTION public.exo_team_state() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_team_state() TO authenticated;

CREATE OR REPLACE FUNCTION public.exo_team_list(p_search text DEFAULT '',p_page integer DEFAULT 1,p_platform text DEFAULT '',p_simulator text DEFAULT '')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; term text:=lower(left(btrim(coalesce(p_search,'')),100));
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 WITH visible AS MATERIALIZED (
  SELECT t.id,t.name,t.tag,t.recruitment,t.require_public_laps,t.platforms,t.simulators,(SELECT count(*) FROM public.exo_team_members m WHERE m.team_id=t.id AND NOT public.driver_is_restricted(m.user_id,'full')) AS members
  FROM public.exo_teams t WHERE (strpos(lower(t.name||' '||t.tag),term)>0 OR term='') AND (coalesce(p_platform,'')='' OR t.platforms ? p_platform) AND (coalesce(p_simulator,'')='' OR t.simulators ? p_simulator)
 ), pages AS (
  SELECT count(*) AS total,least(greatest(1,coalesce(p_page,1)),greatest(1,ceil(count(*)::numeric/24)::integer)) AS page FROM visible
 ), page_rows AS (
  SELECT * FROM visible ORDER BY lower(name),id LIMIT 24 OFFSET (((SELECT page FROM pages)-1)*24)
 )
 SELECT jsonb_build_object('total',pages.total,'page',pages.page,'pageSize',24,
  'teams',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY lower(p.name),p.id) FROM page_rows p),'[]'::jsonb))
 INTO result FROM pages;
 RETURN result;
END; $$;
REVOKE ALL ON FUNCTION public.exo_team_list(text,integer,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_team_list(text,integer,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.exo_team_detail(p_team uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); my_role text; result jsonb; manages boolean;
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 SELECT role INTO my_role FROM public.exo_team_members WHERE user_id=me AND team_id=p_team;
 manages:=coalesce(my_role IN ('owner','manager'),false);
 SELECT jsonb_build_object('id',t.id,'name',t.name,'tag',t.tag,'about',t.about,'recruitment',t.recruitment,'require_public_laps',t.require_public_laps,'platforms',t.platforms,'simulators',t.simulators,
  'myRole',my_role,'myRequest',(SELECT jsonb_build_object('id',r.id,'kind',r.kind) FROM public.exo_team_requests r WHERE r.team_id=t.id AND r.user_id=me),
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

-- All membership transitions serialized in one transaction. No client-supplied
-- actor or auth user IDs; p_driver is a public member-profile ID only.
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
 SELECT * INTO mine FROM public.exo_team_members WHERE user_id=me;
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
  IF mine.user_id IS NOT NULL THEN RAISE EXCEPTION 'Leave your current team before joining another.'; END IF;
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
 SELECT * INTO t FROM public.exo_teams WHERE id=p_team FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Team no longer available.'; END IF;
 manages:=coalesce(mine.team_id=t.id AND mine.role IN ('owner','manager'),false);
 IF p_action='update' THEN
  IF NOT manages THEN RAISE EXCEPTION 'Team management permission required.'; END IF;
  UPDATE public.exo_teams SET name=team_name,tag=team_tag,about=about_text,recruitment=p_recruitment,require_public_laps=p_require_public_laps,platforms=p_platforms,simulators=p_simulators,updated_at=now() WHERE id=t.id;
  IF p_recruitment<>'applications' THEN
   PERFORM public.exo_team_notice(rq.user_id,team_name,rq.kind,'Recruitment settings changed') FROM public.exo_team_requests rq WHERE rq.team_id=t.id AND (rq.kind='application' OR p_recruitment='closed');
   DELETE FROM public.exo_team_requests WHERE team_id=t.id AND (kind='application' OR p_recruitment='closed');
  END IF;
 ELSIF p_action='apply' THEN
  IF mine.user_id IS NOT NULL THEN RAISE EXCEPTION 'Leave your current team before joining another.'; END IF;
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
  IF EXISTS(SELECT 1 FROM public.exo_team_members WHERE user_id=target) THEN RAISE EXCEPTION 'Driver is already in a team.'; END IF;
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
   IF EXISTS(SELECT 1 FROM public.exo_team_members WHERE user_id=target) THEN RAISE EXCEPTION 'Driver is already in a team.'; END IF;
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
    UPDATE public.exo_team_members SET role=p_role WHERE user_id=target;
   ELSE
    UPDATE public.exo_team_members SET role='manager' WHERE user_id=me;
    UPDATE public.exo_team_members SET role='owner' WHERE user_id=target;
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
REVOKE ALL ON FUNCTION public.exo_team_action(text,uuid,uuid,uuid,text,text,text,text,text,boolean,jsonb,jsonb,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_team_action(text,uuid,uuid,uuid,text,text,text,text,text,boolean,jsonb,jsonb,text,text,text) TO authenticated;

-- Team logo management and report evidence. Only JPEG is stored, never a URL.
CREATE TABLE public.exo_team_logos(
 team_id uuid PRIMARY KEY REFERENCES public.exo_teams(id) ON DELETE CASCADE,
 uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL, image text NOT NULL,
 fingerprint text NOT NULL, revision uuid NOT NULL DEFAULT gen_random_uuid(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.exo_team_logo_reports(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid REFERENCES public.exo_teams(id) ON DELETE SET NULL,
 team_name text NOT NULL, uploader_id uuid REFERENCES auth.users(id) ON DELETE SET NULL, reporter_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 revision uuid NOT NULL, image text NOT NULL,fingerprint text NOT NULL,reason text NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','upheld','dismissed')), decision text, decided_by text,
 created_at timestamptz NOT NULL DEFAULT now(),decided_at timestamptz, UNIQUE(reporter_id,revision)
);
CREATE INDEX exo_team_logo_reports_team ON public.exo_team_logo_reports(team_id,status);
ALTER TABLE public.exo_team_logos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exo_team_logo_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.exo_team_logos,public.exo_team_logo_reports FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.exo_team_logo_reports TO service_role;
GRANT SELECT ON public.exo_teams TO service_role;

CREATE FUNCTION public.exo_team_logos_for(p_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 IF coalesce(cardinality(p_ids),0)>24 THEN RAISE EXCEPTION 'Too many teams.'; END IF;
 RETURN coalesce((SELECT jsonb_object_agg(team_id,jsonb_build_object('image',image,'revision',revision)) FROM public.exo_team_logos WHERE team_id=ANY(p_ids)),'{}'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.exo_team_logos_for(uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_team_logos_for(uuid[]) TO authenticated;
CREATE FUNCTION public.exo_team_save_logo(p_team uuid,p_image text,p_acknowledged boolean DEFAULT false)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); bytes bytea; fingerprint_value text;
BEGIN
 PERFORM pg_advisory_xact_lock(673241,1);
 IF NOT public.exo_member_profiles_allowed() OR NOT EXISTS(SELECT 1 FROM public.exo_team_members WHERE user_id=me AND team_id=p_team AND role IN ('owner','manager')) THEN RAISE EXCEPTION 'Team management permission required.'; END IF;
 IF p_image IS NULL THEN DELETE FROM public.exo_team_logos WHERE team_id=p_team; RETURN true; END IF;
 IF public.driver_is_restricted(me,'avatar') THEN RAISE EXCEPTION 'Picture uploads are restricted.'; END IF;
 IF p_acknowledged IS DISTINCT FROM true THEN RAISE EXCEPTION 'Accept the team logo rules first.'; END IF;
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
REVOKE ALL ON FUNCTION public.exo_team_save_logo(uuid,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_team_save_logo(uuid,text,boolean) TO authenticated;
CREATE FUNCTION public.exo_team_report_logo(p_team uuid,p_revision uuid,p_reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); l public.exo_team_logos%ROWTYPE; n text;
BEGIN
 PERFORM pg_advisory_xact_lock(673241,1);
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 IF char_length(btrim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 500 OR NOT public.exo_no_promotion(p_reason) THEN RAISE EXCEPTION 'Enter a valid report reason without links or promotion.'; END IF;
 SELECT * INTO l FROM public.exo_team_logos WHERE team_id=p_team AND revision=p_revision;
 IF NOT FOUND OR l.uploaded_by=me THEN RAISE EXCEPTION 'Logo no longer available or cannot be reported by you.'; END IF;
 IF (SELECT count(*) FROM public.exo_team_logo_reports WHERE reporter_id=me AND created_at>now()-interval '24 hours')>=5 THEN RAISE EXCEPTION 'Daily logo report limit reached.'; END IF;
 SELECT name INTO n FROM public.exo_teams WHERE id=p_team;
 INSERT INTO public.exo_team_logo_reports(team_id,team_name,uploader_id,reporter_id,revision,image,fingerprint,reason) VALUES(p_team,n,l.uploaded_by,me,l.revision,l.image,l.fingerprint,btrim(p_reason));
 RETURN true;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'You already reported this logo.';
END $$;
REVOKE ALL ON FUNCTION public.exo_team_report_logo(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_team_report_logo(uuid,uuid,text) TO authenticated;
CREATE FUNCTION public.exo_admin_team_logo_list(p_page integer DEFAULT 1)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('total',(SELECT count(*) FROM public.exo_team_logo_reports WHERE status='pending'),'page',greatest(1,p_page),'reports',
 coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.created_at,r.id) FROM (SELECT id,team_name,reason,created_at,status FROM public.exo_team_logo_reports WHERE status='pending' ORDER BY created_at,id LIMIT 20 OFFSET ((greatest(1,least(p_page,100000))-1)*20)) r),'[]'::jsonb))
$$;
REVOKE ALL ON FUNCTION public.exo_admin_team_logo_list(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_admin_team_logo_list(integer) TO service_role;
CREATE FUNCTION public.exo_admin_team_logo_detail(p_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('id',id,'team_name',team_name,'reason',reason,'image',image,'status',status,'created_at',created_at,'decision',decision) FROM public.exo_team_logo_reports WHERE id=p_id
$$;
REVOKE ALL ON FUNCTION public.exo_admin_team_logo_detail(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_admin_team_logo_detail(uuid) TO service_role;
CREATE FUNCTION public.exo_admin_team_logo_decide(p_id uuid,p_uphold boolean,p_reason text,p_actor text,p_expected_owner uuid,p_expected_uploader uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.exo_team_logo_reports%ROWTYPE; actual_owner uuid;
BEGIN
 PERFORM pg_advisory_xact_lock(673241,1);
 SELECT * INTO r FROM public.exo_team_logo_reports WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR r.status<>'pending' THEN RAISE EXCEPTION 'This report has already been decided.'; END IF;
 SELECT owner_id INTO actual_owner FROM public.exo_teams WHERE id=r.team_id;
 IF actual_owner IS DISTINCT FROM p_expected_owner OR r.uploader_id IS DISTINCT FROM p_expected_uploader OR p_uphold IS NULL OR char_length(btrim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Invalid decision.'; END IF;
 UPDATE public.exo_team_logo_reports SET status=CASE WHEN p_uphold THEN 'upheld' ELSE 'dismissed' END,decision=btrim(p_reason),decided_by=p_actor,decided_at=now() WHERE id=r.id;
 IF p_uphold THEN DELETE FROM public.exo_team_logos WHERE team_id=r.team_id AND revision=r.revision; END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.exo_admin_team_logo_decide(uuid,boolean,text,text,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_admin_team_logo_decide(uuid,boolean,text,text,uuid,uuid) TO service_role;

COMMIT;
SELECT true AS team_hub_stage1_ready;
-- Review this count if non-zero. Existing private records are not deleted.
SELECT count(*) AS private_record_lists_to_review FROM public.driver_data WHERE NOT public.exo_json_no_promotion(to_jsonb(records));
