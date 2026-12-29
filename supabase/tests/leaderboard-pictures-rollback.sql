-- Local Supabase only. Append to the migration in place of its COMMIT.
DO $test$
DECLARE
  viewer uuid := gen_random_uuid();
  subject uuid := gen_random_uuid();
  handle uuid := gen_random_uuid();
  circuit text := 'fixture-' || handle;
  sim text := 'Assetto Corsa Competizione';
BEGIN
  IF EXISTS (SELECT FROM pg_trigger WHERE tgrelid='auth.users'::regclass AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'Unexpected auth triggers';
  END IF;
  ASSERT NOT has_function_privilege('anon','public.exo_leaderboard_pictures(uuid[])','EXECUTE');
  ASSERT has_function_privilege('authenticated','public.exo_leaderboard_pictures(uuid[])','EXECUTE');
  BEGIN
    PERFORM public.exo_leaderboard_pictures(ARRAY[handle]);
    RAISE EXCEPTION 'Guest admitted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Registered member access required.' THEN RAISE; END IF;
  END;
  INSERT INTO auth.users(id,aud,role,is_anonymous) VALUES
    (viewer,'authenticated','authenticated',false),(subject,'authenticated','authenticated',false);
  PERFORM set_config('request.jwt.claim.sub',viewer::text,true);
  INSERT INTO public.driver_profiles(user_id,driver_name) VALUES(subject,'Fixture Driver');
  INSERT INTO public.leaderboard_visibility(user_id,public_id,enabled) VALUES(subject,handle,true);
  INSERT INTO public.lap_verification_thresholds(game,car_class,track,conditions,threshold_ms)
    VALUES(sim,'GT3',circuit,'Dry',1);
  INSERT INTO public.leaderboard_laps(user_id,game,car_class_key,track_key,conditions,record_id,car,lap_ms)
    VALUES(subject,sim,'gt3',circuit,'Dry','fixture','Fixture',2);
  INSERT INTO public.member_profile_pictures(user_id,image,fingerprint) VALUES(subject,'fixture','fixture');
  ASSERT public.exo_leaderboard_pictures(ARRAY[handle])='{}'::jsonb;
  INSERT INTO public.member_driver_profiles(user_id,display_mode,display_name)
    VALUES(subject,'PS5','Fixture Driver');
  ASSERT public.exo_leaderboard_pictures(ARRAY[handle])='{}'::jsonb;
  UPDATE public.member_driver_profiles SET display_mode='driver_name' WHERE user_id=subject;
  ASSERT public.exo_leaderboard_pictures(ARRAY[handle,subject])=jsonb_build_object(handle::text,'fixture');
  UPDATE public.leaderboard_visibility SET enabled=false WHERE user_id=subject;
  ASSERT public.exo_leaderboard_pictures(ARRAY[handle])='{}'::jsonb;
  UPDATE public.leaderboard_visibility SET enabled=true WHERE user_id=subject;
  INSERT INTO public.driver_restrictions(user_id,feature,reason,issued_by,issued_by_role)
    VALUES(subject,'full','fixture','fixture','Pitwall Admin');
  ASSERT public.exo_leaderboard_pictures(ARRAY[handle])='{}'::jsonb;
END;
$test$;
ROLLBACK;
