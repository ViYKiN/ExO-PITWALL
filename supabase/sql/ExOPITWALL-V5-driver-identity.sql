-- Phase 4 identity migration. Test locally before any separate production approval.
BEGIN;
CREATE TABLE public.driver_identity_confirmations (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 confirmed_at timestamptz NOT NULL DEFAULT now(),
 driver_name text NOT NULL,
 gamertags jsonb NOT NULL,
 platforms jsonb NOT NULL
);
ALTER TABLE public.driver_identity_confirmations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.driver_identity_confirmations FROM PUBLIC,anon,authenticated;
CREATE TABLE public.driver_identity_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 changed_at timestamptz NOT NULL DEFAULT now(),
 actor text NOT NULL,
 support_ticket text,
 reason text,
 action text NOT NULL,
 previous_identity jsonb,
 new_identity jsonb
);
ALTER TABLE public.driver_identity_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.driver_identity_audit FROM PUBLIC,anon,authenticated;
CREATE TABLE public.identity_support_tickets (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 reference uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 discord_user_id text,
 thread_id text,
 ready boolean NOT NULL DEFAULT false,
 used_at timestamptz,
 lease_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.identity_support_tickets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.identity_support_tickets FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.identity_support_tickets TO service_role;
CREATE OR REPLACE FUNCTION public.claim_identity_support(p_user uuid)
RETURNS SETOF public.identity_support_tickets LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM auth.users WHERE id=p_user FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.driver_identity_confirmations WHERE user_id=p_user)
 THEN RAISE EXCEPTION 'Confirmed identity required.'; END IF;
 INSERT INTO public.identity_support_tickets(user_id) VALUES(p_user) ON CONFLICT DO NOTHING;
 UPDATE public.identity_support_tickets SET reference=gen_random_uuid(),thread_id=NULL,discord_user_id=NULL,ready=false,used_at=NULL
 WHERE user_id=p_user AND used_at IS NOT NULL;
 RETURN QUERY UPDATE public.identity_support_tickets t SET lease_until=now()+interval '3 minutes'
 WHERE t.user_id=p_user AND (t.lease_until IS NULL OR t.lease_until<=now()) RETURNING t.*;
