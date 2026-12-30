-- Public Pace Rating badge for published profiles with leaderboard sharing enabled.
-- Install with the approved benchmark dataset; no direct member table access.
BEGIN;
CREATE TABLE IF NOT EXISTS public.exo_pace_badge_benchmarks(class_key text NOT NULL,track_key text NOT NULL,condition text NOT NULL,lap_ms integer NOT NULL CHECK(lap_ms>0),PRIMARY KEY(class_key,track_key,condition));
ALTER TABLE public.exo_pace_badge_benchmarks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.exo_pace_badge_benchmarks FROM PUBLIC,anon,authenticated;
INSERT INTO public.exo_pace_badge_benchmarks(class_key,track_key,condition,lap_ms)
SELECT lower(btrim(cls.key)),lower(btrim(track.key)),'Dry',track.value::integer
FROM jsonb_each('{"GT3":{"Barcelona":102642,"Brands Hatch":82335,"COTA":124539,"Donington Park":85707,"Hungaroring":102452,"Imola":99965,"Indianapolis":94740,"Kyalami":99765,"Laguna Seca":81549,"Misano":92735,"Monza":106257,"Mount Panorama":119815,"Nürburgring GP":112750,"Nürburgring 24H":484272,"Oulton Park":92005,"Paul Ricard":112455,"Red Bull Ring":87156,"Silverstone":116692,"Snetterton":104842,"Spa-Francorchamps":135372,"Suzuka":119042,"Valencia":89690,"Watkins Glen":102707,"Zandvoort":94487,"Zolder":86850},"GT2":{"Barcelona":104425,"COTA":126669,"Kyalami":101892,"Misano":93967,"Monza":106410,"Nürburgring 24H":499817,"Paul Ricard":114335,"Red Bull Ring":87805,"Spa-Francorchamps":137660,"Suzuka":121177,"Watkins Glen":104315,"Zolder":90565},"GT4":{"Barcelona":112605,"Brands Hatch":90390,"COTA":139650,"Donington Park":94255,"Hungaroring":112125,"Imola":110275,"Indianapolis":103165,"Kyalami":112042,"Laguna Seca":89097,"Misano":101910,"Monza":115377,"Mount Panorama":131046,"Nürburgring 24H":536895,"Oulton Park":101397,"Paul Ricard":122705,"Red Bull Ring":95320,"Silverstone":129085,"Snetterton":115584,"Spa-Francorchamps":149567,"Suzuka":136025,"Valencia":98262,"Zandvoort":103337,"Zolder":95670},"Porsche Cup":{"Laguna Seca":90180,"Nürburgring 24H":501918,"Oulton Park":95827,"Suzuka":120100,"Watkins Glen":104238},"Super Trofeo":{"Barcelona":108936,"COTA":128725,"Kyalami":102890,"Misano":94985,"Monza":108380,"Nürburgring 24H":505817,"Red Bull Ring":90037,"Spa-Francorchamps":146832},"Ferrari Challenge":{"Barcelona":112995,"Kyalami":102915,"Misano":96752,"Monza":112047,"Nürburgring 24H":509627,"Paul Ricard":119695,"Red Bull Ring":90032,"Suzuka":128282,"Watkins Glen":111760},"TCX":{"Nürburgring 24H":510372,"Watkins Glen":122890}}'::jsonb) cls CROSS JOIN LATERAL jsonb_each_text(cls.value) track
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
