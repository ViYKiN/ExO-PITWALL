-- ExOPITWALL V5: driver management, individually timed restrictions and audit.
-- Apply before deploying the new admin-drivers function or website files.
BEGIN;

CREATE TABLE IF NOT EXISTS public.driver_restrictions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 feature text NOT NULL CHECK(feature IN ('leaderboards','verification','avatar','full')),
 reason text NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 1 AND 500),
 issued_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz,
 issued_by text NOT NULL,
 issued_by_role text NOT NULL CHECK(issued_by_role IN ('Pitwall Founder','Pitwall Admin')),
 lifted_at timestamptz,
 lifted_by text,
 lift_reason text,
 CHECK(expires_at IS NULL OR expires_at > issued_at),
 CHECK((lifted_at IS NULL AND lifted_by IS NULL AND lift_reason IS NULL) OR
 (lifted_at IS NOT NULL AND lifted_by IS NOT NULL AND char_length(btrim(lift_reason)) BETWEEN 1 AND 500))
);
ALTER TABLE public.driver_restrictions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.driver_restrictions FROM PUBLIC, anon, authenticated;
CREATE INDEX IF NOT EXISTS driver_restrictions_current_idx ON public.driver_restrictions(user_id,feature,expires_at) WHERE lifted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.driver_admin_activity (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 target_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 actor_discord_id text NOT NULL,
 actor_name text NOT NULL,
 actor_role text NOT NULL,
 action text NOT NULL CHECK(action IN ('restriction_added','restriction_lifted')),
 feature text NOT NULL,
 reason text NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz
);
ALTER TABLE public.driver_admin_activity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.driver_admin_activity FROM PUBLIC, anon, authenticated;
CREATE INDEX IF NOT EXISTS driver_activity_target_idx ON public.driver_admin_activity(target_user_id,occurred_at DESC);

