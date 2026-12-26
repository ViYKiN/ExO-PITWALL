-- ExOPITWALL V5: connect lap verification to the saved PB form.
-- Include Damp (already available in Personal Bests) and check the full lap
-- displayed to the driver before saving its immutable snapshot.
BEGIN;
ALTER TABLE public.lap_verification_requests
  DROP CONSTRAINT IF EXISTS lap_verification_requests_conditions_check;
ALTER TABLE public.lap_verification_requests
  ADD CONSTRAINT lap_verification_requests_conditions_check
  CHECK (conditions IN ('Dry', 'Damp', 'Wet'));
ALTER TABLE public.lap_verification_requests
  ADD COLUMN IF NOT EXISTS submission_guild_id text,
  ADD COLUMN IF NOT EXISTS submission_channel_id text;
DROP FUNCTION IF EXISTS public.create_lap_verification_request(uuid,text,text,text,integer,boolean);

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

REVOKE ALL ON FUNCTION public.create_lap_verification_request(uuid,text,text,text,integer,boolean,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_lap_verification_request(uuid,text,text,text,integer,boolean,jsonb)
  TO service_role;

COMMIT;
SELECT true AS lap_submission_ready;