END; $$;
REVOKE ALL ON FUNCTION public.claim_identity_support(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_identity_support(uuid) TO service_role;
CREATE TABLE public.identity_change_authorizations (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 transaction_id bigint NOT NULL
);
ALTER TABLE public.identity_change_authorizations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.identity_change_authorizations FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.exo_valid_driver_name(value text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT coalesce(value ~ '^[[:alpha:]][.][[:alpha:]][[:alpha:] ''-]{1,38}$',false)

$$;
-- The pattern enforces first initial and surname. Case style is not treated as identity proof.
CREATE OR REPLACE FUNCTION public.exo_lock_identity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.driver_identity_confirmations WHERE user_id=coalesce(NEW.user_id,OLD.user_id))
 AND NOT EXISTS(SELECT 1 FROM public.identity_change_authorizations
                WHERE user_id=coalesce(NEW.user_id,OLD.user_id) AND transaction_id=txid_current())
 AND (TG_OP IN ('INSERT','DELETE') OR NEW.driver_name IS DISTINCT FROM OLD.driver_name
      OR NEW.gamertags IS DISTINCT FROM OLD.gamertags OR NEW.platforms IS DISTINCT FROM OLD.platforms) THEN
  RAISE EXCEPTION 'Confirmed identity is locked. Contact support.';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER exo_driver_identity_lock BEFORE INSERT OR UPDATE OR DELETE ON public.driver_profiles
FOR EACH ROW EXECUTE FUNCTION public.exo_lock_identity();
CREATE OR REPLACE FUNCTION public.exo_my_identity_status() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.driver_identity_confirmations WHERE user_id=auth.uid())
$$;
REVOKE ALL ON FUNCTION public.exo_my_identity_status() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_my_identity_status() TO authenticated;
CREATE OR REPLACE FUNCTION public.exo_confirm_identity() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); p public.driver_profiles; platform text;
BEGIN
 IF me IS NULL OR NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 PERFORM 1 FROM auth.users WHERE id=me FOR UPDATE;
 SELECT * INTO p FROM public.driver_profiles WHERE user_id=me FOR UPDATE;
 IF NOT FOUND OR NOT public.exo_valid_driver_name(btrim(p.driver_name)) THEN
  RAISE EXCEPTION 'Enter a first initial and surname, for example S.Phillips.';
 END IF;
 FOR platform IN SELECT jsonb_array_elements_text(to_jsonb(p.platforms)) LOOP
  IF platform NOT IN ('PS5','Xbox','PC') OR char_length(btrim(coalesce(to_jsonb(p.gamertags)->>platform,''))) NOT BETWEEN 2 AND 80 THEN
   RAISE EXCEPTION 'Each selected platform needs a gamertag.';
  END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM public.driver_identity_confirmations WHERE user_id=me) THEN RETURN true; END IF;
 INSERT INTO public.driver_identity_confirmations(user_id,driver_name,gamertags,platforms)
 VALUES(me,btrim(p.driver_name),to_jsonb(p.gamertags),to_jsonb(p.platforms));
 INSERT INTO public.driver_identity_audit(user_id,actor,action,new_identity)
 VALUES(me,me::text,'member_confirmation',jsonb_build_object('driver_name',p.driver_name,'gamertags',p.gamertags,'platforms',p.platforms));
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.exo_confirm_identity() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_confirm_identity() TO authenticated;
-- Trusted staff operation. The caller supplies a support ticket and staff identity.
CREATE OR REPLACE FUNCTION public.exo_staff_change_identity(
 p_user uuid,p_actor text,p_role text,p_ticket uuid,p_reason text,
 p_name text,p_platforms text[],p_gamertags jsonb
)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE prior public.driver_identity_confirmations; profile public.driver_profiles; choice text;
BEGIN
 IF p_role NOT IN ('Pitwall Founder','Pitwall Admin') OR char_length(btrim(coalesce(p_actor,'')))<2
 OR char_length(btrim(coalesce(p_reason,''))) NOT BETWEEN 5 AND 500
 OR NOT public.exo_valid_driver_name(btrim(p_name))
 OR p_gamertags IS NULL OR jsonb_typeof(p_gamertags)<>'object'
 OR p_platforms IS NULL OR EXISTS(SELECT 1 FROM unnest(p_platforms) x WHERE x NOT IN ('PS5','Xbox','PC'))
 THEN RAISE EXCEPTION 'Valid identity, staff role and reason required.'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.identity_support_tickets
               WHERE user_id=p_user AND reference=p_ticket AND ready AND used_at IS NULL)
 THEN RAISE EXCEPTION 'Ready private support ticket required.'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(p_platforms) platform
           WHERE char_length(btrim(coalesce(p_gamertags->>platform,''))) NOT BETWEEN 2 AND 80)
 THEN RAISE EXCEPTION 'Each selected platform needs a gamertag.'; END IF;
 PERFORM 1 FROM auth.users WHERE id=p_user FOR UPDATE;
 SELECT * INTO prior FROM public.driver_identity_confirmations WHERE user_id=p_user FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Identity is not confirmed.'; END IF;
 SELECT * INTO profile FROM public.driver_profiles WHERE user_id=p_user FOR UPDATE;
 INSERT INTO public.identity_change_authorizations(user_id,transaction_id) VALUES(p_user,txid_current())
 ON CONFLICT(user_id) DO UPDATE SET transaction_id=excluded.transaction_id;
 UPDATE public.driver_profiles SET driver_name=btrim(p_name),platforms=p_platforms,gamertags=p_gamertags WHERE user_id=p_user;
 DELETE FROM public.identity_change_authorizations WHERE user_id=p_user;
 UPDATE public.driver_identity_confirmations SET driver_name=btrim(p_name),platforms=to_jsonb(p_platforms),gamertags=p_gamertags
 WHERE user_id=p_user;
 SELECT display_mode INTO choice FROM public.member_driver_profiles WHERE user_id=p_user;
 IF choice IS NOT NULL THEN
  UPDATE public.member_driver_profiles
  SET display_mode=CASE WHEN choice=ANY(p_platforms) THEN choice ELSE 'driver_name' END,
      display_name=CASE WHEN choice=ANY(p_platforms) THEN p_gamertags->>choice ELSE btrim(p_name) END,
      platforms=to_jsonb(p_platforms),updated_at=now() WHERE user_id=p_user;
 END IF;
 INSERT INTO public.driver_identity_audit(user_id,actor,support_ticket,reason,action,previous_identity,new_identity)
 VALUES(p_user,p_actor,p_ticket::text,btrim(p_reason),'staff_change',
 jsonb_build_object('driver_name',prior.driver_name,'gamertags',prior.gamertags,'platforms',prior.platforms),
 jsonb_build_object('driver_name',btrim(p_name),'gamertags',p_gamertags,'platforms',p_platforms));
 UPDATE public.identity_support_tickets SET used_at=now() WHERE user_id=p_user AND reference=p_ticket;
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.exo_staff_change_identity(uuid,text,text,uuid,text,text,text[],jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_staff_change_identity(uuid,text,text,uuid,text,text,text[],jsonb) TO service_role;
CREATE OR REPLACE FUNCTION public.exo_admin_identity_history(p_user uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object(
  'changed_at',changed_at,'actor',actor,'action',action,
  'support_ticket',support_ticket,'reason',reason
 ) ORDER BY changed_at DESC),'[]'::jsonb)
 FROM (SELECT changed_at,actor,action,support_ticket,reason
       FROM public.driver_identity_audit WHERE user_id=p_user ORDER BY changed_at DESC LIMIT 20) events
