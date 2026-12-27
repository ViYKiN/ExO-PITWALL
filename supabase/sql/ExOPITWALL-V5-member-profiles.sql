-- ExOPITWALL V5: member-only driver profiles.
-- Do not automatically publish existing private profile information.
-- Pictures remain in the existing private bucket until reporting is ready.
BEGIN;

CREATE TABLE IF NOT EXISTS public.member_driver_profiles (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 public_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 display_mode text NOT NULL CHECK (display_mode IN ('driver_name','PS5','Xbox','PC')),
 display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80),
 nationality text NOT NULL DEFAULT '',
 platforms jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(platforms)='array'),
 primary_simulator text NOT NULL DEFAULT '',
 acknowledged_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.member_driver_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.member_driver_profiles FROM PUBLIC,anon,authenticated;
CREATE INDEX IF NOT EXISTS member_driver_profiles_name_idx ON public.member_driver_profiles(lower(display_name),public_id);

-- Check actual registration and full account access, not just a UI session.
CREATE OR REPLACE FUNCTION public.exo_member_profiles_allowed()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 SELECT EXISTS (
  SELECT 1 FROM auth.users u WHERE u.id=auth.uid()
  AND coalesce(to_jsonb(u)->>'is_anonymous','false')='false'
 ) AND NOT public.driver_is_restricted(auth.uid(),'full');
$$;
REVOKE ALL ON FUNCTION public.exo_member_profiles_allowed() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.get_my_member_profile_settings()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
DECLARE v jsonb;
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 SELECT jsonb_build_object('published',true,'display_mode',p.display_mode,'public_id',p.public_id)
 INTO v FROM public.member_driver_profiles p WHERE p.user_id=auth.uid();
 RETURN coalesce(v,jsonb_build_object('published',false,'display_mode',NULL,'public_id',NULL));
END;
$$;
REVOKE ALL ON FUNCTION public.get_my_member_profile_settings() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_member_profile_settings() TO authenticated;

-- The client cannot supply someone else's ID or published fields. Only the
-- selected display name and minimal racing fields are projected from saved data.
CREATE OR REPLACE FUNCTION public.publish_my_member_profile(p_display_mode text,p_acknowledged boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE me uuid:=auth.uid(); saved public.driver_profiles; display text;
 platform_list jsonb; nation text; sim text; result jsonb;
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 IF p_acknowledged IS DISTINCT FROM true THEN RAISE EXCEPTION 'Please acknowledge the member profile policy.'; END IF;
 IF p_display_mode IS NULL OR p_display_mode NOT IN ('driver_name','PS5','Xbox','PC')
 THEN RAISE EXCEPTION 'Choose your display name.'; END IF;
 -- Use the same account lock as moderation, then recheck suspension.
 PERFORM 1 FROM auth.users WHERE id=me FOR UPDATE;
 IF NOT FOUND OR NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 SELECT * INTO saved FROM public.driver_profiles WHERE user_id=me;
 IF NOT FOUND THEN RAISE EXCEPTION 'Save your driver profile first.'; END IF;
 SELECT coalesce(jsonb_agg(t.p ORDER BY t.ord),'[]'::jsonb) INTO platform_list
 FROM (VALUES ('PS5',1),('Xbox',2),('PC',3)) AS t(p,ord)
 WHERE coalesce(to_jsonb(saved.platforms),'[]'::jsonb) ? t.p;
 IF p_display_mode='driver_name' THEN
  display:=btrim(coalesce(saved.driver_name,''));
 ELSE
  IF NOT (platform_list ? p_display_mode) THEN RAISE EXCEPTION 'Select that platform and enter its gamertag.'; END IF;
  display:=btrim(coalesce(to_jsonb(saved.gamertags)->>p_display_mode,''));
 END IF;
 IF char_length(display) NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'Enter a valid display name.'; END IF;
 nation:=CASE WHEN coalesce(saved.nationality,'') ~ '^[A-Z]{2}(-[A-Z]{3})?$' THEN saved.nationality ELSE '' END;
 sim:=CASE WHEN saved.primary_simulator IN ('Assetto Corsa Competizione','Gran Turismo 7','Le Mans Ultimate','iRacing') THEN saved.primary_simulator ELSE '' END;
 INSERT INTO public.member_driver_profiles(user_id,display_mode,display_name,nationality,platforms,primary_simulator)
 VALUES(me,p_display_mode,display,nation,platform_list,sim)
 ON CONFLICT(user_id) DO UPDATE SET display_mode=excluded.display_mode,
 display_name=excluded.display_name,nationality=excluded.nationality,
 platforms=excluded.platforms,primary_simulator=excluded.primary_simulator,updated_at=now()
 RETURNING jsonb_build_object('published',true,'display_mode',display_mode,'public_id',public_id) INTO result;
 RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.publish_my_member_profile(text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.publish_my_member_profile(text,boolean) TO authenticated;

-- Auth IDs, real names when a gamertag is chosen, other gamertags, account data,
-- moderation details and private lap records never leave these functions.
CREATE OR REPLACE FUNCTION public.list_member_driver_profiles(p_search text DEFAULT '',p_page integer DEFAULT 1)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
DECLARE response jsonb;
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 WITH visible AS MATERIALIZED (
  SELECT p.public_id,p.display_name,p.nationality,p.platforms,p.primary_simulator
  FROM public.member_driver_profiles p
  WHERE NOT public.driver_is_restricted(p.user_id,'full')
  AND strpos(lower(p.display_name||' '||p.primary_simulator),lower(left(btrim(coalesce(p_search,'')),100)))>0
 ), paging AS (
  SELECT count(*) AS total,least(greatest(1,coalesce(p_page,1)),greatest(1,ceil(count(*)::numeric/24)::integer)) AS page FROM visible
 ), current_page AS (
  SELECT * FROM visible ORDER BY lower(display_name),public_id
  LIMIT 24 OFFSET (((SELECT page FROM paging)-1)*24)
 )
 SELECT jsonb_build_object('total',paging.total,'page',paging.page,'pageSize',24,
  'profiles',coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY lower(c.display_name),c.public_id) FROM current_page c),'[]'::jsonb))
 INTO response FROM paging;
 RETURN response;
