-- Self-reported PB platform is separate from approved verification proof.
-- Apply after the existing leaderboard, driver-management and member-access migrations.
BEGIN;
ALTER TABLE public.leaderboard_laps ADD COLUMN IF NOT EXISTS reported_platform text;
ALTER TABLE public.leaderboard_laps DROP CONSTRAINT IF EXISTS leaderboard_laps_reported_platform_check;
ALTER TABLE public.leaderboard_laps ADD CONSTRAINT leaderboard_laps_reported_platform_check CHECK (reported_platform IS NULL OR reported_platform IN ('PS5','Xbox','PC'));
CREATE OR REPLACE FUNCTION public.refresh_driver_leaderboard_laps(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  is_enabled boolean;
BEGIN
  IF p_user_id IS NULL THEN RETURN; END IF;
  -- Serialize opt-in/out and this driver's projection updates.
  SELECT v.enabled INTO is_enabled FROM public.leaderboard_visibility v
    WHERE v.user_id = p_user_id FOR UPDATE;
  DELETE FROM public.leaderboard_laps WHERE user_id = p_user_id;
  IF is_enabled IS DISTINCT FROM true THEN RETURN; END IF;

  WITH raw AS (
    SELECT e.value AS r
    FROM public.driver_data d
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(to_jsonb(d.records)) = 'array'
        THEN to_jsonb(d.records) ELSE '[]'::jsonb END
    ) AS e(value)
    WHERE d.user_id = p_user_id AND d.category = 'personal_bests'
      AND jsonb_typeof(e.value) = 'object'
  ), parsed AS (
    SELECT
      btrim(r->>'game') AS game,
      lower(btrim(r->>'carClass')) AS car_class_key,
      lower(btrim(r->>'track')) AS track_key,
      r->>'conditions' AS conditions,
      btrim(r->>'id') AS record_id,
      btrim(r->>'car') AS car,
       CASE WHEN r->>'platform' IN ('PS5','Xbox','PC') THEN r->>'platform' END AS reported_platform,
      CASE WHEN (r->>'lap') ~ '^[0-9]{1,3}:[0-5][0-9]\.[0-9]{3}$'
        THEN split_part(r->>'lap',':',1)::integer * 60000
          + split_part(split_part(r->>'lap',':',2),'.',1)::integer * 1000
          + split_part(r->>'lap','.',2)::integer END AS lap_ms,
      CASE WHEN (r->>'milliseconds') ~ '^[0-9]{1,8}$'
        THEN (r->>'milliseconds')::integer END AS stored_ms
    FROM raw
    WHERE jsonb_typeof(r->'id') = 'string'
      AND jsonb_typeof(r->'game') = 'string'
      AND jsonb_typeof(r->'carClass') = 'string'
      AND jsonb_typeof(r->'track') = 'string'
      AND jsonb_typeof(r->'car') = 'string'
      AND jsonb_typeof(r->'conditions') = 'string'
      AND jsonb_typeof(r->'lap') = 'string'
  ), best AS (
    SELECT DISTINCT ON (game,car_class_key,track_key,conditions)
      game,car_class_key,track_key,conditions,record_id,car,lap_ms,reported_platform
    FROM parsed
    WHERE game IN ('Assetto Corsa Competizione','Gran Turismo 7','Le Mans Ultimate','iRacing')
      AND conditions IN ('Dry','Damp','Wet')
      AND char_length(car_class_key) BETWEEN 1 AND 100
      AND char_length(track_key) BETWEEN 1 AND 160
      AND char_length(record_id) BETWEEN 1 AND 128
      AND char_length(car) BETWEEN 1 AND 160
      AND lap_ms BETWEEN 1 AND 59999999 AND lap_ms = stored_ms
    ORDER BY game,car_class_key,track_key,conditions,lap_ms,record_id,car
  )
  INSERT INTO public.leaderboard_laps
    (user_id,game,car_class_key,track_key,conditions,record_id,car,lap_ms,reported_platform)
  SELECT p_user_id,game,car_class_key,track_key,conditions,record_id,car,lap_ms,reported_platform FROM best;
END;
$$;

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
  l.reported_platform AS platform,
   proof.platform AS verified_platform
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
        'driverId',r.driver_id,'name',r.driver_name,'platform',r.platform,'verifiedPlatform',r.verified_platform,'car',r.car,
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

CREATE OR REPLACE FUNCTION public.get_public_leaderboard_driver(p_driver_id uuid,p_page integer DEFAULT 1)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  WITH own_laps AS MATERIALIZED (
    SELECT e.driver_id,e.driver_name,e.game,e.car_class,e.track,e.conditions,e.car,e.lap_ms,e.verified,e.platform,e.verified_platform
    FROM public.leaderboard_eligible_laps e WHERE e.driver_id = p_driver_id AND public.exo_member_profiles_allowed()
  ), info AS (
    SELECT count(*) AS total,min(driver_name) AS driver_name,
      least(greatest(1,least(100000,coalesce(p_page,1))),greatest(1,ceil(count(*)::numeric / 30)::integer)) AS page
    FROM own_laps
  ), page_rows AS (
    SELECT game,car_class,track,conditions,car,lap_ms,verified,platform,verified_platform AS "verifiedPlatform" FROM own_laps
    ORDER BY game,car_class,track,conditions,lap_ms
    LIMIT 30 OFFSET (((SELECT page FROM info)-1)*30)
  )
  SELECT CASE WHEN info.total = 0 THEN NULL ELSE jsonb_build_object(
    'driverId',p_driver_id,'name',info.driver_name,'total',info.total,'page',info.page,'pageSize',30,
    'laps',coalesce((SELECT jsonb_agg(to_jsonb(pr) ORDER BY pr.game,pr.car_class,pr.track,pr.conditions,pr.lap_ms) FROM page_rows pr),'[]'::jsonb)
  ) END FROM info;
$$;

COMMIT;
