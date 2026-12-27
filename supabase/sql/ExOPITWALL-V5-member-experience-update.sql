-- Apply AFTER existing V5 profile picture reports, member profiles and warnings.
BEGIN;
CREATE TABLE IF NOT EXISTS public.profile_picture_rule_acceptances(
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 version integer NOT NULL CHECK(version>0),
 accepted_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.profile_picture_rule_acceptances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.profile_picture_rule_acceptances FROM PUBLIC,anon,authenticated;
-- Increment this function and DriverAvatar.jsx RULES_VERSION together whenever rules change.
CREATE OR REPLACE FUNCTION public.profile_picture_rules_version()
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT 1 $$;
REVOKE ALL ON FUNCTION public.profile_picture_rules_version() FROM PUBLIC,anon,authenticated;
-- A currently published picture proves the existing rules were previously accepted.
INSERT INTO public.profile_picture_rule_acceptances(user_id,version)
SELECT p.user_id,1 FROM public.member_profile_pictures p WHERE p.image IS NOT NULL
ON CONFLICT(user_id) DO NOTHING;
CREATE OR REPLACE FUNCTION public.get_my_profile_picture_rules()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 RETURN jsonb_build_object('version',public.profile_picture_rules_version(),'accepted',EXISTS(
  SELECT 1 FROM public.profile_picture_rule_acceptances WHERE user_id=auth.uid() AND version=public.profile_picture_rules_version()));
END; $$;
REVOKE ALL ON FUNCTION public.get_my_profile_picture_rules() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_profile_picture_rules() TO authenticated;
CREATE OR REPLACE FUNCTION public.accept_my_profile_picture_rules(p_version integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid();
BEGIN
 IF p_version IS DISTINCT FROM public.profile_picture_rules_version() THEN RAISE EXCEPTION 'Reload to read the latest rules.'; END IF;
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 PERFORM 1 FROM auth.users WHERE id=me FOR UPDATE;
 IF NOT FOUND OR NOT public.exo_member_profiles_allowed() OR public.driver_is_restricted(me,'avatar') THEN RAISE EXCEPTION 'Profile picture uploads are restricted.'; END IF;
 INSERT INTO public.profile_picture_rule_acceptances(user_id,version) VALUES(me,p_version)
 ON CONFLICT(user_id) DO UPDATE SET version=excluded.version,accepted_at=now()
 WHERE profile_picture_rule_acceptances.version IS DISTINCT FROM excluded.version;
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.accept_my_profile_picture_rules(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.accept_my_profile_picture_rules(integer) TO authenticated;
CREATE OR REPLACE FUNCTION public.save_my_profile_picture(p_image text,p_acknowledged boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE me uuid:=auth.uid(); bytes bytea; canonical text; digest text;
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 PERFORM 1 FROM auth.users WHERE id=me FOR UPDATE;
 IF NOT FOUND OR NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 IF p_image IS NOT NULL THEN
  IF public.driver_is_restricted(me,'avatar') THEN RAISE EXCEPTION 'Profile picture uploads are restricted.'; END IF;
  IF p_acknowledged IS DISTINCT FROM true OR NOT EXISTS(SELECT 1 FROM public.profile_picture_rule_acceptances a WHERE a.user_id=me AND a.version=public.profile_picture_rules_version()) THEN RAISE EXCEPTION 'Accept the profile picture rules first.'; END IF;
  IF octet_length(p_image)>87384 THEN RAISE EXCEPTION 'Image is too large.'; END IF;
  BEGIN bytes:=decode(p_image,'base64'); EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'Invalid image.'; END;
  IF octet_length(bytes) NOT BETWEEN 4 AND 65536 OR substring(bytes FROM 1 FOR 3)<>decode('ffd8ff','hex')
  OR substring(bytes FROM octet_length(bytes)-1 FOR 2)<>decode('ffd9','hex') THEN RAISE EXCEPTION 'Invalid JPEG image.'; END IF;
  canonical:=replace(encode(bytes,'base64'),chr(10),'');
  digest:=encode(sha256(bytes),'hex');
  IF EXISTS(SELECT 1 FROM public.profile_picture_reports r WHERE r.target_user_id=me AND r.fingerprint=digest AND r.status='upheld' AND EXISTS(
    SELECT 1 FROM public.driver_warning_strikes w WHERE w.id=r.warning_id AND w.overturned_at IS NULL
  )) THEN RAISE EXCEPTION 'This picture was previously removed by staff.'; END IF;
  IF EXISTS(SELECT 1 FROM public.member_profile_pictures p WHERE p.user_id=me AND p.updated_at>now()-interval '10 seconds' AND p.fingerprint IS DISTINCT FROM digest)
  THEN RAISE EXCEPTION 'Wait a few seconds before changing your picture again.'; END IF;
 END IF;
 INSERT INTO public.member_profile_pictures(user_id,image,fingerprint)
 VALUES(me,canonical,digest)
 ON CONFLICT(user_id) DO UPDATE SET image=excluded.image,fingerprint=excluded.fingerprint,revision=gen_random_uuid(),updated_at=clock_timestamp();
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.save_my_profile_picture(text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.save_my_profile_picture(text,boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_my_warning_summary()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 WITH categories(category,ord) AS (
 VALUES ('profile_pictures',1),('lap_integrity',2),('community_conduct',3),('reporting_abuse',4)
 ), active AS MATERIALIZED (
 SELECT c.category,w.reason,w.issued_at,w.id
 FROM public.driver_warning_cycles c JOIN public.driver_warning_strikes w ON w.id=c.id
 WHERE c.user_id=auth.uid() AND c.resets_at>now()
 )
 SELECT jsonb_build_object('categories',jsonb_agg(jsonb_build_object(
 'category',v.category,
 'count',(SELECT count(*) FROM active a WHERE a.category=v.category),
 'reasons',coalesce((SELECT jsonb_agg(a.reason ORDER BY a.issued_at,a.id)
 FROM active a WHERE a.category=v.category),'[]'::jsonb)
 ) ORDER BY v.ord)) FROM categories v;
$$;
REVOKE ALL ON FUNCTION public.get_my_warning_summary() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_warning_summary() TO authenticated;


CREATE TABLE IF NOT EXISTS public.member_driver_follows(
 follower_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 target_id uuid NOT NULL REFERENCES public.member_driver_profiles(user_id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(follower_id,target_id),CHECK(follower_id<>target_id)
);
CREATE INDEX IF NOT EXISTS member_driver_follows_target_idx ON public.member_driver_follows(target_id);
ALTER TABLE public.member_driver_follows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.member_driver_follows FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.list_member_driver_profiles_v2(p_search text DEFAULT '',p_page integer DEFAULT 1,p_following_only boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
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
   (SELECT count(*) FROM public.member_driver_follows f WHERE f.target_id=p.user_id AND NOT public.driver_is_restricted(f.follower_id,'full')) AS follower_count,
   EXISTS(SELECT 1 FROM public.member_driver_follows f WHERE f.target_id=p.user_id AND f.follower_id=auth.uid()) AS is_following
  FROM current_page p
 )
 SELECT jsonb_build_object('total',paging.total,'page',paging.page,'pageSize',24,
 'profiles',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY lower(p.display_name),p.public_id) FROM projected p),'[]'::jsonb))
 INTO response FROM paging;
 RETURN response;
END; $$;
REVOKE ALL ON FUNCTION public.list_member_driver_profiles_v2(text,integer,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.list_member_driver_profiles_v2(text,integer,boolean) TO authenticated;
CREATE OR REPLACE FUNCTION public.get_member_driver_profile_v2(p_public_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 SELECT jsonb_build_object('public_id',p.public_id,'display_name',p.display_name,'nationality',p.nationality,
  'platforms',p.platforms,'primary_simulator',p.primary_simulator,'mine',p.user_id=auth.uid(),
  'follower_count',(SELECT count(*) FROM public.member_driver_follows f WHERE f.target_id=p.user_id AND NOT public.driver_is_restricted(f.follower_id,'full')),
  'is_following',EXISTS(SELECT 1 FROM public.member_driver_follows f WHERE f.target_id=p.user_id AND f.follower_id=auth.uid()))
 INTO result FROM public.member_driver_profiles p WHERE p.public_id=p_public_id AND NOT public.driver_is_restricted(p.user_id,'full');
 RETURN result;
END; $$;
REVOKE ALL ON FUNCTION public.get_member_driver_profile_v2(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_member_driver_profile_v2(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.set_my_driver_follow(p_public_id uuid,p_follow boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); target uuid; result jsonb;
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 SELECT p.user_id INTO target FROM public.member_driver_profiles p WHERE p.public_id=p_public_id;
 IF target IS NULL OR target=me OR p_follow IS NULL THEN RAISE EXCEPTION 'Select another member.'; END IF;
 PERFORM 1 FROM auth.users WHERE id IN(me,target) ORDER BY id FOR UPDATE;
 IF NOT public.exo_member_profiles_allowed() OR public.driver_is_restricted(target,'full') THEN RAISE EXCEPTION 'This profile is not available.'; END IF;
 IF p_follow THEN
  INSERT INTO public.member_driver_follows(follower_id,target_id) VALUES(me,target) ON CONFLICT DO NOTHING;
 ELSE
  DELETE FROM public.member_driver_follows WHERE follower_id=me AND target_id=target;
 END IF;
 SELECT jsonb_build_object('public_id',p_public_id,'is_following',EXISTS(SELECT 1 FROM public.member_driver_follows WHERE follower_id=me AND target_id=target),
 'follower_count',(SELECT count(*) FROM public.member_driver_follows f WHERE f.target_id=target AND NOT public.driver_is_restricted(f.follower_id,'full'))) INTO result;
 RETURN result;
END; $$;
REVOKE ALL ON FUNCTION public.set_my_driver_follow(uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.set_my_driver_follow(uuid,boolean) TO authenticated;
COMMIT;
SELECT true AS member_experience_ready;
