-- ExOPITWALL V5: configurable verification requirements, independent of pace benchmarks.
-- New tables/functions only, plus a validation trigger on NEW verification requests.
-- Existing tickets, decisions, lap records and role jobs are not changed.
BEGIN;

CREATE TABLE IF NOT EXISTS public.lap_verification_thresholds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game text NOT NULL CHECK (game IN ('Assetto Corsa Competizione','Gran Turismo 7','Le Mans Ultimate','iRacing')),
  car_class text NOT NULL CHECK (char_length(btrim(car_class)) BETWEEN 1 AND 100 AND car_class = btrim(car_class)),
  track text NOT NULL CHECK (char_length(btrim(track)) BETWEEN 1 AND 160 AND track = btrim(track)),
  conditions text NOT NULL CHECK (conditions IN ('Dry','Damp','Wet')),
  threshold_ms integer NOT NULL CHECK (threshold_ms BETWEEN 1 AND 59999999),
  enabled boolean NOT NULL DEFAULT true,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS lap_verification_threshold_category_idx
  ON public.lap_verification_thresholds
  (lower(btrim(game)), lower(btrim(car_class)), lower(btrim(track)), conditions);

ALTER TABLE public.lap_verification_thresholds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lap_verification_thresholds FROM PUBLIC, anon, authenticated;
-- Thresholds only contain simulator settings, no driver identities.
GRANT SELECT ON public.lap_verification_thresholds TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.lap_verification_thresholds TO service_role;
DROP POLICY IF EXISTS "Read verification thresholds" ON public.lap_verification_thresholds;
CREATE POLICY "Read verification thresholds" ON public.lap_verification_thresholds
  FOR SELECT TO anon, authenticated USING (true);

CREATE TABLE IF NOT EXISTS public.lap_verification_threshold_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  threshold_id uuid NOT NULL REFERENCES public.lap_verification_thresholds(id),
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_discord_id text NOT NULL CHECK (actor_discord_id ~ '^[1-9][0-9]{0,19}$'),
  old_threshold_ms integer,
  old_enabled boolean,
  new_threshold_ms integer NOT NULL,
  new_enabled boolean NOT NULL,
  new_revision integer NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.lap_verification_threshold_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lap_verification_threshold_history FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.lap_verification_threshold_history TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.lap_verification_threshold_history_id_seq TO service_role;

-- One snapshot for the UI: avoids PostgREST row limits on large threshold lists.
CREATE OR REPLACE FUNCTION public.list_lap_verification_thresholds()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY game, car_class, track, conditions), '[]'::jsonb)
  FROM public.lap_verification_thresholds t;
$$;
REVOKE ALL ON FUNCTION public.list_lap_verification_thresholds() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_lap_verification_thresholds() TO anon, authenticated, service_role;

-- Canonical server-side lookup for future public leaderboard eligibility.
-- NULL means the category is not configured/enabled, NOT automatic verification.
CREATE OR REPLACE FUNCTION public.lap_verification_threshold_ms(
  p_game text, p_car_class text, p_track text, p_conditions text
)
RETURNS integer LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT t.threshold_ms FROM public.lap_verification_thresholds t
  WHERE lower(btrim(t.game)) = lower(btrim(p_game))
    AND lower(btrim(t.car_class)) = lower(btrim(p_car_class))
    AND lower(btrim(t.track)) = lower(btrim(p_track))
    AND t.conditions = p_conditions AND t.enabled;
