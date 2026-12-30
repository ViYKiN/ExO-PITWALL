-- Append to the migration body in a local transaction; final ROLLBACK is required.
DO $test$
DECLARE member_id uuid:=gen_random_uuid(); standard_id uuid:=gen_random_uuid(); bank jsonb;
BEGIN
 ASSERT (SELECT count(*) FROM public.race_coach_topics)=36;
 ASSERT (SELECT count(*) FROM public.race_coach_contexts)=10;
 ASSERT NOT has_table_privilege('authenticated','public.race_coach_topics','SELECT');
 ASSERT NOT has_table_privilege('authenticated','public.race_coach_reports','SELECT');
 ASSERT NOT has_function_privilege('anon','public.exo_race_coach_bank()','EXECUTE');
 INSERT INTO auth.users(id,aud,role,is_anonymous) VALUES(member_id,'authenticated','authenticated',false),(standard_id,'authenticated','authenticated',false);
 PERFORM set_config('request.jwt.claim.sub',standard_id::text,true);
 BEGIN
  PERFORM public.exo_race_coach_bank();
  RAISE EXCEPTION 'Standard member read coach bank';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 ASSERT (SELECT count(*) FROM public.race_coach_reports)=0;
 INSERT INTO public.exo_driver_pro_entitlements(user_id,source) VALUES(member_id,'complimentary');
 PERFORM set_config('request.jwt.claim.sub',member_id::text,true);
 bank:=public.exo_race_coach_bank();
 ASSERT jsonb_array_length(bank->'topics')*jsonb_array_length(bank->'contexts')=360;
 ASSERT public.exo_race_coach_report('unanswered','How do I handle a new racing situation?',NULL,'') IS NOT NULL;
 ASSERT (SELECT count(*) FROM public.race_coach_reports WHERE user_id=member_id)=1;
END;$test$;
ROLLBACK;
