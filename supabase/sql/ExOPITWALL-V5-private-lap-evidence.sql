-- ExOPITWALL V5: evidence submitted from a driver's private verification ticket.
-- All existing requests, lap snapshots, Discord links and tickets are retained.
-- No driver is approved by this migration.
BEGIN;

ALTER TABLE public.lap_verification_requests
  ADD COLUMN IF NOT EXISTS proof_kind text,
  ADD COLUMN IF NOT EXISTS proof_attachment_id text,
  ADD COLUMN IF NOT EXISTS proof_filename text,
  ADD COLUMN IF NOT EXISTS proof_size bigint,
  ADD COLUMN IF NOT EXISTS proof_video_url text,
  ADD COLUMN IF NOT EXISTS review_channel_id text,
  ADD COLUMN IF NOT EXISTS active_evidence_id uuid;

CREATE TABLE IF NOT EXISTS public.lap_verification_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.lap_verification_requests(id) ON DELETE CASCADE,
  attempt_number integer NOT NULL CHECK (attempt_number > 0),
  discord_user_id text NOT NULL CHECK (discord_user_id ~ '^[1-9][0-9]{0,19}$'),
  guild_id text NOT NULL CHECK (guild_id ~ '^[1-9][0-9]{0,19}$'),
  thread_id text NOT NULL CHECK (thread_id ~ '^[1-9][0-9]{0,19}$'),
  proof_message_id text NOT NULL UNIQUE CHECK (proof_message_id ~ '^[1-9][0-9]{0,19}$'),
  proof_kind text NOT NULL CHECK (proof_kind IN ('attachment', 'video_link')),
  proof_attachment_id text,
  proof_filename text,
  proof_size bigint,
  proof_video_url text,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review','approved','rejected','revoked')),
  reviewed_by_discord_id text,
  reviewed_at timestamptz,
  decision_reason text,
  review_channel_id text,
  review_message_id text UNIQUE,
  delivery_lease_token uuid,
  delivery_lease_until timestamptz,
  delivery_attempts integer NOT NULL DEFAULT 0,
  delivery_started_at timestamptz,
  UNIQUE (request_id, attempt_number),
  CHECK ((proof_kind = 'attachment' AND proof_attachment_id IS NOT NULL
      AND proof_attachment_id ~ '^[1-9][0-9]{0,19}$'
      AND proof_filename IS NOT NULL AND char_length(proof_filename) BETWEEN 1 AND 255
      AND proof_size IS NOT NULL AND proof_size > 0 AND proof_video_url IS NULL)
    OR (proof_kind = 'video_link' AND proof_video_url IS NOT NULL
      AND char_length(proof_video_url) BETWEEN 10 AND 500 AND proof_video_url ~ '^https://'
      AND proof_attachment_id IS NULL AND proof_filename IS NULL AND proof_size IS NULL)),
  CHECK (status = 'pending_review' OR (reviewed_by_discord_id IS NOT NULL
     AND reviewed_by_discord_id <> discord_user_id AND reviewed_at IS NOT NULL)),
  CHECK (status NOT IN ('rejected','revoked') OR
     (decision_reason IS NOT NULL AND char_length(btrim(decision_reason)) > 0))
);

ALTER TABLE public.lap_verification_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lap_verification_attempts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.lap_verification_attempts TO service_role;

-- The original proof message and metadata are never overwritten. Staff review
-- will update the decision columns only. A replacement clip gets a new row.
CREATE OR REPLACE FUNCTION public.protect_private_lap_evidence_attempt()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF ROW(NEW.id, NEW.request_id, NEW.attempt_number, NEW.discord_user_id, NEW.guild_id,
         NEW.thread_id, NEW.proof_message_id, NEW.proof_kind, NEW.proof_attachment_id,
         NEW.proof_filename, NEW.proof_size, NEW.proof_video_url, NEW.submitted_at)
    IS DISTINCT FROM
     ROW(OLD.id, OLD.request_id, OLD.attempt_number, OLD.discord_user_id, OLD.guild_id,
         OLD.thread_id, OLD.proof_message_id, OLD.proof_kind, OLD.proof_attachment_id,
         OLD.proof_filename, OLD.proof_size, OLD.proof_video_url, OLD.submitted_at)
  THEN RAISE EXCEPTION 'Submitted evidence cannot be replaced.'; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.protect_private_lap_evidence_attempt() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.protect_private_lap_evidence_attempt() TO service_role;
DROP TRIGGER IF EXISTS protect_private_lap_evidence_attempt ON public.lap_verification_attempts;
CREATE TRIGGER protect_private_lap_evidence_attempt
  BEFORE UPDATE ON public.lap_verification_attempts FOR EACH ROW
  EXECUTE FUNCTION public.protect_private_lap_evidence_attempt();

