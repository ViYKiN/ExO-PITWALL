-- ExOPITWALL V5: derive Verified Driver from approved evidence and the current link.
-- Reuse the established role job queue and scheduler. No Discord calls in this migration.
BEGIN;

CREATE OR REPLACE FUNCTION public.discord_role_verification_eligible(p_discord_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.discord_links l
    JOIN public.lap_verification_requests v
      ON v.user_id = l.user_id AND v.discord_user_id = l.discord_user_id
    WHERE l.discord_user_id = p_discord_id
      AND v.status = 'approved'
  );
$$;

REVOKE ALL ON FUNCTION public.discord_role_verification_eligible(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.discord_role_verification_eligible(text)
  TO service_role;

-- Approval, revocation or deletion of an approved lap invalidate any in-flight
-- role job. Do not change desired_linked or the active lease: the existing link
-- trigger owns the link state, and finish_discord_role_job handles revisions.
-- The original link trigger and backfill already maintain a job for each link.
CREATE OR REPLACE FUNCTION public.queue_discord_lap_role_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  target_id text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'approved' THEN RETURN NULL; END IF;
    target_id := NEW.discord_user_id;
  ELSIF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'approved' THEN RETURN NULL; END IF;
    target_id := OLD.discord_user_id;
  ELSE
    IF (OLD.status = 'approved') = (NEW.status = 'approved') THEN
      RETURN NULL;
    END IF;
    -- The request's user_id and discord_user_id are immutable.
    target_id := NEW.discord_user_id;
  END IF;

  UPDATE public.discord_role_jobs
  SET revision = revision + 1,
      next_run_at = now(),
      status = 'pending',
      attempts = 0,
      last_error = NULL,
      updated_at = now()
  WHERE discord_user_id = target_id AND desired_linked = true;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.queue_discord_lap_role_change()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS discord_lap_role_change ON public.lap_verification_requests;
CREATE TRIGGER discord_lap_role_change
AFTER INSERT OR UPDATE OF status OR DELETE ON public.lap_verification_requests
FOR EACH ROW EXECUTE FUNCTION public.queue_discord_lap_role_change();

-- Recheck every existing linked account once, including any pre-existing approvals.
-- Do not disturb jobs created by a concurrent unlink.
UPDATE public.discord_role_jobs
SET revision = revision + 1,
    next_run_at = now(),
    status = 'pending',
    attempts = 0,
    last_error = NULL,
    updated_at = now()
WHERE desired_linked = true;

COMMIT;
SELECT true AS verified_driver_role_ready;
