-- Append to the new migration body in a local rollback transaction only.
DO $test$
DECLARE
 uid uuid:=gen_random_uuid(); public_id uuid:=gen_random_uuid();
 circuit text:='platform-fixture-'||gen_random_uuid();
BEGIN
 INSERT INTO auth.users(id,aud,role,is_anonymous) VALUES(uid,'authenticated','authenticated',false);
 INSERT INTO public.driver_profiles(user_id,driver_name) VALUES(uid,'S.Phillips');
 INSERT INTO public.leaderboard_visibility(user_id,public_id,enabled) VALUES(uid,public_id,true);
 INSERT INTO public.lap_verification_thresholds(game,car_class,track,conditions,threshold_ms)
 VALUES('Assetto Corsa Competizione','GT3',circuit,'Dry',1);
 INSERT INTO public.leaderboard_laps(user_id,game,car_class_key,track_key,conditions,record_id,car,lap_ms,reported_platform)
 VALUES(uid,'Assetto Corsa Competizione','gt3',lower(circuit),'Dry','fixture','Fixture car',85000,'PS5');
 ASSERT EXISTS(SELECT 1 FROM public.leaderboard_eligible_laps
  WHERE user_id=uid AND platform='PS5' AND verified_platform IS NULL AND NOT verified);
 UPDATE public.leaderboard_laps SET reported_platform=NULL WHERE user_id=uid;
 ASSERT EXISTS(SELECT 1 FROM public.leaderboard_eligible_laps
  WHERE user_id=uid AND platform IS NULL AND verified_platform IS NULL AND NOT verified);
END;$test$;
ROLLBACK;
