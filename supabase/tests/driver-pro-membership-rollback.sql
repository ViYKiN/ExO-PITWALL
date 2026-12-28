-- Driver PRO membership display. Additive schema update.
-- The existing entitlement and saved-strategy RPCs are not changed.
BEGIN;

-- Private, no user-ID argument. The existing authoritative permission function
-- is reused. Inactive accounts receive no grant/expiry information.
CREATE FUNCTION public.exo_my_driver_pro_status()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF public.exo_my_driver_pro() THEN
  SELECT jsonb_build_object('active',true,'granted_at',e.granted_at,
   'expires_at',e.expires_at,'server_now',now())
  INTO result FROM public.exo_driver_pro_entitlements e
  WHERE e.user_id=auth.uid();
 END IF;
 RETURN coalesce(result,jsonb_build_object('active',false,'server_now',now()));
END $$;
REVOKE ALL ON FUNCTION public.exo_my_driver_pro_status() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_my_driver_pro_status() TO authenticated;

-- Internal only. Used by the existing registered-member profile projections.
-- No expiry, grant time, billing source or user ID is returned publicly.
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
REVOKE ALL ON FUNCTION public.exo_driver_pro_badge_for(uuid) FROM PUBLIC,anon,authenticated;

-- Original installed profile definitions, with only the boolean projection added.
CREATE OR REPLACE FUNCTION public.get_member_driver_profile_v2(p_public_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE result jsonb;
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 SELECT jsonb_build_object('public_id',p.public_id,'display_name',p.display_name,'nationality',p.nationality,
  'platforms',p.platforms,'primary_simulator',p.primary_simulator,'mine',p.user_id=auth.uid(),
  'driver_pro',public.exo_driver_pro_badge_for(p.user_id),
  'follower_count',(SELECT count(*) FROM public.member_driver_follows f WHERE f.target_id=p.user_id AND NOT public.driver_is_restricted(f.follower_id,'full')),
  'is_following',EXISTS(SELECT 1 FROM public.member_driver_follows f WHERE f.target_id=p.user_id AND f.follower_id=auth.uid()))
 INTO result FROM public.member_driver_profiles p WHERE p.public_id=p_public_id AND NOT public.driver_is_restricted(p.user_id,'full');
 RETURN result;
END; $function$;
REVOKE ALL ON FUNCTION public.get_member_driver_profile_v2(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_member_driver_profile_v2(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_member_driver_profiles_v2(p_search text DEFAULT ''::text, p_page integer DEFAULT 1, p_following_only boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE response jsonb;
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 WITH visible AS MATERIALIZED (
  SELECT p.user_id,p.public_id,p.display_name,p.nationality,p.platforms,p.primary_simulator
  FROM public.member_driver_profiles p
  WHERE NOT public.driver_is_restricted(p.user_id,'full')
    AND strpos(lower(p.display_name||' '||p.primary_simulator),lower(left(btrim(coalesce(p_search,'')),100)))>0
    AND (NOT coalesce(p_following_only,false) OR EXISTS(SELECT 1 FROM public.member_driver_follows f WHERE f.follower_id=auth.uid() AND f.target_id=p.user_id))
 ), paging AS (
  SELECT count(*) AS total,least(greatest(1,coalesce(p_page,1)),greatest(1,ceil(count(*)::numeric/24)::integer)) AS page FROM visible
 ), current_page AS (
  SELECT * FROM visible ORDER BY lower(display_name),public_id LIMIT 24 OFFSET (((SELECT page FROM paging)-1)*24)
 ), projected AS (
  SELECT p.public_id,p.display_name,p.nationality,p.platforms,p.primary_simulator,
   public.exo_driver_pro_badge_for(p.user_id) AS driver_pro,
   (SELECT count(*) FROM public.member_driver_follows f WHERE f.target_id=p.user_id AND NOT public.driver_is_restricted(f.follower_id,'full')) AS follower_count,
   EXISTS(SELECT 1 FROM public.member_driver_follows f WHERE f.target_id=p.user_id AND f.follower_id=auth.uid()) AS is_following
  FROM current_page p
 )
 SELECT jsonb_build_object('total',paging.total,'page',paging.page,'pageSize',24,
 'profiles',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY lower(p.display_name),p.public_id) FROM projected p),'[]'::jsonb))
 INTO response FROM paging;
 RETURN response;
END; $function$;
REVOKE ALL ON FUNCTION public.list_member_driver_profiles_v2(text,integer,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.list_member_driver_profiles_v2(text,integer,boolean) TO authenticated;

-- Rollback-only fixtures. Existing grant rows are temporarily overridden,
-- and missing test member profiles are temporarily created. Nothing commits.
DO $$
DECLARE a uuid; b uuid; ap uuid; bp uuid;
BEGIN
 SELECT id INTO a FROM auth.users u WHERE coalesce(to_jsonb(u)->>'is_anonymous','false')='false'
 AND NOT public.driver_is_restricted(id,'full') ORDER BY created_at,id LIMIT 1;
 SELECT id INTO b FROM auth.users u WHERE id<>a AND coalesce(to_jsonb(u)->>'is_anonymous','false')='false'
 AND NOT public.driver_is_restricted(id,'full') ORDER BY created_at,id LIMIT 1;
 IF a IS NULL OR b IS NULL THEN RAISE EXCEPTION 'Two unrestricted registered test accounts required. No changes committed.'; END IF;
 -- Keep existing profile details; insert temporary records only when missing.
 INSERT INTO public.member_driver_profiles(user_id,display_mode,display_name)
 VALUES(a,'driver_name','PRO rollback test A'),(b,'driver_name','PRO rollback test B')
 ON CONFLICT(user_id) DO NOTHING;
 SELECT public_id INTO ap FROM public.member_driver_profiles WHERE user_id=a;
 SELECT public_id INTO bp FROM public.member_driver_profiles WHERE user_id=b;
 PERFORM set_config('exo_test.owner',a::text,true);
 PERFORM set_config('exo_test.other',b::text,true);
 PERFORM set_config('exo_test.owner_public',ap::text,true);
 PERFORM set_config('exo_test.other_public',bp::text,true);
 INSERT INTO public.exo_driver_pro_entitlements(user_id,granted_at,expires_at,revoked_at,source)
 VALUES(a,now()-interval '1 day',now()+interval '6 days',NULL,'complimentary')
 ON CONFLICT(user_id) DO UPDATE SET granted_at=excluded.granted_at,expires_at=excluded.expires_at,revoked_at=NULL,source=excluded.source;
 UPDATE public.exo_driver_pro_entitlements SET revoked_at=now() WHERE user_id=b;
 IF has_function_privilege('anon','public.exo_my_driver_pro_status()','EXECUTE')
 OR has_function_privilege('authenticated','public.exo_driver_pro_badge_for(uuid)','EXECUTE')
 OR has_function_privilege('anon','public.exo_driver_pro_badge_for(uuid)','EXECUTE')
 OR has_table_privilege('authenticated','public.exo_driver_pro_entitlements','SELECT')
 OR has_table_privilege('authenticated','public.exo_driver_pro_entitlements','UPDATE')
 OR has_function_privilege('anon','public.get_member_driver_profile_v2(uuid)','EXECUTE')
 OR has_function_privilege('anon','public.list_member_driver_profiles_v2(text,integer,boolean)','EXECUTE')
 THEN RAISE EXCEPTION 'Unsafe permission on PRO membership data'; END IF;
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',current_setting('exo_test.owner'),true);
SELECT set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('exo_test.owner'),'role','authenticated')::text,true);
DO $$
DECLARE s jsonb;
BEGIN
 s:=public.exo_my_driver_pro_status();
 IF NOT public.exo_my_driver_pro() OR s->'active' IS DISTINCT FROM 'true'::jsonb
 OR (s->>'expires_at')::timestamptz IS DISTINCT FROM now()+interval '6 days'
 OR (s->>'granted_at')::timestamptz IS DISTINCT FROM now()-interval '1 day'
 OR (s->>'server_now')::timestamptz IS DISTINCT FROM now()
 THEN RAISE EXCEPTION 'Private timed PRO status incorrect'; END IF;
