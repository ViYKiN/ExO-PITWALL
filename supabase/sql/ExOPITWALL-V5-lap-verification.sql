-- ExOPITWALL V5: lap verification foundation.
-- New objects only. Does not modify existing profiles, personal bests or Discord roles.
-- The service-only submission function must be called by a trusted backend
-- after authenticating the user and checking their Discord server membership.
BEGIN;

CREATE TABLE IF NOT EXISTS public.lap_verification_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE DEFAULT
    ('EXO-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  discord_user_id text NOT NULL CHECK (discord_user_id ~ '^[1-9][0-9]{0,19}$'),
  record_id text NOT NULL CHECK (char_length(record_id) BETWEEN 1 AND 128),
  driver_name text NOT NULL CHECK (char_length(btrim(driver_name)) BETWEEN 1 AND 40),
  platform text NOT NULL CHECK (platform IN ('PS5', 'Xbox', 'PC')),
  gamertag text NOT NULL CHECK (char_length(btrim(gamertag)) BETWEEN 1 AND 80),
  game text NOT NULL CHECK (char_length(btrim(game)) BETWEEN 1 AND 100),
  car_class text NOT NULL CHECK (char_length(btrim(car_class)) BETWEEN 1 AND 100),
  track text NOT NULL CHECK (char_length(btrim(track)) BETWEEN 1 AND 160),
  car text NOT NULL CHECK (char_length(btrim(car)) BETWEEN 1 AND 160),
  conditions text NOT NULL CHECK (conditions IN ('Dry', 'Wet')),
  lap_time text NOT NULL CHECK (lap_time ~ '^[0-9]{1,3}:[0-5][0-9]\.[0-9]{3}$'),
  lap_ms integer NOT NULL CHECK (lap_ms BETWEEN 1 AND 59999999),
  status text NOT NULL DEFAULT 'awaiting_proof'
    CHECK (status IN ('awaiting_proof', 'pending_review', 'approved', 'rejected', 'cancelled', 'revoked')),
  rules_version text NOT NULL DEFAULT 'v1',
  rules_accepted_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  submission_message_id text,
  review_message_id text,
  proof_channel_id text,
  proof_message_id text,
  proof_submitted_at timestamptz,
  reviewed_by_discord_id text,
  reviewed_at timestamptz,
  decision_reason text,
  CONSTRAINT lap_verification_proof_required CHECK (
    status NOT IN ('pending_review', 'approved', 'rejected', 'revoked')
    OR (proof_channel_id IS NOT NULL AND proof_message_id IS NOT NULL AND proof_submitted_at IS NOT NULL)
  ),
  CONSTRAINT lap_verification_review_required CHECK (
    status NOT IN ('approved', 'rejected', 'revoked')
    OR (reviewed_at IS NOT NULL AND reviewed_by_discord_id IS NOT NULL
        AND reviewed_by_discord_id <> discord_user_id)
  ),
  CONSTRAINT lap_verification_rejection_reason CHECK (
    status NOT IN ('rejected', 'revoked')
    OR (decision_reason IS NOT NULL AND char_length(btrim(decision_reason)) > 0)
  )
);

CREATE INDEX IF NOT EXISTS lap_verification_user_created_idx
  ON public.lap_verification_requests (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS lap_verification_approved_discord_idx
  ON public.lap_verification_requests (user_id, discord_user_id)
  WHERE status = 'approved';

-- A driver cannot have two open requests for the same PB category.
CREATE UNIQUE INDEX IF NOT EXISTS lap_verification_one_open_per_category
  ON public.lap_verification_requests
    (user_id, game, lower(btrim(car_class)), lower(btrim(track)), conditions)
  WHERE status IN ('awaiting_proof', 'pending_review');

ALTER TABLE public.lap_verification_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lap_verification_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.lap_verification_requests TO authenticated;
GRANT ALL ON public.lap_verification_requests TO service_role;
DROP POLICY IF EXISTS "Drivers view own lap verification requests" ON public.lap_verification_requests;
CREATE POLICY "Drivers view own lap verification requests"
  ON public.lap_verification_requests FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- Preserve the actual evidence subject even if the driver edits their PB,
-- profile, gamertag or linked account after submitting.
CREATE OR REPLACE FUNCTION public.protect_lap_verification_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF ROW(NEW.id, NEW.reference, NEW.user_id, NEW.discord_user_id,
         NEW.record_id, NEW.driver_name, NEW.platform, NEW.gamertag,
         NEW.game, NEW.car_class, NEW.track, NEW.car, NEW.conditions,
         NEW.lap_time, NEW.lap_ms, NEW.rules_version, NEW.rules_accepted_at, NEW.created_at)
     IS DISTINCT FROM
     ROW(OLD.id, OLD.reference, OLD.user_id, OLD.discord_user_id,
         OLD.record_id, OLD.driver_name, OLD.platform, OLD.gamertag,
         OLD.game, OLD.car_class, OLD.track, OLD.car, OLD.conditions,
         OLD.lap_time, OLD.lap_ms, OLD.rules_version, OLD.rules_accepted_at, OLD.created_at)
  THEN
    RAISE EXCEPTION 'Submitted lap details cannot be changed.';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_lap_verification_snapshot() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.protect_lap_verification_snapshot() TO service_role;
DROP TRIGGER IF EXISTS protect_lap_verification_snapshot ON public.lap_verification_requests;
CREATE TRIGGER protect_lap_verification_snapshot
  BEFORE UPDATE ON public.lap_verification_requests
  FOR EACH ROW EXECUTE FUNCTION public.protect_lap_verification_snapshot();

CREATE OR REPLACE FUNCTION public.create_lap_verification_request(
  p_user_id uuid,
  p_discord_user_id text,
  p_record_id text,
  p_platform text,
  p_expected_lap_ms integer,
  p_rules_accepted boolean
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

  IF coalesce(lap_record->>'lap', '') !~ '^[0-9]{1,3}:[0-5][0-9]\.[0-9]{3}$'
     OR coalesce(lap_record->>'milliseconds', '') !~ '^[0-9]{1,8}$'
     OR coalesce(lap_record->>'conditions', '') NOT IN ('Dry', 'Wet')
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
        AND (v.status IN ('awaiting_proof', 'pending_review')
          OR (v.status = 'approved' AND v.discord_user_id = linked_id
              AND v.platform = p_platform AND lower(v.gamertag) = lower(tag)
              AND lower(btrim(v.car)) = lower(btrim(lap_record->>'car'))
              AND v.lap_ms = lap_value))
  ) THEN
    RAISE EXCEPTION 'This lap category already has an open request or this lap is already verified.';
  END IF;
  IF (SELECT count(*) FROM public.lap_verification_requests v
      WHERE v.user_id = p_user_id AND v.status IN ('awaiting_proof', 'pending_review')) >= 5 THEN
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

REVOKE ALL ON FUNCTION public.create_lap_verification_request(uuid,text,text,text,integer,boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_lap_verification_request(uuid,text,text,text,integer,boolean)
  TO service_role;

COMMIT;

SELECT true AS verification_database_ready;
