-- ExOPITWALL V5: durable Discord website-role synchronisation.
-- Existing Discord link rows are preserved. No Discord requests are sent by this SQL.
BEGIN;

CREATE TABLE IF NOT EXISTS public.discord_role_jobs (
  discord_user_id text PRIMARY KEY CHECK (discord_user_id ~ '^[1-9][0-9]{0,19}$'),
  desired_linked boolean NOT NULL,
  revision bigint NOT NULL DEFAULT 1,
  next_run_at timestamptz NOT NULL DEFAULT now(),
  lease_token uuid,
  lease_until timestamptz,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'synced', 'waiting_for_server', 'waiting_for_rules', 'retry')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((lease_token IS NULL) = (lease_until IS NULL))
);

ALTER TABLE public.discord_role_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.discord_role_jobs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.discord_role_jobs TO service_role;

CREATE INDEX IF NOT EXISTS discord_role_jobs_due_idx
  ON public.discord_role_jobs (next_run_at);

-- Queue both new account links and removals, including cascaded account deletion.
-- An active worker retains its lease when a link changes; a newer revision is queued.
CREATE OR REPLACE FUNCTION public.queue_discord_website_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  target_id text;
  linked boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    target_id := NEW.discord_user_id;
    linked := true;
  ELSE
    target_id := OLD.discord_user_id;
    linked := false;
  END IF;

  INSERT INTO public.discord_role_jobs AS j (discord_user_id, desired_linked)
  VALUES (target_id, linked)
  ON CONFLICT (discord_user_id) DO UPDATE SET
    desired_linked = EXCLUDED.desired_linked,
    revision = j.revision + 1,
    next_run_at = now(),
    status = 'pending',
    attempts = 0,
    last_error = NULL,
    updated_at = now();

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.queue_discord_website_role() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS discord_website_role_change ON public.discord_links;
CREATE TRIGGER discord_website_role_change
AFTER INSERT OR DELETE ON public.discord_links
FOR EACH ROW EXECUTE FUNCTION public.queue_discord_website_role();

-- Called by the server-side worker only. Lock one due job for up to 120 seconds.
-- A crashed worker can be recovered when its lease expires.
CREATE OR REPLACE FUNCTION public.claim_discord_role_job()
RETURNS SETOF public.discord_role_jobs
LANGUAGE sql
SET search_path = ''
AS $$
  WITH candidate AS (
    SELECT discord_user_id
    FROM public.discord_role_jobs
    WHERE next_run_at <= now()
      AND (lease_until IS NULL OR lease_until <= now())
    ORDER BY next_run_at, discord_user_id
    LIMIT 1
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.discord_role_jobs AS j
     SET lease_token = gen_random_uuid(),
         lease_until = now() + interval '120 seconds',
         updated_at = now()
    FROM candidate
   WHERE j.discord_user_id = candidate.discord_user_id
  RETURNING j.*;
$$;

REVOKE ALL ON FUNCTION public.claim_discord_role_job() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_discord_role_job() TO service_role;

-- Finish only the claimed job; if the account changed during work, schedule it again.
CREATE OR REPLACE FUNCTION public.finish_discord_role_job(
  p_discord_id text,
  p_lease uuid,
  p_revision bigint,
  p_status text,
  p_delay_seconds integer,
  p_error text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  job public.discord_role_jobs%ROWTYPE;
BEGIN
  IF p_status IS NULL OR p_status NOT IN
     ('synced', 'waiting_for_server', 'waiting_for_rules', 'retry') THEN
    RAISE EXCEPTION 'Invalid role sync result';
  END IF;

  SELECT * INTO job FROM public.discord_role_jobs
  WHERE discord_user_id = p_discord_id AND lease_token = p_lease
  FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  IF job.revision <> p_revision THEN
    UPDATE public.discord_role_jobs SET
      lease_token = NULL, lease_until = NULL,
      next_run_at = now(), status = 'pending',
      updated_at = now()
    WHERE discord_user_id = p_discord_id;
  ELSIF NOT job.desired_linked AND p_status = 'synced' THEN
    -- Successful unlink cleanup: discard the obsolete Discord identifier.
    DELETE FROM public.discord_role_jobs WHERE discord_user_id = p_discord_id;
  ELSE
    UPDATE public.discord_role_jobs SET
      lease_token = NULL, lease_until = NULL,
      status = p_status,
      next_run_at = now() + make_interval(secs =>
        greatest(15, least(3600, coalesce(p_delay_seconds, 60)))),
      attempts = CASE WHEN p_status = 'retry'
        THEN least(attempts + 1, 1000) ELSE 0 END,
      last_error = CASE WHEN p_status = 'retry' THEN left(p_error, 200) ELSE NULL END,
      updated_at = now()
    WHERE discord_user_id = p_discord_id;
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.finish_discord_role_job(text, uuid, bigint, text, integer, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_discord_role_job(text, uuid, bigint, text, integer, text)
  TO service_role;

-- Include accounts that linked Discord before this update.
INSERT INTO public.discord_role_jobs (discord_user_id, desired_linked)
SELECT discord_user_id, true FROM public.discord_links
ON CONFLICT (discord_user_id) DO NOTHING;

COMMIT;

SELECT
  (SELECT count(*) FROM public.discord_links) AS linked_accounts,
  (SELECT count(*) FROM public.discord_role_jobs) AS queued_accounts;
