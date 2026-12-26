-- ExOPITWALL V5: private lap review, decision history and durable Discord delivery.
-- Existing evidence and requests are preserved. No lap is approved by this migration.
BEGIN;

ALTER TABLE public.lap_verification_attempts
  ADD COLUMN IF NOT EXISTS decision_notice_id text,
  ADD COLUMN IF NOT EXISTS decision_approval_message_id text,
  ADD COLUMN IF NOT EXISTS decision_member_removed_at timestamptz,
  ADD COLUMN IF NOT EXISTS decision_ticket_archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS decision_queue_cleared_at timestamptz,
  ADD COLUMN IF NOT EXISTS decision_completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS decision_next_attempt_at timestamptz,
  ADD COLUMN IF NOT EXISTS decision_lease_token uuid,
  ADD COLUMN IF NOT EXISTS decision_lease_until timestamptz,
  ADD COLUMN IF NOT EXISTS decision_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS decision_last_error text;

CREATE INDEX IF NOT EXISTS lap_verification_decision_due
  ON public.lap_verification_attempts (decision_next_attempt_at)
  WHERE decision_completed_at IS NULL AND status IN ('approved','rejected');

-- Rejected requests stay open until new evidence is accepted or the driver cancels.
DROP INDEX IF EXISTS public.lap_verification_one_open_per_category;
CREATE UNIQUE INDEX lap_verification_one_open_per_category
  ON public.lap_verification_requests
  (user_id, game, lower(btrim(car_class)), lower(btrim(track)), conditions)
  WHERE status IN ('awaiting_proof','pending_review','rejected');

