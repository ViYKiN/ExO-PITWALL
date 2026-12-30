-- Execute after the migration body inside one local transaction; ends with ROLLBACK.
DO $test$
DECLARE viewer uuid:=gen_random_uuid(); driver uuid:=gen_random_uuid(); public_id uuid:=gen_random_uuid(); badge jsonb;
BEGIN
 ASSERT (SELECT count(*) FROM public.exo_pace_badge_benchmarks)=84;
 ASSERT NOT has_table_privilege('authenticated','public.exo_pace_badge_benchmarks','SELECT');
 ASSERT NOT has_function_privilege('anon','public.exo_public_pace_badge(uuid)','EXECUTE');
 INSERT INTO auth.users(id,aud,role,is_anonymous) VALUES(viewer,'authenticated','authenticated',false),(driver,'authenticated','authenticated',false);
 INSERT INTO public.member_driver_profiles(user_id,public_id,display_mode,display_name,nationality,platforms,primary_simulator,acknowledged_at,updated_at)
 VALUES(driver,public_id,'driver_name','T.Driver','GB','["PS5"]'::jsonb,'Assetto Corsa Competizione',now(),now());
 INSERT INTO public.leaderboard_visibility(user_id,public_id,enabled,updated_at) VALUES(driver,gen_random_uuid(),false,now());
 INSERT INTO public.leaderboard_laps(user_id,game,car_class_key,track_key,conditions,record_id,car,lap_ms)
 VALUES(driver,'Assetto Corsa Competizione','gt3','monza','Dry','test-lap','BMW M4 GT3',107000);
 PERFORM set_config('request.jwt.claim.sub',viewer::text,true);
 ASSERT public.exo_public_pace_badge(public_id) IS NULL;
 UPDATE public.leaderboard_visibility SET enabled=true WHERE user_id=driver;
 badge:=public.exo_public_pace_badge(public_id);
 ASSERT badge->>'label'='ALIEN' AND (badge->>'count')::integer=1;
 PERFORM set_config('request.jwt.claim.sub','',true);
 BEGIN
  PERFORM public.exo_public_pace_badge(public_id);
  RAISE EXCEPTION 'Anonymous badge access succeeded';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END;$test$;
ROLLBACK;