$$;
REVOKE ALL ON FUNCTION public.lap_verification_threshold_ms(text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lap_verification_threshold_ms(text,text,text,text) TO anon, authenticated, service_role;

-- Mutations are service-only. The Edge Function checks the current Discord
-- staff role before every write. Recheck the account link under lock here.
-- Version checking prevents one staff member silently overwriting another.
CREATE OR REPLACE FUNCTION public.save_lap_verification_threshold(
  p_id uuid, p_expected_revision integer,
  p_game text, p_car_class text, p_track text, p_conditions text,
  p_threshold_ms integer, p_enabled boolean,
  p_actor_user_id uuid, p_actor_discord_id text
)
RETURNS public.lap_verification_thresholds
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  previous public.lap_verification_thresholds;
  saved public.lap_verification_thresholds;
  linked_id text;
BEGIN
  SELECT l.discord_user_id INTO linked_id FROM public.discord_links l
    WHERE l.user_id = p_actor_user_id FOR UPDATE;
  IF linked_id IS NULL OR linked_id IS DISTINCT FROM p_actor_discord_id THEN
    RAISE EXCEPTION 'Your Discord connection has changed. Refresh and try again.';
  END IF;
  IF p_threshold_ms IS NULL OR p_threshold_ms NOT BETWEEN 1 AND 59999999 OR p_enabled IS NULL THEN
    RAISE EXCEPTION 'Enter a valid verification threshold.';
  END IF;
  IF p_id IS NULL THEN
    IF p_expected_revision IS NOT NULL OR p_enabled IS DISTINCT FROM true
      OR p_game IS NULL OR p_game NOT IN ('Assetto Corsa Competizione','Gran Turismo 7','Le Mans Ultimate','iRacing')
      OR p_conditions IS NULL OR p_conditions NOT IN ('Dry','Damp','Wet')
      OR char_length(btrim(coalesce(p_car_class,''))) NOT BETWEEN 1 AND 100
      OR char_length(btrim(coalesce(p_track,''))) NOT BETWEEN 1 AND 160 THEN
      RAISE EXCEPTION 'Select a valid simulator, class, circuit and condition.';
    END IF;
    INSERT INTO public.lap_verification_thresholds
      (game,car_class,track,conditions,threshold_ms,enabled)
    VALUES (p_game,btrim(p_car_class),btrim(p_track),p_conditions,p_threshold_ms,true)
    RETURNING * INTO saved;
  ELSE
    SELECT * INTO previous FROM public.lap_verification_thresholds WHERE id = p_id FOR UPDATE;
    IF NOT FOUND OR previous.revision IS DISTINCT FROM p_expected_revision THEN
      RAISE EXCEPTION 'This threshold has changed. Refresh before saving.';
    END IF;
    -- A category is immutable; disable it and create the corrected key if needed.
    IF previous.threshold_ms = p_threshold_ms AND previous.enabled = p_enabled THEN
      RETURN previous;
    END IF;
    UPDATE public.lap_verification_thresholds
    SET threshold_ms = p_threshold_ms, enabled = p_enabled,
        revision = revision + 1, updated_at = now()
    WHERE id = p_id RETURNING * INTO saved;
  END IF;

  INSERT INTO public.lap_verification_threshold_history
    (threshold_id,actor_user_id,actor_discord_id,old_threshold_ms,old_enabled,
     new_threshold_ms,new_enabled,new_revision)
  VALUES (saved.id,p_actor_user_id,p_actor_discord_id,previous.threshold_ms,previous.enabled,
          saved.threshold_ms,saved.enabled,saved.revision);
  RETURN saved;
END;
$$;
REVOKE ALL ON FUNCTION public.save_lap_verification_threshold(uuid,integer,text,text,text,text,integer,boolean,uuid,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_lap_verification_threshold(uuid,integer,text,text,text,text,integer,boolean,uuid,text)
  TO service_role;

-- A browser cannot bypass the threshold by calling the verification endpoint
-- directly. This trigger reads the immutable saved-lap snapshot produced by
-- create_lap_verification_request, not the browser's proposed time.
CREATE OR REPLACE FUNCTION public.require_lap_verification_threshold()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  cutoff integer;
BEGIN
  SELECT t.threshold_ms INTO cutoff
  FROM public.lap_verification_thresholds t
  WHERE lower(btrim(t.game)) = lower(btrim(NEW.game))
    AND lower(btrim(t.car_class)) = lower(btrim(NEW.car_class))
    AND lower(btrim(t.track)) = lower(btrim(NEW.track))
    AND t.conditions = NEW.conditions AND t.enabled
  FOR SHARE;
  IF cutoff IS NULL THEN
    RAISE EXCEPTION 'No verification threshold is configured for this lap.';
  END IF;
  IF NEW.lap_ms > cutoff THEN
    RAISE EXCEPTION 'This lap does not require verification.';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.require_lap_verification_threshold() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.require_lap_verification_threshold() TO service_role;
DROP TRIGGER IF EXISTS require_lap_verification_threshold ON public.lap_verification_requests;
CREATE TRIGGER require_lap_verification_threshold
BEFORE INSERT ON public.lap_verification_requests
FOR EACH ROW EXECUTE FUNCTION public.require_lap_verification_threshold();

-- The only approved starting threshold. Never overwrite a staff-edited value.
INSERT INTO public.lap_verification_thresholds (game,car_class,track,conditions,threshold_ms)
VALUES ('Assetto Corsa Competizione','GT3','Brands Hatch','Dry',82200)
ON CONFLICT DO NOTHING;

COMMIT;
SELECT true AS lap_thresholds_ready;