-- No action can change a decision after another reviewer has recorded it.
CREATE OR REPLACE FUNCTION public.record_private_lap_review(
  p_attempt_id uuid, p_guild_id text, p_queue_id text, p_message_id text,
  p_reviewer_id text, p_decision text, p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v public.lap_verification_requests;
  a public.lap_verification_attempts;
  linked_id text;
  owner_id uuid;
  request_id_value uuid;
  reason_value text;
  decision_time timestamptz := now();
BEGIN
  IF p_decision IS NULL OR p_decision NOT IN ('approved','rejected')
    OR p_reviewer_id IS NULL OR p_reviewer_id !~ '^[1-9][0-9]{0,19}$'
    OR p_guild_id IS NULL OR p_guild_id !~ '^[1-9][0-9]{0,19}$'
    OR p_queue_id IS NULL OR p_queue_id !~ '^[1-9][0-9]{0,19}$'
    OR p_message_id IS NULL OR p_message_id !~ '^[1-9][0-9]{0,19}$'
  THEN RAISE EXCEPTION 'Invalid review action.'; END IF;
  reason_value := CASE WHEN p_decision = 'rejected' THEN btrim(coalesce(p_reason,'')) ELSE NULL END;
  IF p_decision = 'rejected' AND char_length(reason_value) NOT BETWEEN 5 AND 750
  THEN RAISE EXCEPTION 'Enter a rejection reason between 5 and 750 characters.'; END IF;

  SELECT lv.user_id, lv.id INTO owner_id, request_id_value
    FROM public.lap_verification_attempts la JOIN public.lap_verification_requests lv ON lv.id = la.request_id
    WHERE la.id = p_attempt_id AND la.guild_id = p_guild_id
      AND la.review_channel_id = p_queue_id AND la.review_message_id = p_message_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'This is not an active verification queue entry.'; END IF;

  -- Consistent lock order: account link, request, evidence attempt.
  SELECT l.discord_user_id INTO linked_id FROM public.discord_links l
    WHERE l.user_id = owner_id FOR UPDATE;
  SELECT lv.* INTO v FROM public.lap_verification_requests lv WHERE lv.id = request_id_value FOR UPDATE;
  SELECT la.* INTO a FROM public.lap_verification_attempts la WHERE la.id = p_attempt_id FOR UPDATE;
  IF NOT FOUND OR v.id IS NULL OR a.request_id <> v.id OR a.guild_id <> p_guild_id
     OR a.review_channel_id IS DISTINCT FROM p_queue_id OR a.review_message_id IS DISTINCT FROM p_message_id
     OR v.ticket_channel_id IS DISTINCT FROM a.thread_id
  THEN RAISE EXCEPTION 'This is not an active verification queue entry.'; END IF;
  IF v.discord_user_id = p_reviewer_id OR linked_id = p_reviewer_id
    OR EXISTS (SELECT 1 FROM public.discord_links l WHERE l.user_id = v.user_id AND l.discord_user_id = p_reviewer_id)
  THEN RAISE EXCEPTION 'You cannot review your own lap.'; END IF;
  IF a.status <> 'pending_review' OR v.status <> 'pending_review' OR v.active_evidence_id IS DISTINCT FROM a.id
    OR v.review_message_id IS DISTINCT FROM p_message_id OR v.review_channel_id IS DISTINCT FROM p_queue_id
  THEN RAISE EXCEPTION 'This evidence has already been reviewed.'; END IF;
  IF p_decision = 'approved' AND linked_id IS DISTINCT FROM v.discord_user_id
  THEN RAISE EXCEPTION 'The driver has disconnected their Discord account. Do not approve this request.'; END IF;

  UPDATE public.lap_verification_attempts SET
    status = p_decision, reviewed_by_discord_id = p_reviewer_id, reviewed_at = decision_time,
    decision_reason = reason_value, decision_next_attempt_at = decision_time
    WHERE id = a.id RETURNING * INTO a;
  UPDATE public.lap_verification_requests SET
    status = p_decision, reviewed_by_discord_id = p_reviewer_id, reviewed_at = decision_time,
    decision_reason = reason_value
    WHERE id = v.id RETURNING * INTO v;
  RETURN jsonb_build_object('request',to_jsonb(v),'attempt',to_jsonb(a));
END;
$$;
REVOKE ALL ON FUNCTION public.record_private_lap_review(uuid,text,text,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_private_lap_review(uuid,text,text,text,text,text,text) TO service_role;

-- A reviewer does not claim a lap. This short internal lease only prevents
-- duplicate Discord delivery after an already final, atomic staff decision.
CREATE OR REPLACE FUNCTION public.claim_private_lap_decision(p_attempt_id uuid DEFAULT NULL)
RETURNS SETOF public.lap_verification_attempts LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  WITH candidate AS (
    SELECT a.id FROM public.lap_verification_attempts a
      WHERE a.status IN ('approved','rejected') AND a.decision_completed_at IS NULL
        AND a.decision_next_attempt_at <= now()
        AND (a.decision_lease_until IS NULL OR a.decision_lease_until <= now())
        AND (p_attempt_id IS NULL OR a.id = p_attempt_id)
      ORDER BY a.decision_next_attempt_at, a.id LIMIT 1 FOR UPDATE SKIP LOCKED
  )
  UPDATE public.lap_verification_attempts a SET
    decision_lease_token = gen_random_uuid(), decision_lease_until = now() + interval '150 seconds',
    decision_attempts = least(a.decision_attempts+1,100000)
    FROM candidate c WHERE a.id = c.id RETURNING a.*;
$$;
REVOKE ALL ON FUNCTION public.claim_private_lap_decision(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_private_lap_decision(uuid) TO service_role;

-- Retain immutable decision data even on delivery retries. A later, explicit
-- revocation workflow will use its own audit record.
CREATE OR REPLACE FUNCTION public.protect_private_lap_review_decision()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.status IN ('approved','rejected','revoked') AND
    ROW(NEW.status,NEW.reviewed_by_discord_id,NEW.reviewed_at,NEW.decision_reason)
    IS DISTINCT FROM ROW(OLD.status,OLD.reviewed_by_discord_id,OLD.reviewed_at,OLD.decision_reason)
  THEN RAISE EXCEPTION 'A recorded review decision cannot be replaced.'; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.protect_private_lap_review_decision() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.protect_private_lap_review_decision() TO service_role;
DROP TRIGGER IF EXISTS protect_private_lap_review_decision ON public.lap_verification_attempts;
CREATE TRIGGER protect_private_lap_review_decision BEFORE UPDATE ON public.lap_verification_attempts
  FOR EACH ROW EXECUTE FUNCTION public.protect_private_lap_review_decision();

-- Do not allow a second evidence attempt to race against delivery of the
-- rejection outcome. The old clip and decision are retained.
CREATE OR REPLACE FUNCTION public.check_private_lap_resubmission()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.status = 'rejected' AND NEW.status IN ('pending_review','cancelled') AND
    NOT EXISTS (SELECT 1 FROM public.lap_verification_attempts a WHERE a.id = OLD.active_evidence_id
      AND a.request_id = OLD.id AND a.status = 'rejected' AND a.decision_completed_at IS NOT NULL)
  THEN RAISE EXCEPTION 'Your rejection notice is still being delivered. Try again shortly.'; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.check_private_lap_resubmission() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_private_lap_resubmission() TO service_role;
DROP TRIGGER IF EXISTS check_private_lap_resubmission ON public.lap_verification_requests;
CREATE TRIGGER check_private_lap_resubmission BEFORE UPDATE ON public.lap_verification_requests
  FOR EACH ROW EXECUTE FUNCTION public.check_private_lap_resubmission();

CREATE OR REPLACE FUNCTION public.cancel_lap_verification_ticket(p_user_id uuid,p_request_id uuid)
RETURNS SETOF public.lap_verification_requests LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  UPDATE public.lap_verification_requests v
  SET status = 'cancelled', ticket_lease_token = NULL, ticket_lease_until = NULL, ticket_next_attempt_at = NULL
  WHERE v.user_id = p_user_id AND v.id = p_request_id
    AND (v.status = 'awaiting_proof' OR (v.status = 'rejected' AND EXISTS (
      SELECT 1 FROM public.lap_verification_attempts a WHERE a.id = v.active_evidence_id
        AND a.status = 'rejected' AND a.decision_completed_at IS NOT NULL)))
    AND (v.ticket_lease_until IS NULL OR v.ticket_lease_until <= now())
  RETURNING v.*;
$$;
REVOKE ALL ON FUNCTION public.cancel_lap_verification_ticket(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_lap_verification_ticket(uuid,uuid) TO service_role;

-- Keep duplicate and open-request limits aligned with the private ticket lifecycle.
CREATE OR REPLACE FUNCTION public.create_lap_verification_request(
  p_user_id uuid,
  p_discord_user_id text,
  p_record_id text,
  p_platform text,
  p_expected_lap_ms integer,
  p_rules_accepted boolean,
  p_expected_details jsonb
)
RETURNS public.lap_verification_requests
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  linked_id text;
  profile jsonb;
  saved_records jsonb;
  lap_record jsonb;
  driver text;
  tag text;
  lap_parts text[];
  lap_value integer;
  result public.lap_verification_requests;
BEGIN
  IF p_user_id IS NULL OR p_rules_accepted IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Accept the verification rules before submitting.';
  END IF;
  IF p_platform IS NULL OR p_platform NOT IN ('PS5', 'Xbox', 'PC')
     OR p_record_id IS NULL OR char_length(p_record_id) NOT BETWEEN 1 AND 128
     OR p_expected_lap_ms IS NULL THEN
    RAISE EXCEPTION 'Select a valid personal best and platform.';
  END IF;

  -- Lock this user's link to serialize duplicate submissions and unlinking.
  SELECT l.discord_user_id INTO linked_id
    FROM public.discord_links l WHERE l.user_id = p_user_id FOR UPDATE;
  IF linked_id IS NULL OR linked_id IS DISTINCT FROM p_discord_user_id THEN
    RAISE EXCEPTION 'Link your Discord account before submitting.';
  END IF;

  SELECT to_jsonb(p) INTO profile
    FROM public.driver_profiles p WHERE p.user_id = p_user_id;
  driver := btrim(coalesce(profile->>'driver_name', ''));
  tag := btrim(coalesce(profile->'gamertags'->>p_platform, ''));
  IF char_length(driver) NOT BETWEEN 1 AND 40
     OR char_length(tag) NOT BETWEEN 1 AND 80
     OR NOT coalesce((profile->'platforms') ? p_platform, false) THEN
    RAISE EXCEPTION 'Save your driver name, platform and gamertag in your Driver Profile first.';
  END IF;

  SELECT to_jsonb(d.records) INTO saved_records
    FROM public.driver_data d
    WHERE d.user_id = p_user_id AND d.category = 'personal_bests';
  IF jsonb_typeof(saved_records) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Save your personal best online before submitting.';
  END IF;

  IF (SELECT count(*) FROM jsonb_array_elements(saved_records) AS r(value)
      WHERE r.value->>'id' = p_record_id) <> 1 THEN
    RAISE EXCEPTION 'Personal best not found. Refresh your saved records.';
  END IF;
  SELECT r.value INTO lap_record FROM jsonb_array_elements(saved_records) AS r(value)
    WHERE r.value->>'id' = p_record_id;

  -- Confirm the details shown on the website still match the online record.
  IF p_expected_details IS DISTINCT FROM jsonb_build_object(
    'game', lap_record->>'game', 'carClass', lap_record->>'carClass',
    'track', lap_record->>'track', 'car', lap_record->>'car',
    'conditions', lap_record->>'conditions', 'lap', lap_record->>'lap'
  ) THEN
    RAISE EXCEPTION 'The saved lap details have changed. Refresh and try again.';
  END IF;

  IF coalesce(lap_record->>'lap', '') !~ '^[0-9]{1,3}:[0-5][0-9]\.[0-9]{3}$'
     OR coalesce(lap_record->>'milliseconds', '') !~ '^[0-9]{1,8}$'
     OR coalesce(lap_record->>'conditions', '') NOT IN ('Dry', 'Damp', 'Wet')
     OR char_length(btrim(coalesce(lap_record->>'game', ''))) NOT BETWEEN 1 AND 100
     OR char_length(btrim(coalesce(lap_record->>'carClass', ''))) NOT BETWEEN 1 AND 100
     OR char_length(btrim(coalesce(lap_record->>'track', ''))) NOT BETWEEN 1 AND 160
     OR char_length(btrim(coalesce(lap_record->>'car', ''))) NOT BETWEEN 1 AND 160 THEN
    RAISE EXCEPTION 'Personal best contains invalid lap details.';
  END IF;

  lap_parts := regexp_match(lap_record->>'lap', '^([0-9]{1,3}):([0-5][0-9])\.([0-9]{3})$');
  lap_value := lap_parts[1]::integer * 60000 + lap_parts[2]::integer * 1000 + lap_parts[3]::integer;
  IF lap_value <= 0 OR lap_value <> (lap_record->>'milliseconds')::integer
     OR lap_value <> p_expected_lap_ms THEN
    RAISE EXCEPTION 'The saved lap time has changed or is invalid. Refresh and try again.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.lap_verification_requests v
      WHERE v.user_id = p_user_id
        AND v.game = btrim(lap_record->>'game')
        AND lower(btrim(v.car_class)) = lower(btrim(lap_record->>'carClass'))
        AND lower(btrim(v.track)) = lower(btrim(lap_record->>'track'))
        AND v.conditions = lap_record->>'conditions'
        AND (v.status IN ('awaiting_proof', 'pending_review', 'rejected')
          OR (v.status = 'approved' AND v.discord_user_id = linked_id
              AND v.platform = p_platform AND lower(v.gamertag) = lower(tag)
              AND lower(btrim(v.car)) = lower(btrim(lap_record->>'car'))
              AND v.lap_ms = lap_value))
  ) THEN
    RAISE EXCEPTION 'This lap category already has an open request or this lap is already verified.';
  END IF;
  IF (SELECT count(*) FROM public.lap_verification_requests v
      WHERE v.user_id = p_user_id AND v.status IN ('awaiting_proof', 'pending_review', 'rejected')) >= 5 THEN
    RAISE EXCEPTION 'You already have five open verification requests.';
  END IF;
  IF (SELECT count(*) FROM public.lap_verification_requests v
      WHERE v.user_id = p_user_id AND v.created_at > now() - interval '24 hours') >= 10 THEN
    RAISE EXCEPTION 'Daily verification request limit reached. Try again later.';
  END IF;

  INSERT INTO public.lap_verification_requests
    (user_id, discord_user_id, record_id, driver_name, platform, gamertag,
     game, car_class, track, car, conditions, lap_time, lap_ms)
  VALUES
    (p_user_id, linked_id, p_record_id, driver, p_platform, tag,
     btrim(lap_record->>'game'), btrim(lap_record->>'carClass'),
     btrim(lap_record->>'track'), btrim(lap_record->>'car'),
     lap_record->>'conditions', lap_record->>'lap', lap_value)
  RETURNING * INTO result;

  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.create_lap_verification_request(uuid,text,text,text,integer,boolean,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_lap_verification_request(uuid,text,text,text,integer,boolean,jsonb)
  TO service_role;


COMMIT;
SELECT true AS lap_review_ready;
