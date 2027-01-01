-- Apply before deploying the feedback Edge Function. Stores only per-user rate counters.
CREATE TABLE IF NOT EXISTS public.exo_feedback_rate_limits (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  hour_started_at timestamptz NOT NULL,
  used_count integer NOT NULL CHECK (used_count BETWEEN 1 AND 5),
  last_at timestamptz NOT NULL
);
ALTER TABLE public.exo_feedback_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.exo_feedback_rate_limits FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.exo_claim_feedback_slot(p_user uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE allowed boolean;
BEGIN
  IF p_user IS NULL THEN RETURN false; END IF;
  INSERT INTO public.exo_feedback_rate_limits(user_id,hour_started_at,used_count,last_at)
  VALUES(p_user,now(),1,now())
  ON CONFLICT(user_id) DO UPDATE SET
    hour_started_at = CASE WHEN exo_feedback_rate_limits.hour_started_at <= now() - interval '1 hour'
      THEN now() ELSE exo_feedback_rate_limits.hour_started_at END,
    used_count = CASE WHEN exo_feedback_rate_limits.hour_started_at <= now() - interval '1 hour'
      THEN 1 ELSE exo_feedback_rate_limits.used_count + 1 END,
    last_at = now()
  WHERE exo_feedback_rate_limits.last_at <= now() - interval '60 seconds'
    AND (exo_feedback_rate_limits.hour_started_at <= now() - interval '1 hour'
      OR exo_feedback_rate_limits.used_count < 5)
  RETURNING true INTO allowed;
  RETURN coalesce(allowed,false);
END;
$$;
REVOKE ALL ON FUNCTION public.exo_claim_feedback_slot(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.exo_claim_feedback_slot(uuid) TO service_role;