-- Full suspension overrides every individual restriction; expired restrictions
-- immediately stop applying without deleting history or requiring a scheduler.
CREATE OR REPLACE FUNCTION public.driver_is_restricted(p_user_id uuid,p_feature text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 SELECT EXISTS(SELECT 1 FROM public.driver_restrictions r
 WHERE r.user_id=p_user_id AND r.feature IN ('full',p_feature)
 AND r.lifted_at IS NULL AND (r.expires_at IS NULL OR r.expires_at>now()));
$$;
REVOKE ALL ON FUNCTION public.driver_is_restricted(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.driver_is_restricted(uuid,text) TO service_role;

-- This function can inspect only the caller's status, not other accounts.
CREATE OR REPLACE FUNCTION public.exo_my_feature_allowed(p_feature text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 SELECT auth.uid() IS NOT NULL AND NOT public.driver_is_restricted(auth.uid(),p_feature);
$$;
REVOKE ALL ON FUNCTION public.exo_my_feature_allowed(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_my_feature_allowed(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_my_driver_restrictions()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('feature',r.feature,'reason',r.reason,'expires_at',r.expires_at)
 ORDER BY r.issued_at DESC),'[]'::jsonb)
 FROM public.driver_restrictions r WHERE r.user_id=auth.uid() AND r.lifted_at IS NULL
 AND (r.expires_at IS NULL OR r.expires_at>now());
$$;
REVOKE ALL ON FUNCTION public.get_my_driver_restrictions() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_driver_restrictions() TO authenticated;

-- The existing driver tables must have RLS enabled; do not weaken their
-- original owner policies. Storage is a managed Supabase table, so fail rather
-- than silently applying ineffective guards if RLS is unexpectedly disabled.
DO $$
BEGIN
 IF EXISTS (
  SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE ((n.nspname='public' AND c.relname IN ('driver_data','driver_profiles','discord_links','lap_verification_requests'))
      OR (n.nspname='storage' AND c.relname='objects')) AND NOT c.relrowsecurity
 ) THEN RAISE EXCEPTION 'Driver Management requires the existing owner-only row security policies to be enabled.'; END IF;
END;
$$;
-- Restrictive policies supplement existing owner-only policies, never expand access.
DROP POLICY IF EXISTS "ExO suspension guard" ON public.driver_data;
CREATE POLICY "ExO suspension guard" ON public.driver_data AS RESTRICTIVE FOR ALL TO authenticated
 USING ((SELECT public.exo_my_feature_allowed('full'))) WITH CHECK ((SELECT public.exo_my_feature_allowed('full')));
DROP POLICY IF EXISTS "ExO suspension guard" ON public.driver_profiles;
CREATE POLICY "ExO suspension guard" ON public.driver_profiles AS RESTRICTIVE FOR ALL TO authenticated
 USING ((SELECT public.exo_my_feature_allowed('full'))) WITH CHECK ((SELECT public.exo_my_feature_allowed('full')));
DROP POLICY IF EXISTS "ExO suspension guard" ON public.discord_links;
CREATE POLICY "ExO suspension guard" ON public.discord_links AS RESTRICTIVE FOR SELECT TO authenticated
 USING ((SELECT public.exo_my_feature_allowed('full')));
DROP POLICY IF EXISTS "ExO suspension guard" ON public.lap_verification_requests;
CREATE POLICY "ExO suspension guard" ON public.lap_verification_requests AS RESTRICTIVE FOR SELECT TO authenticated
 USING ((SELECT public.exo_my_feature_allowed('full')));

-- Existing private avatar bucket: prevent uploads, overwrites or moves into/out
-- of this bucket while picture uploads are restricted. Own picture removal is
-- still allowed for a partial restriction; full suspension blocks access.
DROP POLICY IF EXISTS "ExO avatar upload guard" ON storage.objects;
CREATE POLICY "ExO avatar upload guard" ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(bucket_id <> 'driver-avatars' OR (SELECT public.exo_my_feature_allowed('avatar')));
DROP POLICY IF EXISTS "ExO avatar update guard" ON storage.objects;
CREATE POLICY "ExO avatar update guard" ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(bucket_id <> 'driver-avatars' OR (SELECT public.exo_my_feature_allowed('avatar')))
 WITH CHECK(bucket_id <> 'driver-avatars' OR (SELECT public.exo_my_feature_allowed('avatar')));
DROP POLICY IF EXISTS "ExO avatar read guard" ON storage.objects;
CREATE POLICY "ExO avatar read guard" ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
 USING(bucket_id <> 'driver-avatars' OR (SELECT public.exo_my_feature_allowed('full')));
DROP POLICY IF EXISTS "ExO avatar delete guard" ON storage.objects;
CREATE POLICY "ExO avatar delete guard" ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
 USING(bucket_id <> 'driver-avatars' OR (SELECT public.exo_my_feature_allowed('full')));

-- Service-backed lap requests also require enforcement at insertion, including
-- direct service RPC calls. Existing decisions/evidence remain reviewable.
CREATE OR REPLACE FUNCTION public.guard_new_lap_restriction()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
BEGIN
 IF public.driver_is_restricted(NEW.user_id,'verification') THEN
  RAISE EXCEPTION 'Your account is restricted from submitting lap verification requests.';
 END IF;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_new_lap_restriction() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS guard_new_lap_restriction ON public.lap_verification_requests;
CREATE TRIGGER guard_new_lap_restriction BEFORE INSERT ON public.lap_verification_requests
FOR EACH ROW EXECUTE FUNCTION public.guard_new_lap_restriction();

CREATE OR REPLACE FUNCTION public.guard_visibility_suspension()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
BEGIN
 IF public.driver_is_restricted(NEW.user_id,'full') THEN
  RAISE EXCEPTION 'Your ExOPITWALL account is suspended.';
 END IF;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_visibility_suspension() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS guard_visibility_suspension ON public.leaderboard_visibility;
CREATE TRIGGER guard_visibility_suspension BEFORE INSERT OR UPDATE ON public.leaderboard_visibility
FOR EACH ROW EXECUTE FUNCTION public.guard_visibility_suspension();

-- Live eligibility check: no deletion or rewriting of existing personal bests.
CREATE OR REPLACE VIEW public.leaderboard_eligible_laps AS
SELECT
  l.user_id,
  vis.public_id AS driver_id,
  btrim(regexp_replace(p.driver_name, '[[:cntrl:]]', ' ', 'g')) AS driver_name,
  l.game,
  t.car_class,
  t.track,
  l.car_class_key,
  l.track_key,
  l.conditions,
  btrim(regexp_replace(l.car, '[[:cntrl:]]', ' ', 'g')) AS car,
  l.lap_ms,
  proof.id IS NOT NULL AS verified,
  proof.platform AS platform
FROM public.leaderboard_laps l
JOIN public.leaderboard_visibility vis ON vis.user_id = l.user_id AND vis.enabled
JOIN public.driver_profiles p ON p.user_id = l.user_id
JOIN public.lap_verification_thresholds t
  ON t.game = l.game AND lower(btrim(t.car_class)) = l.car_class_key
  AND lower(btrim(t.track)) = l.track_key AND t.conditions = l.conditions AND t.enabled
LEFT JOIN public.discord_links link ON link.user_id = l.user_id
LEFT JOIN LATERAL (
  SELECT v.id,v.platform
  FROM public.lap_verification_requests v
  WHERE v.user_id = l.user_id AND v.status = 'approved'
    AND v.game = l.game AND lower(btrim(v.car_class)) = l.car_class_key
    AND lower(btrim(v.track)) = l.track_key AND v.conditions = l.conditions
    AND lower(btrim(v.car)) = lower(btrim(l.car)) AND v.lap_ms = l.lap_ms
    AND v.discord_user_id = link.discord_user_id
    AND coalesce(to_jsonb(p.platforms) ? v.platform,false)
    AND lower(btrim(coalesce(to_jsonb(p.gamertags)->>v.platform,''))) = lower(btrim(v.gamertag))
  ORDER BY v.reviewed_at DESC,v.id
  LIMIT 1
) proof ON true
WHERE NOT public.driver_is_restricted(l.user_id,'leaderboards')
  AND char_length(btrim(regexp_replace(p.driver_name, '[[:cntrl:]]', ' ', 'g'))) BETWEEN 1 AND 40
  AND (
    proof.id IS NOT NULL OR (
      l.lap_ms > t.threshold_ms
      AND NOT EXISTS (
        SELECT 1 FROM public.lap_verification_requests v
        WHERE v.user_id = l.user_id
          AND v.status IN ('awaiting_proof','pending_review','rejected','revoked')
          AND v.game = l.game AND lower(btrim(v.car_class)) = l.car_class_key
          AND lower(btrim(v.track)) = l.track_key AND v.conditions = l.conditions
          AND lower(btrim(v.car)) = lower(btrim(l.car)) AND v.lap_ms = l.lap_ms
      )
    )
  );
REVOKE ALL ON public.leaderboard_eligible_laps FROM PUBLIC, anon, authenticated;

-- Private driver directory, joined to auth.users so accounts without a completed
-- profile also appear. Do not expose email, password, private journal or setups.
CREATE OR REPLACE VIEW public.admin_driver_directory AS
SELECT u.id AS user_id,u.created_at,
  coalesce(nullif(btrim(p.driver_name),''),'Profile not completed') AS driver_name,
  coalesce(to_jsonb(p.platforms),'[]'::jsonb) AS platforms,
  coalesce(to_jsonb(p.gamertags),'{}'::jsonb) AS gamertags,
  p.primary_simulator,
  l.discord_username,
  l.discord_user_id IS NOT NULL AS linked,
  CASE WHEN l.discord_user_id IS NOT NULL AND public.discord_role_verification_eligible(l.discord_user_id) THEN 'Verified'
    WHEN EXISTS (SELECT 1 FROM public.lap_verification_requests v WHERE v.user_id=u.id AND v.status IN ('awaiting_proof','pending_review')) THEN 'Under review'
    ELSE 'Not verified' END AS verification,
  public.driver_is_restricted(u.id,'full') AS suspended,
  EXISTS(SELECT 1 FROM public.driver_restrictions r WHERE r.user_id=u.id AND r.lifted_at IS NULL
    AND (r.expires_at IS NULL OR r.expires_at>now())) AS restricted,
  coalesce(vis.enabled,false) AS leaderboard_opt_in
FROM auth.users u
LEFT JOIN public.driver_profiles p ON p.user_id=u.id
LEFT JOIN public.discord_links l ON l.user_id=u.id
LEFT JOIN public.leaderboard_visibility vis ON vis.user_id=u.id;
REVOKE ALL ON public.admin_driver_directory FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.admin_driver_directory TO service_role;

CREATE OR REPLACE FUNCTION public.admin_list_drivers(p_search text,p_link text,p_verification text,p_account text,p_page integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 WITH rows AS MATERIALIZED(SELECT * FROM public.admin_driver_directory),
 filtered AS MATERIALIZED(
  SELECT * FROM rows r WHERE
  (coalesce(btrim(p_search),'')='' OR strpos(lower(r.driver_name||' '||r.gamertags::text||' '||coalesce(r.discord_username,'')||' '||r.user_id::text),lower(left(btrim(p_search),100)))>0)
  AND (p_link='all' OR (p_link='linked' AND r.linked) OR (p_link='unlinked' AND NOT r.linked))
  AND (p_verification='all' OR p_verification=r.verification)
  AND (p_account='all' OR (p_account='active' AND NOT r.restricted) OR (p_account='restricted' AND r.restricted) OR (p_account='suspended' AND r.suspended))
 ), counts AS (
 SELECT count(*) AS total,count(*) FILTER(WHERE linked) AS linked,count(*) FILTER(WHERE verification='Verified') AS verified,
 count(*) FILTER(WHERE restricted) AS restricted FROM rows
 ), paging AS (
 SELECT count(*) AS matching, least(greatest(1,coalesce(p_page,1)),greatest(1,ceil(count(*)::numeric/30)::integer)) AS page FROM filtered
 ), page_rows AS (
 SELECT user_id,created_at,driver_name,platforms,gamertags,primary_simulator,discord_username,linked,verification,suspended,restricted,leaderboard_opt_in
 FROM filtered ORDER BY lower(driver_name),user_id LIMIT 30 OFFSET (((SELECT page FROM paging)-1)*30)
 )
 SELECT jsonb_build_object('total',counts.total,'linked',counts.linked,'verified',counts.verified,'restricted',counts.restricted,
 'matching',paging.matching,'page',paging.page,'pageSize',30,'rows',coalesce((SELECT jsonb_agg(to_jsonb(pr) ORDER BY lower(pr.driver_name),pr.user_id) FROM page_rows pr),'[]'::jsonb))
 FROM counts,paging;
$$;
REVOKE ALL ON FUNCTION public.admin_list_drivers(text,text,text,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_drivers(text,text,text,text,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_driver_detail(p_user uuid,p_history_page integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 WITH details AS (SELECT * FROM public.admin_driver_directory WHERE user_id=p_user),
 history AS MATERIALIZED (
 SELECT reference,game,track,car_class,car,conditions,lap_time,platform,gamertag,status,created_at,reviewed_at,decision_reason
 FROM public.lap_verification_requests WHERE user_id=p_user
 ), paging AS (
 SELECT count(*) AS total,least(greatest(1,coalesce(p_history_page,1)),greatest(1,ceil(count(*)::numeric/20)::integer)) AS page FROM history
 ), page_rows AS (
 SELECT * FROM history ORDER BY created_at DESC,reference LIMIT 20 OFFSET (((SELECT page FROM paging)-1)*20)
 )
 SELECT jsonb_build_object('driver',to_jsonb(details),'lapCount',coalesce((
  SELECT CASE WHEN jsonb_typeof(to_jsonb(d.records))='array' THEN jsonb_array_length(to_jsonb(d.records)) ELSE 0 END
  FROM public.driver_data d WHERE d.user_id=p_user AND d.category='personal_bests' LIMIT 1),0),
 'history',coalesce((SELECT jsonb_agg(to_jsonb(h) ORDER BY h.created_at DESC,h.reference) FROM page_rows h),'[]'::jsonb),
 'historyTotal',paging.total,'historyPage',paging.page,'historyPageSize',20,
 'restrictions',coalesce((SELECT jsonb_agg(to_jsonb(r)||jsonb_build_object('active',r.lifted_at IS NULL AND (r.expires_at IS NULL OR r.expires_at>now())) ORDER BY r.issued_at DESC)
 FROM (SELECT id,feature,reason,issued_at,expires_at,issued_by_role,lifted_at,lift_reason FROM public.driver_restrictions WHERE user_id=p_user ORDER BY (lifted_at IS NULL AND (expires_at IS NULL OR expires_at>now())) DESC, issued_at DESC LIMIT 100) r),'[]'::jsonb))
 FROM details,paging;
$$;
REVOKE ALL ON FUNCTION public.admin_driver_detail(uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_driver_detail(uuid,integer) TO service_role;

-- The Edge Function validates the current Discord role hierarchy before using
-- these service-only commands. Serialize staff changes for a given driver.
-- Different feature restrictions can coexist; duplicate active ones are refused.
CREATE OR REPLACE FUNCTION public.admin_add_driver_restrictions(
 p_user uuid,p_features text[],p_duration_minutes integer,p_reason text,p_actor text,p_actor_name text,p_role text
)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE f text; expiration timestamptz; added integer:=0;
BEGIN
 IF p_role NOT IN ('Pitwall Founder','Pitwall Admin') OR p_role IS NULL
 OR p_actor IS NULL OR p_actor_name IS NULL OR char_length(btrim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 500
 OR coalesce(cardinality(p_features),0) NOT BETWEEN 1 AND 4
 OR (p_duration_minutes IS NOT NULL AND p_duration_minutes NOT BETWEEN 1 AND 525600)
 OR EXISTS(SELECT 1 FROM unnest(p_features) v WHERE v IS NULL OR v NOT IN ('leaderboards','verification','avatar','full'))
 THEN RAISE EXCEPTION 'Invalid restriction details.'; END IF;
 PERFORM 1 FROM auth.users WHERE id=p_user FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Driver no longer exists.'; END IF;
 expiration:=CASE WHEN p_duration_minutes IS NULL THEN NULL ELSE now()+make_interval(mins=>p_duration_minutes) END;
 FOR f IN SELECT DISTINCT unnest(p_features) LOOP
  IF EXISTS (SELECT 1 FROM public.driver_restrictions WHERE user_id=p_user AND feature=f AND lifted_at IS NULL AND (expires_at IS NULL OR expires_at>now()))
  THEN RAISE EXCEPTION 'An active restriction already exists for one of the selected features.'; END IF;
  INSERT INTO public.driver_restrictions(user_id,feature,reason,expires_at,issued_by,issued_by_role)
  VALUES(p_user,f,btrim(p_reason),expiration,p_actor,p_role);
  INSERT INTO public.driver_admin_activity(target_user_id,actor_discord_id,actor_name,actor_role,action,feature,reason,expires_at)
  VALUES(p_user,p_actor,p_actor_name,p_role,'restriction_added',f,btrim(p_reason),expiration);
  added:=added+1;
 END LOOP;
 RETURN added;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_add_driver_restrictions(uuid,text[],integer,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_add_driver_restrictions(uuid,text[],integer,text,text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_lift_driver_restriction(
 p_user uuid,p_restriction uuid,p_reason text,p_actor text,p_actor_name text,p_role text
)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE lifted_row public.driver_restrictions;
BEGIN
 IF p_role IS NULL OR p_role NOT IN ('Pitwall Founder','Pitwall Admin') OR p_actor IS NULL OR p_actor_name IS NULL
 OR char_length(btrim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Invalid restriction details.'; END IF;
 PERFORM 1 FROM auth.users WHERE id=p_user FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Driver no longer exists.'; END IF;
 UPDATE public.driver_restrictions SET lifted_at=now(),lifted_by=p_actor,lift_reason=btrim(p_reason)
 WHERE id=p_restriction AND user_id=p_user AND lifted_at IS NULL AND (expires_at IS NULL OR expires_at>now())
 RETURNING * INTO lifted_row;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO public.driver_admin_activity(target_user_id,actor_discord_id,actor_name,actor_role,action,feature,reason,expires_at)
 VALUES(p_user,p_actor,p_actor_name,p_role,'restriction_lifted',lifted_row.feature,btrim(p_reason),lifted_row.expires_at);
 RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_lift_driver_restriction(uuid,uuid,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_lift_driver_restriction(uuid,uuid,text,text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_driver_activity(p_user uuid,p_page integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 WITH events AS MATERIALIZED (
 SELECT a.id,a.occurred_at,a.actor_name,a.actor_role,a.action,a.feature,a.reason,a.expires_at,
 coalesce(nullif(btrim(p.driver_name),''),'Profile unavailable') AS driver_name
 FROM public.driver_admin_activity a LEFT JOIN public.driver_profiles p ON p.user_id=a.target_user_id
 WHERE p_user IS NULL OR a.target_user_id=p_user
 ), paging AS (
 SELECT count(*) AS total,least(greatest(1,coalesce(p_page,1)),greatest(1,ceil(count(*)::numeric/30)::integer)) AS page FROM events
 ), page_rows AS (
 SELECT * FROM events ORDER BY occurred_at DESC,id DESC LIMIT 30 OFFSET (((SELECT page FROM paging)-1)*30)
 )
 SELECT jsonb_build_object('total',paging.total,'page',paging.page,'pageSize',30,
 'rows',coalesce((SELECT jsonb_agg(to_jsonb(pr) ORDER BY pr.occurred_at DESC,pr.id DESC) FROM page_rows pr),'[]'::jsonb))
 FROM paging;
$$;
REVOKE ALL ON FUNCTION public.admin_driver_activity(uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_driver_activity(uuid,integer) TO service_role;

COMMIT;
SELECT true AS driver_management_ready;