-- Disable the obsolete public-message submission RPC if it was installed earlier.
DROP FUNCTION IF EXISTS public.register_lap_evidence(text,text,text,text,text,text,text,text,bigint,text);

CREATE OR REPLACE FUNCTION public.register_private_lap_evidence(
  p_discord_id text, p_guild_id text, p_thread_id text, p_parent_id text,
  p_proof_message_id text, p_kind text, p_attachment_id text, p_filename text,
  p_size bigint, p_video_url text
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  linked_user uuid;
  v public.lap_verification_requests;
  a public.lap_verification_attempts;
  next_number integer;
BEGIN
  IF p_discord_id IS NULL OR p_discord_id !~ '^[1-9][0-9]{0,19}$'
    OR p_guild_id IS NULL OR p_guild_id !~ '^[1-9][0-9]{0,19}$'
    OR p_thread_id IS NULL OR p_thread_id !~ '^[1-9][0-9]{0,19}$'
    OR p_parent_id IS NULL OR p_parent_id !~ '^[1-9][0-9]{0,19}$'
    OR p_proof_message_id IS NULL OR p_proof_message_id !~ '^[1-9][0-9]{0,19}$'
  THEN RAISE EXCEPTION 'Invalid Discord evidence message.'; END IF;

  -- Serialize with account link/unlink and other requests by this driver.
  SELECT l.user_id INTO linked_user FROM public.discord_links l
    WHERE l.discord_user_id = p_discord_id FOR UPDATE;
  IF linked_user IS NULL THEN
    RAISE EXCEPTION 'Link your Discord account to ExOPITWALL first.';
  END IF;
  SELECT lv.* INTO v FROM public.lap_verification_requests lv
    WHERE lv.user_id = linked_user AND lv.discord_user_id = p_discord_id
      AND lv.submission_guild_id = p_guild_id
      AND lv.ticket_channel_id = p_thread_id AND lv.ticket_parent_id = p_parent_id
      AND lv.submission_channel_id = p_thread_id AND lv.ticket_ready_at IS NOT NULL
      AND lv.ticket_closed_at IS NULL
    FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Submit evidence inside your own private verification ticket.'; END IF;

  IF v.status = 'pending_review' THEN
    SELECT la.* INTO a FROM public.lap_verification_attempts la
      WHERE la.id = v.active_evidence_id AND la.request_id = v.id AND la.status = 'pending_review';
    IF NOT FOUND OR ROW(a.proof_message_id, a.proof_kind, a.proof_attachment_id,
      a.proof_filename, a.proof_size, a.proof_video_url) IS DISTINCT FROM
      ROW(p_proof_message_id, p_kind, p_attachment_id, p_filename, p_size, p_video_url)
    THEN RAISE EXCEPTION 'Evidence is already submitted. Please wait for staff to review it.'; END IF;
    RETURN jsonb_build_object('request', to_jsonb(v), 'attempt', to_jsonb(a));
  END IF;
  -- Rejected submissions can be retried in their existing ticket. Approval and
  -- rejection controls themselves are added in the next stage.
  IF v.status NOT IN ('awaiting_proof','rejected') THEN
    RAISE EXCEPTION 'This verification request is no longer awaiting evidence.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.lap_verification_attempts la WHERE la.proof_message_id = p_proof_message_id)
  THEN RAISE EXCEPTION 'This video message has already been submitted. Post a new recording.'; END IF;

  SELECT coalesce(max(la.attempt_number),0)+1 INTO next_number
    FROM public.lap_verification_attempts la WHERE la.request_id = v.id;
  INSERT INTO public.lap_verification_attempts
    (request_id, attempt_number, discord_user_id, guild_id, thread_id,
     proof_message_id, proof_kind, proof_attachment_id, proof_filename, proof_size, proof_video_url)
    VALUES (v.id, next_number, p_discord_id, p_guild_id, p_thread_id, p_proof_message_id,
      p_kind, p_attachment_id, p_filename, p_size, p_video_url)
    RETURNING * INTO a;
  UPDATE public.lap_verification_requests SET
    active_evidence_id = a.id, status = 'pending_review',
    proof_channel_id = p_thread_id, proof_message_id = a.proof_message_id,
    proof_submitted_at = a.submitted_at, proof_kind = a.proof_kind,
    proof_attachment_id = a.proof_attachment_id, proof_filename = a.proof_filename,
    proof_size = a.proof_size, proof_video_url = a.proof_video_url,
    review_channel_id = NULL, review_message_id = NULL,
    reviewed_by_discord_id = NULL, reviewed_at = NULL, decision_reason = NULL
    WHERE id = v.id RETURNING * INTO v;
  RETURN jsonb_build_object('request', to_jsonb(v), 'attempt', to_jsonb(a));
END;
$$;
REVOKE ALL ON FUNCTION public.register_private_lap_evidence(text,text,text,text,text,text,text,text,bigint,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_private_lap_evidence(text,text,text,text,text,text,text,text,bigint,text)
  TO service_role;

-- Retain legacy proof protection, but permit a new immutable attempt after
-- rejection. Previously recorded proof must remain in its own attempt row.
CREATE OR REPLACE FUNCTION public.protect_lap_verification_evidence()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.proof_submitted_at IS NOT NULL AND ROW(NEW.proof_channel_id, NEW.proof_message_id,
     NEW.proof_submitted_at, NEW.proof_kind, NEW.proof_attachment_id, NEW.proof_filename,
     NEW.proof_size, NEW.proof_video_url, NEW.active_evidence_id)
    IS DISTINCT FROM ROW(OLD.proof_channel_id, OLD.proof_message_id, OLD.proof_submitted_at,
     OLD.proof_kind, OLD.proof_attachment_id, OLD.proof_filename,
     OLD.proof_size, OLD.proof_video_url, OLD.active_evidence_id)
    AND NOT (OLD.status = 'rejected' AND NEW.status = 'pending_review'
      AND OLD.active_evidence_id IS NOT NULL AND NEW.active_evidence_id IS NOT NULL
      AND OLD.active_evidence_id <> NEW.active_evidence_id
      AND EXISTS(SELECT 1 FROM public.lap_verification_attempts la
        WHERE la.id = OLD.active_evidence_id AND la.request_id = OLD.id
          AND la.status = 'rejected' AND la.proof_message_id = OLD.proof_message_id)
      AND EXISTS(SELECT 1 FROM public.lap_verification_attempts la
        WHERE la.id = NEW.active_evidence_id AND la.request_id = NEW.id
          AND la.status = 'pending_review' AND la.proof_message_id = NEW.proof_message_id))
  THEN RAISE EXCEPTION 'Submitted evidence cannot be replaced.'; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.protect_lap_verification_evidence() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.protect_lap_verification_evidence() TO service_role;
DROP TRIGGER IF EXISTS protect_lap_verification_evidence ON public.lap_verification_requests;
CREATE TRIGGER protect_lap_verification_evidence BEFORE UPDATE ON public.lap_verification_requests
  FOR EACH ROW EXECUTE FUNCTION public.protect_lap_verification_evidence();

-- Only one worker may deliver a given attempt to the staff queue.
CREATE OR REPLACE FUNCTION public.claim_private_lap_evidence_delivery(p_attempt_id uuid)
RETURNS SETOF public.lap_verification_attempts LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  UPDATE public.lap_verification_attempts a
  SET delivery_lease_token = gen_random_uuid(), delivery_lease_until = now() + interval '120 seconds',
      delivery_attempts = least(a.delivery_attempts+1,100000),
      delivery_started_at = coalesce(a.delivery_started_at, now())
  WHERE a.id = p_attempt_id AND a.status = 'pending_review' AND a.review_message_id IS NULL
    AND (a.delivery_lease_until IS NULL OR a.delivery_lease_until <= now())
    AND EXISTS (SELECT 1 FROM public.lap_verification_requests v WHERE v.id = a.request_id
       AND v.active_evidence_id = a.id AND v.status = 'pending_review')
  RETURNING a.*;
$$;
REVOKE ALL ON FUNCTION public.claim_private_lap_evidence_delivery(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_private_lap_evidence_delivery(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.confirm_private_lap_evidence_delivery(
  p_attempt_id uuid, p_lease uuid, p_queue text, p_message text
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_request uuid;
BEGIN
  IF p_queue IS NULL OR p_queue !~ '^[1-9][0-9]{0,19}$'
    OR p_message IS NULL OR p_message !~ '^[1-9][0-9]{0,19}$' THEN RETURN false; END IF;
  -- Lock the parent first, in the same order as evidence registration.
  PERFORM 1 FROM public.lap_verification_requests v WHERE v.active_evidence_id = p_attempt_id
    AND v.status = 'pending_review' FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.lap_verification_attempts SET review_channel_id = p_queue,
    review_message_id = p_message, delivery_lease_token = NULL, delivery_lease_until = NULL
    WHERE id = p_attempt_id AND delivery_lease_token = p_lease
      AND status = 'pending_review' AND review_message_id IS NULL
    RETURNING request_id INTO v_request;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.lap_verification_requests SET review_channel_id = p_queue,
    review_message_id = p_message
    WHERE id = v_request AND active_evidence_id = p_attempt_id AND status = 'pending_review';
  IF NOT FOUND THEN RAISE EXCEPTION 'Evidence delivery changed.'; END IF;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.confirm_private_lap_evidence_delivery(uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_private_lap_evidence_delivery(uuid,uuid,text,text) TO service_role;

COMMIT;
SELECT true AS private_evidence_ready;