END;
$$;
REVOKE ALL ON FUNCTION public.list_member_driver_profiles(text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.list_member_driver_profiles(text,integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_member_driver_profile(p_public_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
DECLARE result jsonb;
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 SELECT jsonb_build_object('public_id',p.public_id,'display_name',p.display_name,'nationality',p.nationality,
 'platforms',p.platforms,'primary_simulator',p.primary_simulator,'mine',p.user_id=auth.uid())
 INTO result FROM public.member_driver_profiles p
 WHERE p.public_id=p_public_id AND NOT public.driver_is_restricted(p.user_id,'full');
 RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.get_member_driver_profile(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_member_driver_profile(uuid) TO authenticated;

-- The leaderboard remains readable by guests; its individual driver detail
-- (the old driver-profile link) is now member-only as well.
CREATE OR REPLACE FUNCTION public.get_public_leaderboard_driver(p_driver_id uuid,p_page integer DEFAULT 1)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  WITH own_laps AS MATERIALIZED (
    SELECT e.driver_id,e.driver_name,e.game,e.car_class,e.track,e.conditions,e.car,e.lap_ms,e.verified,e.platform
    FROM public.leaderboard_eligible_laps e WHERE e.driver_id = p_driver_id AND public.exo_member_profiles_allowed()
  ), info AS (
    SELECT count(*) AS total,min(driver_name) AS driver_name,
      least(greatest(1,least(100000,coalesce(p_page,1))),greatest(1,ceil(count(*)::numeric / 30)::integer)) AS page
    FROM own_laps
  ), page_rows AS (
    SELECT game,car_class,track,conditions,car,lap_ms,verified,platform FROM own_laps
    ORDER BY game,car_class,track,conditions,lap_ms
    LIMIT 30 OFFSET (((SELECT page FROM info)-1)*30)
  )
  SELECT CASE WHEN info.total = 0 THEN NULL ELSE jsonb_build_object(
    'driverId',p_driver_id,'name',info.driver_name,'total',info.total,'page',info.page,'pageSize',30,
    'laps',coalesce((SELECT jsonb_agg(to_jsonb(pr) ORDER BY pr.game,pr.car_class,pr.track,pr.conditions,pr.lap_ms) FROM page_rows pr),'[]'::jsonb)
  ) END FROM info;
$$;
REVOKE ALL ON FUNCTION public.get_public_leaderboard_driver(uuid,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_leaderboard_driver(uuid,integer) TO authenticated;


COMMIT;
SELECT true AS member_profiles_ready;