$$;
REVOKE ALL ON FUNCTION public.exo_admin_identity_history(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_admin_identity_history(uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.publish_my_member_profile(p_display_mode text,p_acknowledged boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE me uuid:=auth.uid(); saved public.driver_profiles; display text;
 platform_list jsonb; nation text; sim text; result jsonb;
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 IF NOT public.exo_my_identity_status() THEN RAISE EXCEPTION 'Confirm your driver identity before publishing.'; END IF;
 IF p_acknowledged IS DISTINCT FROM true THEN RAISE EXCEPTION 'Please acknowledge the member profile policy.'; END IF;
 IF p_display_mode IS NULL OR p_display_mode NOT IN ('driver_name','PS5','Xbox','PC')
 THEN RAISE EXCEPTION 'Choose your display name.'; END IF;
 -- Use the same account lock as moderation, then recheck suspension.
 PERFORM 1 FROM auth.users WHERE id=me FOR UPDATE;
 IF NOT FOUND OR NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 SELECT * INTO saved FROM public.driver_profiles WHERE user_id=me;
 IF NOT FOUND THEN RAISE EXCEPTION 'Save your driver profile first.'; END IF;
 SELECT coalesce(jsonb_agg(t.p ORDER BY t.ord),'[]'::jsonb) INTO platform_list
 FROM (VALUES ('PS5',1),('Xbox',2),('PC',3)) AS t(p,ord)
 WHERE coalesce(to_jsonb(saved.platforms),'[]'::jsonb) ? t.p;
 IF p_display_mode='driver_name' THEN
  display:=btrim(coalesce(saved.driver_name,''));
 ELSE
  IF NOT (platform_list ? p_display_mode) THEN RAISE EXCEPTION 'Select that platform and enter its gamertag.'; END IF;
  display:=btrim(coalesce(to_jsonb(saved.gamertags)->>p_display_mode,''));
 END IF;
 IF char_length(display) NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'Enter a valid display name.'; END IF;
 nation:=CASE WHEN coalesce(saved.nationality,'') ~ '^[A-Z]{2}(-[A-Z]{3})?$' THEN saved.nationality ELSE '' END;
 sim:=CASE WHEN saved.primary_simulator IN ('Assetto Corsa Competizione','Gran Turismo 7','Le Mans Ultimate','iRacing') THEN saved.primary_simulator ELSE '' END;
 INSERT INTO public.member_driver_profiles(user_id,display_mode,display_name,nationality,platforms,primary_simulator)
 VALUES(me,p_display_mode,display,nation,platform_list,sim)
 ON CONFLICT(user_id) DO UPDATE SET display_mode=excluded.display_mode,
 display_name=excluded.display_name,nationality=excluded.nationality,
 platforms=excluded.platforms,primary_simulator=excluded.primary_simulator,updated_at=now()
 RETURNING jsonb_build_object('published',true,'display_mode',display_mode,'public_id',public_id) INTO result;
 RETURN result;
END;
$$;
CREATE OR REPLACE FUNCTION public.claim_private_ticket_access_checks()
RETURNS SETOF public.private_ticket_access_checks
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 -- Existing completed ticket creation is the source of truth (never scan arbitrary Discord channels).
 INSERT INTO public.private_ticket_access_checks(thread_id,kind,driver_id,closed)
 SELECT v.ticket_channel_id,'lap',v.discord_user_id,
    v.ticket_ready_at IS NULL OR v.ticket_closed_at IS NOT NULL OR v.status IN ('approved','cancelled','revoked')
 FROM public.lap_verification_requests v
 WHERE (v.ticket_lease_until IS NULL OR v.ticket_lease_until<=now()) AND v.ticket_channel_id ~ '^[1-9][0-9]{0,19}$' AND v.discord_user_id ~ '^[1-9][0-9]{0,19}$'
 ON CONFLICT(thread_id) DO UPDATE SET closed=excluded.closed
 WHERE private_ticket_access_checks.kind='lap' AND private_ticket_access_checks.driver_id=excluded.driver_id
 AND private_ticket_access_checks.closed IS DISTINCT FROM excluded.closed;
 INSERT INTO public.private_ticket_access_checks(thread_id,kind,driver_id,closed)
 SELECT s.thread_id,'support',s.discord_user_id,
    NOT s.ready OR NOT EXISTS(SELECT 1 FROM public.driver_restrictions r WHERE r.id=s.restriction_id AND r.lifted_at IS NULL AND (r.expires_at IS NULL OR r.expires_at>now()))
 FROM public.suspension_support_tickets s
 WHERE (s.lease_until IS NULL OR s.lease_until<=now()) AND s.thread_id ~ '^[1-9][0-9]{0,19}$' AND s.discord_user_id ~ '^[1-9][0-9]{0,19}$'
 ON CONFLICT(thread_id) DO UPDATE SET closed=excluded.closed
 WHERE private_ticket_access_checks.kind='support' AND private_ticket_access_checks.driver_id=excluded.driver_id
 AND private_ticket_access_checks.closed IS DISTINCT FROM excluded.closed;
 INSERT INTO public.private_ticket_access_checks(thread_id,kind,driver_id,closed)
 SELECT s.thread_id,'support',s.discord_user_id,NOT s.ready
 FROM public.identity_support_tickets s
 WHERE (s.lease_until IS NULL OR s.lease_until<=now()) AND s.thread_id ~ '^[1-9][0-9]{0,19}$' AND s.discord_user_id ~ '^[1-9][0-9]{0,19}$'
 ON CONFLICT(thread_id) DO UPDATE SET closed=excluded.closed
 WHERE private_ticket_access_checks.kind='support' AND private_ticket_access_checks.driver_id=excluded.driver_id
 AND private_ticket_access_checks.closed IS DISTINCT FROM excluded.closed;
 -- Keep checking known threads even if the original account was deleted, but never add to orphaned tickets.
 UPDATE public.private_ticket_access_checks j SET closed=true
 WHERE NOT j.closed AND ((j.kind='lap' AND NOT EXISTS(SELECT 1 FROM public.lap_verification_requests v WHERE v.ticket_channel_id=j.thread_id))
 OR (j.kind='support' AND NOT EXISTS(SELECT 1 FROM public.suspension_support_tickets s WHERE s.thread_id=j.thread_id) AND NOT EXISTS(SELECT 1 FROM public.identity_support_tickets s WHERE s.thread_id=j.thread_id)));
 RETURN QUERY
 WITH due AS(
  SELECT j.thread_id FROM public.private_ticket_access_checks j
   WHERE NOT j.gone AND j.due_at<=now() AND (j.lease_until IS NULL OR j.lease_until<=now())
   ORDER BY j.restore_archive DESC,j.due_at,j.thread_id LIMIT 5 FOR UPDATE SKIP LOCKED
 )
 UPDATE public.private_ticket_access_checks j SET lease_token=gen_random_uuid(),lease_until=now()+interval '3 minutes'
 FROM due WHERE j.thread_id=due.thread_id RETURNING j.*;
END; $$;
COMMIT;