END $$;

-- Standard member can see the owner's badge but not private dates, source or ID.
SELECT set_config('request.jwt.claim.sub',current_setting('exo_test.other'),true);
SELECT set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('exo_test.other'),'role','authenticated')::text,true);
DO $$
DECLARE s jsonb; p jsonb; directory jsonb; item jsonb; found_owner boolean:=false; i integer:=1;
BEGIN
 s:=public.exo_my_driver_pro_status();
 IF public.exo_my_driver_pro() OR s->'active' IS DISTINCT FROM 'false'::jsonb
 OR s ? 'expires_at' OR s ? 'granted_at' THEN RAISE EXCEPTION 'Standard member private status leaked'; END IF;
 p:=public.get_member_driver_profile_v2(current_setting('exo_test.owner_public')::uuid);
 IF p->'driver_pro' IS DISTINCT FROM 'true'::jsonb OR p->'mine' IS DISTINCT FROM 'false'::jsonb
 OR p ?| ARRAY['expires_at','granted_at','source','user_id','server_now']
 THEN RAISE EXCEPTION 'Public detail badge or privacy failed'; END IF;
 IF (public.get_member_driver_profile_v2(current_setting('exo_test.other_public')::uuid)->'driver_pro') IS DISTINCT FROM 'false'::jsonb
 THEN RAISE EXCEPTION 'Standard member badge incorrect'; END IF;
 LOOP
  directory:=public.list_member_driver_profiles_v2(p->>'display_name',i,false);
  FOR item IN SELECT value FROM jsonb_array_elements(directory->'profiles') LOOP
   IF item ?| ARRAY['expires_at','granted_at','source','user_id','server_now'] THEN RAISE EXCEPTION 'Directory leaked membership data'; END IF;
   IF item->>'public_id'=current_setting('exo_test.owner_public') THEN
    IF item->'driver_pro' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Directory badge incorrect'; END IF;
    found_owner:=true;
   END IF;
  END LOOP;
  EXIT WHEN found_owner OR i*24>=coalesce((directory->>'total')::integer,0);
  i:=i+1;
 END LOOP;
 IF NOT found_owner THEN RAISE EXCEPTION 'Owner missing from driver directory'; END IF;
 -- Direct internal helper/table access must be denied even for real registered users.
 BEGIN
  PERFORM public.exo_driver_pro_badge_for(current_setting('exo_test.owner')::uuid);
  RAISE EXCEPTION 'Internal helper callable';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM 1 FROM public.exo_driver_pro_entitlements;
  RAISE EXCEPTION 'Entitlement table readable';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

