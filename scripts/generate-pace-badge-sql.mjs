import {readFileSync,writeFileSync} from 'node:fs'
const data=JSON.parse(readFileSync(new URL('../src/communityBenchmarks.json',import.meta.url),'utf8')).benchmarks
const json=JSON.stringify(data).replaceAll("'","''")
const sql=`-- Public Pace Rating badge for published profiles with leaderboard sharing enabled.
-- Install with the approved benchmark dataset; no direct member table access.
BEGIN;
CREATE TABLE IF NOT EXISTS public.exo_pace_badge_benchmarks(class_key text NOT NULL,track_key text NOT NULL,condition text NOT NULL,lap_ms integer NOT NULL CHECK(lap_ms>0),PRIMARY KEY(class_key,track_key,condition));
ALTER TABLE public.exo_pace_badge_benchmarks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.exo_pace_badge_benchmarks FROM PUBLIC,anon,authenticated;
INSERT INTO public.exo_pace_badge_benchmarks(class_key,track_key,condition,lap_ms)
SELECT lower(btrim(cls.key)),lower(btrim(track.key)),'Dry',track.value::integer
FROM jsonb_each('${json}'::jsonb) cls CROSS JOIN LATERAL jsonb_each_text(cls.value) track
ON CONFLICT(class_key,track_key,condition) DO UPDATE SET lap_ms=excluded.lap_ms;
CREATE OR REPLACE FUNCTION public.exo_public_pace_badge(p_public_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE target_id uuid; mean_ratio numeric; rated_count integer;
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.' USING ERRCODE='42501'; END IF;
 SELECT p.user_id INTO target_id FROM public.member_driver_profiles p
 JOIN public.leaderboard_visibility v ON v.user_id=p.user_id AND v.enabled
 WHERE p.public_id=p_public_id AND NOT public.driver_is_restricted(p.user_id,'full');
 IF target_id IS NULL THEN RETURN NULL; END IF;
 SELECT count(*),avg(l.lap_ms::numeric/b.lap_ms) INTO rated_count,mean_ratio
 FROM public.leaderboard_laps l JOIN public.exo_pace_badge_benchmarks b
 ON b.class_key=CASE WHEN l.car_class_key='cup' THEN
  CASE WHEN lower(l.car) LIKE '%porsche%cup%' THEN 'porsche cup'
       WHEN lower(l.car) LIKE '%super trofeo%' THEN 'super trofeo'
       WHEN lower(l.car) LIKE '%ferrari%challenge%' THEN 'ferrari challenge' ELSE '' END
  ELSE l.car_class_key END
 AND b.track_key=l.track_key AND b.condition=l.conditions
 WHERE l.user_id=target_id AND l.game='Assetto Corsa Competizione';
 RETURN jsonb_build_object('label',CASE WHEN rated_count=0 THEN 'Unrated'
  WHEN mean_ratio<=1.0075 THEN 'ALIEN' WHEN mean_ratio<=1.015 THEN 'PLATINUM'
  WHEN mean_ratio<=1.03 THEN 'GOLD' WHEN mean_ratio<=1.05 THEN 'SILVER' ELSE 'BRONZE' END,
  'count',rated_count);
END;$$;
REVOKE ALL ON FUNCTION public.exo_public_pace_badge(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_public_pace_badge(uuid) TO authenticated;
COMMIT;
`
writeFileSync(new URL('../supabase/sql/ExOPITWALL-V5-public-pace-badge.sql',import.meta.url),sql)
