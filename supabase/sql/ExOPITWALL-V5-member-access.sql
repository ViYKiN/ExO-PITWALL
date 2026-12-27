-- ExOPITWALL V5: community features require a registered, signed-in account.
-- Existing opt-in preferences, leaderboard ranks, lap records and staff roles
-- are preserved. No member data is accessible to the anonymous API role.
BEGIN;

-- Reuse the registered-member and suspension checks from the member-profile
-- migration. The browser can only ask about its own access.
CREATE OR REPLACE FUNCTION public.get_my_member_access()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 SELECT public.exo_member_profiles_allowed();
$$;
REVOKE ALL ON FUNCTION public.get_my_member_access() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_member_access() TO authenticated;

-- No direct member or guest access to the underlying leaderboard projection.
REVOKE ALL ON public.leaderboard_eligible_laps FROM PUBLIC,anon,authenticated;
REVOKE ALL ON public.leaderboard_laps FROM PUBLIC,anon,authenticated;
REVOKE ALL ON public.leaderboard_visibility FROM PUBLIC,anon,authenticated;

-- Preserve the existing ranking algorithm while adding a server-side access
-- check before reading even counts or benchmark selection details.
CREATE OR REPLACE FUNCTION public.get_lap_leaderboard(
  p_game text, p_car_class text, p_track text, p_conditions text,
  p_page integer DEFAULT 1, p_search text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  threshold integer;
  page_size constant integer := 40;
  requested_page integer := greatest(1,least(100000,coalesce(p_page,1)));
  term text := lower(left(btrim(coalesce(p_search,'')),100));
  result jsonb;
BEGIN
  IF NOT public.exo_member_profiles_allowed() THEN
    RAISE EXCEPTION 'Registered member access required.';
  END IF;
  SELECT t.threshold_ms INTO threshold
  FROM public.lap_verification_thresholds t
  WHERE t.game = p_game AND lower(btrim(t.car_class)) = lower(btrim(p_car_class))
    AND lower(btrim(t.track)) = lower(btrim(p_track)) AND t.conditions = p_conditions AND t.enabled;
  IF threshold IS NULL THEN
    RETURN jsonb_build_object('configured',false,'thresholdMs',NULL,'total',0,'matching',0,
      'page',1,'pageSize',page_size,'rows','[]'::jsonb,'me',NULL,'rivals','[]'::jsonb);
  END IF;

  WITH ranked AS MATERIALIZED (
    SELECT e.*,
      rank() OVER (ORDER BY e.lap_ms) AS position,
      row_number() OVER (ORDER BY e.lap_ms,e.driver_id) AS row_no,
      e.lap_ms - min(e.lap_ms) OVER () AS gap_ms
    FROM public.leaderboard_eligible_laps e
    WHERE e.game = p_game AND e.car_class_key = lower(btrim(p_car_class))
      AND e.track_key = lower(btrim(p_track)) AND e.conditions = p_conditions
  ), public_rows AS MATERIALIZED (
    SELECT r.row_no, r.user_id,
      jsonb_build_object(
        'driverId',r.driver_id,'name',r.driver_name,'platform',r.platform,'car',r.car,
        'lapMs',r.lap_ms,'verified',r.verified,'position',r.position,'gapMs',r.gap_ms,
        'isMe',coalesce(r.user_id = auth.uid(),false)
      ) AS item,
      strpos(lower(r.driver_name||' '||r.car||' '||coalesce(r.platform,'')),term) > 0 OR term = '' AS matches
    FROM ranked r
  ), mine AS (
    SELECT row_no,item FROM public_rows WHERE user_id = auth.uid()
  ), counts AS (
    SELECT count(*) AS total, count(*) FILTER (WHERE matches) AS matching,
      least(requested_page,greatest(1,ceil((count(*) FILTER (WHERE matches))::numeric / page_size)::integer)) AS page
    FROM public_rows
  ), page_rows AS (
    SELECT row_no,item FROM public_rows WHERE matches ORDER BY row_no
      LIMIT page_size OFFSET (((SELECT page FROM counts)-1)*page_size)
  )
  SELECT jsonb_build_object(
    'configured',true,'thresholdMs',threshold,'total',counts.total,'matching',counts.matching,
    'page',counts.page,'pageSize',page_size,
    'rows',coalesce((SELECT jsonb_agg(item ORDER BY row_no) FROM page_rows),'[]'::jsonb),
    'me',(SELECT item FROM mine),
    'rivals',coalesce((
      SELECT jsonb_agg(p.item ORDER BY p.row_no) FROM public_rows p, mine m
      WHERE p.row_no IN (m.row_no-1,m.row_no+1)
    ),'[]'::jsonb)
  ) INTO result FROM counts;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.get_lap_leaderboard(text,text,text,text,integer,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_lap_leaderboard(text,text,text,text,integer,text) TO authenticated;

-- Individual leaderboard detail and the member directory were already
-- protected by the preceding member-profile migration. Reassert permissions.
REVOKE ALL ON FUNCTION public.get_public_leaderboard_driver(uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_leaderboard_driver(uuid,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.list_member_driver_profiles(text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.list_member_driver_profiles(text,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.get_member_driver_profile(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_member_driver_profile(uuid) TO authenticated;

COMMIT;
SELECT true AS member_access_ready;