-- Lifetime, expiry and revocation all use the original entitlement rules.
RESET ROLE;
UPDATE public.exo_driver_pro_entitlements SET expires_at=NULL WHERE user_id=current_setting('exo_test.owner')::uuid;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',current_setting('exo_test.owner'),true);
SELECT set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('exo_test.owner'),'role','authenticated')::text,true);
DO $$ DECLARE s jsonb; BEGIN
 s:=public.exo_my_driver_pro_status();
 IF s->'active' IS DISTINCT FROM 'true'::jsonb OR s->'expires_at' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'Lifetime status incorrect'; END IF;
END $$;
RESET ROLE;
UPDATE public.exo_driver_pro_entitlements SET granted_at=now()-interval '2 days',expires_at=now()-interval '1 day'
 WHERE user_id=current_setting('exo_test.owner')::uuid;
SET LOCAL ROLE authenticated;
DO $$ DECLARE s jsonb; BEGIN
 s:=public.exo_my_driver_pro_status();
 IF public.exo_my_driver_pro() OR s->'active' IS DISTINCT FROM 'false'::jsonb OR s ? 'expires_at'
 OR (public.get_member_driver_profile_v2(current_setting('exo_test.owner_public')::uuid)->'driver_pro') IS DISTINCT FROM 'false'::jsonb
 THEN RAISE EXCEPTION 'Expired entitlement still active'; END IF;
END $$;
RESET ROLE;
UPDATE public.exo_driver_pro_entitlements SET expires_at=NULL,revoked_at=now() WHERE user_id=current_setting('exo_test.owner')::uuid;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF public.exo_my_driver_pro() OR (public.exo_my_driver_pro_status()->'active') IS DISTINCT FROM 'false'::jsonb
 OR (public.get_member_driver_profile_v2(current_setting('exo_test.owner_public')::uuid)->'driver_pro') IS DISTINCT FROM 'false'::jsonb
 THEN RAISE EXCEPTION 'Revoked entitlement still active'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
SELECT true AS driver_pro_membership_rollback_passed;
