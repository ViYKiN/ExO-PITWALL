-- ExOPITWALL V5: private verification ticket creation.
-- Existing lap records, links and the current verification request are retained.
BEGIN;

ALTER TABLE public.lap_verification_requests
  ADD COLUMN IF NOT EXISTS ticket_channel_id text,
  ADD COLUMN IF NOT EXISTS ticket_parent_id text,
  ADD COLUMN IF NOT EXISTS ticket_message_id text,
  ADD COLUMN IF NOT EXISTS ticket_ready_at timestamptz,
  ADD COLUMN IF NOT EXISTS ticket_closed_at timestamptz,
  ADD COLUMN IF NOT EXISTS ticket_lease_token uuid,
  ADD COLUMN IF NOT EXISTS ticket_lease_until timestamptz,
  ADD COLUMN IF NOT EXISTS ticket_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ticket_next_attempt_at timestamptz,
  ADD COLUMN IF NOT EXISTS ticket_last_error text,
  ADD COLUMN IF NOT EXISTS legacy_submission_message_id text,
  ADD COLUMN IF NOT EXISTS legacy_submission_channel_id text,
  ADD COLUMN IF NOT EXISTS legacy_submission_guild_id text;

CREATE UNIQUE INDEX IF NOT EXISTS lap_verification_ticket_unique
  ON public.lap_verification_requests (ticket_channel_id)
  WHERE ticket_channel_id IS NOT NULL;

-- Only one worker may open a driver's ticket at once. An abandoned worker's
-- lease expires, leaving the durable request and any saved thread ID intact.
CREATE OR REPLACE FUNCTION public.claim_lap_verification_ticket(
  p_user_id uuid, p_request_id uuid
)
RETURNS SETOF public.lap_verification_requests
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  UPDATE public.lap_verification_requests v
     SET ticket_lease_token = gen_random_uuid(),
         ticket_lease_until = now() + interval '120 seconds',
         ticket_attempts = least(ticket_attempts + 1, 100000)
    WHERE v.id = p_request_id
      AND v.user_id = p_user_id
      AND v.status = 'awaiting_proof'
      AND v.ticket_ready_at IS NULL
      AND (v.ticket_lease_until IS NULL OR v.ticket_lease_until <= now())
      AND (v.ticket_next_attempt_at IS NULL OR v.ticket_next_attempt_at <= now())
      AND EXISTS (
        SELECT 1 FROM public.discord_links l
        WHERE l.user_id = v.user_id AND l.discord_user_id = v.discord_user_id
      )
  RETURNING v.*;
$$;

REVOKE ALL ON FUNCTION public.claim_lap_verification_ticket(uuid,uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_lap_verification_ticket(uuid,uuid)
  TO service_role;

-- Cancellation and ticket creation must not run concurrently.
CREATE OR REPLACE FUNCTION public.cancel_lap_verification_ticket(
  p_user_id uuid, p_request_id uuid
)
RETURNS SETOF public.lap_verification_requests
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  UPDATE public.lap_verification_requests v
  SET status = 'cancelled', ticket_lease_token = NULL, ticket_lease_until = NULL,
      ticket_next_attempt_at = NULL
  WHERE v.user_id = p_user_id AND v.id = p_request_id
    AND v.status = 'awaiting_proof'
    AND (v.ticket_lease_until IS NULL OR v.ticket_lease_until <= now())
  RETURNING v.*;
$$;
REVOKE ALL ON FUNCTION public.cancel_lap_verification_ticket(uuid,uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_lap_verification_ticket(uuid,uuid)
  TO service_role;

COMMIT;
SELECT true AS private_tickets_ready;
