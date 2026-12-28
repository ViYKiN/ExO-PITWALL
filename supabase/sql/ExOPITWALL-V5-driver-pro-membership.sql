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

COMMIT;
SELECT true AS driver_pro_membership_ready;
