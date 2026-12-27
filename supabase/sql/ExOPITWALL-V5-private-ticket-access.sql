-- Apply after the existing lap ticket and suspension support migrations.
BEGIN;
-- Server-only queue. Never expose Discord identities or membership to clients.
CREATE TABLE IF NOT EXISTS public.private_ticket_access_checks(
 thread_id text PRIMARY KEY CHECK(thread_id ~ '^[1-9][0-9]{0,19}$'),
 kind text NOT NULL CHECK(kind IN ('lap','support')),
 driver_id text NOT NULL CHECK(driver_id ~ '^[1-9][0-9]{0,19}$'),
 closed boolean NOT NULL DEFAULT false,
 due_at timestamptz NOT NULL DEFAULT now(),
 lease_token uuid,
 lease_until timestamptz,
 restore_archive boolean NOT NULL DEFAULT false,
 gone boolean NOT NULL DEFAULT false
);
ALTER TABLE public.private_ticket_access_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.private_ticket_access_checks FROM PUBLIC,anon,authenticated;
GRANT SELECT,UPDATE ON public.private_ticket_access_checks TO service_role;
CREATE INDEX IF NOT EXISTS private_ticket_access_due_idx ON public.private_ticket_access_checks(due_at) WHERE NOT gone;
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
 -- Keep checking known threads even if the original account was deleted, but never add to orphaned tickets.
 UPDATE public.private_ticket_access_checks j SET closed=true
 WHERE NOT j.closed AND ((j.kind='lap' AND NOT EXISTS(SELECT 1 FROM public.lap_verification_requests v WHERE v.ticket_channel_id=j.thread_id))
 OR (j.kind='support' AND NOT EXISTS(SELECT 1 FROM public.suspension_support_tickets s WHERE s.thread_id=j.thread_id)));
 RETURN QUERY
 WITH due AS(
  SELECT j.thread_id FROM public.private_ticket_access_checks j
   WHERE NOT j.gone AND j.due_at<=now() AND (j.lease_until IS NULL OR j.lease_until<=now())
   ORDER BY j.restore_archive DESC,j.due_at,j.thread_id LIMIT 5 FOR UPDATE SKIP LOCKED
 )
 UPDATE public.private_ticket_access_checks j SET lease_token=gen_random_uuid(),lease_until=now()+interval '3 minutes'
 FROM due WHERE j.thread_id=due.thread_id RETURNING j.*;
END; $$;
REVOKE ALL ON FUNCTION public.claim_private_ticket_access_checks() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_private_ticket_access_checks() TO service_role;
COMMIT;
SELECT true AS private_ticket_access_ready;
