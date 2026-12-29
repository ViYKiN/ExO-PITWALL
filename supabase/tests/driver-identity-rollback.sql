-- Run after migration body in a local rollback transaction only.
DO $test$
DECLARE uid uuid:=gen_random_uuid(); ticket uuid:=gen_random_uuid();
BEGIN
 INSERT INTO auth.users(id,aud,role,is_anonymous) VALUES(uid,'authenticated','authenticated',false);
 PERFORM set_config('request.jwt.claim.sub',uid::text,true);
 INSERT INTO public.driver_profiles(user_id,driver_name,platforms,gamertags)
 VALUES(uid,'S.Phillips',ARRAY['PS5'],'{"PS5":"SeanRacer"}'::jsonb);
 ASSERT public.exo_valid_driver_name('S.Phillips');
 ASSERT NOT public.exo_valid_driver_name('Sean Phillips');
 ASSERT public.exo_my_identity_status() IS FALSE;
 BEGIN
  PERFORM public.publish_my_member_profile('driver_name',true);
  RAISE EXCEPTION 'Unconfirmed identity published';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Unconfirmed identity published' THEN RAISE; END IF;
 END;
 ASSERT public.exo_confirm_identity() IS TRUE;
 ASSERT public.exo_my_identity_status() IS TRUE;
 ASSERT (SELECT count(*) FROM public.driver_identity_audit WHERE user_id=uid)=1;
 -- Exercise a direct update with the same database role used by normal members.
 BEGIN
  PERFORM set_config('role','authenticated',true);
  IF current_user<>'authenticated' THEN RAISE EXCEPTION 'Member role simulation failed'; END IF;
  UPDATE public.driver_profiles SET driver_name='T.Phillips',gamertags='{"PS5":"ChangedTag"}'::jsonb WHERE user_id=uid;
  IF FOUND THEN RAISE EXCEPTION 'Normal member changed a locked identity'; END IF;
  RAISE EXCEPTION 'Member update blocked by row security';
 EXCEPTION WHEN OTHERS THEN
  IF SQLERRM IN ('Normal member changed a locked identity','Member role simulation failed') THEN RAISE; END IF;
  IF SQLERRM NOT IN ('Member update blocked by row security','Confirmed identity is locked. Contact support.') AND SQLSTATE<>'42501' THEN RAISE; END IF;
 END;
 ASSERT current_user='postgres';
 ASSERT (SELECT driver_name FROM public.driver_profiles WHERE user_id=uid)='S.Phillips';
 ASSERT (SELECT gamertags->>'PS5' FROM public.driver_profiles WHERE user_id=uid)='SeanRacer';
 ASSERT NOT has_function_privilege('authenticated','public.exo_staff_change_identity(uuid,text,text,uuid,text,text,text[],jsonb)','EXECUTE');
 ASSERT NOT has_function_privilege('authenticated','public.exo_admin_identity_history(uuid)','EXECUTE');
 BEGIN
  PERFORM public.exo_staff_change_identity(uid,'Staff','Pitwall Staff',ticket,'Wrong role request','T.Phillips',ARRAY['PS5'],'{"PS5":"SeanRacer"}'::jsonb);
  RAISE EXCEPTION 'Ordinary staff changed identity';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Ordinary staff changed identity' THEN RAISE; END IF;
 END;
 BEGIN
  PERFORM public.exo_staff_change_identity(uid,'Founder','Pitwall Founder',ticket,'Missing ticket request','T.Phillips',ARRAY['PS5'],'{"PS5":"SeanRacer"}'::jsonb);
  RAISE EXCEPTION 'Missing ticket accepted';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Missing ticket accepted' THEN RAISE; END IF;
 END;
 BEGIN
  UPDATE public.driver_profiles SET driver_name='T.Phillips' WHERE user_id=uid;
  RAISE EXCEPTION 'Identity changed without staff';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Identity changed without staff' THEN RAISE; END IF;
 END;
 BEGIN
  DELETE FROM public.driver_profiles WHERE user_id=uid;
  RAISE EXCEPTION 'Identity deleted without staff';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Identity deleted without staff' THEN RAISE; END IF;
 END;
 ASSERT EXISTS(SELECT 1 FROM public.driver_profiles WHERE user_id=uid);
 INSERT INTO public.identity_support_tickets(user_id,reference,ready) VALUES(uid,ticket,true);
 UPDATE public.identity_support_tickets SET thread_id='123456789012345678',discord_user_id='123456789012345679' WHERE user_id=uid;
 PERFORM public.claim_private_ticket_access_checks();
 ASSERT EXISTS(SELECT 1 FROM public.private_ticket_access_checks WHERE thread_id='123456789012345678' AND kind='support' AND NOT closed);
 ASSERT public.exo_staff_change_identity(uid,'Founder','Pitwall Founder',ticket,'Private ticket reviewed','T.Phillips',ARRAY['PS5'],'{"PS5":"SeanRacer"}'::jsonb);
 ASSERT public.exo_my_identity_status() IS TRUE;
 ASSERT (SELECT driver_name FROM public.driver_profiles WHERE user_id=uid)='T.Phillips';
 ASSERT (SELECT count(*) FROM public.driver_identity_audit WHERE user_id=uid)=2;
 ASSERT jsonb_array_length(public.exo_admin_identity_history(uid))=2;
 ASSERT (SELECT used_at IS NOT NULL FROM public.identity_support_tickets WHERE user_id=uid);
 BEGIN
  PERFORM public.exo_staff_change_identity(uid,'Founder','Pitwall Founder',ticket,'Replayed ticket request','R.Phillips',ARRAY['PS5'],'{"PS5":"SeanRacer"}'::jsonb);
  RAISE EXCEPTION 'Used ticket accepted';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Used ticket accepted' THEN RAISE; END IF;
 END;
END;$test$;
ROLLBACK;
