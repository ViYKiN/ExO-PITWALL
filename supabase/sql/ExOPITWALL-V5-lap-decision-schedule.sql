-- Retry only unfinished Discord delivery. Uses the existing role sync secret;
-- no new secret is required. The reviewer action also starts delivery immediately.
SELECT cron.schedule(
  'exopitwall-lap-decision-sync',
  '* * * * *',
  $job$
    SELECT net.http_post(
      url := 'https://hjbkkiliaqqlygqlxkvz.supabase.co/functions/v1/discord-verification',
      headers := jsonb_build_object(
        'Content-Type','application/json',
        'x-exo-role-sync', (SELECT decrypted_secret FROM vault.decrypted_secrets
                           WHERE name = 'DISCORD_ROLE_SYNC_SECRET')
      ),
      body := '{"action":"finalize"}'::jsonb,
      timeout_milliseconds := 60000
    )
    WHERE EXISTS (SELECT 1 FROM public.lap_verification_attempts
      WHERE status IN ('approved','rejected') AND decision_completed_at IS NULL
        AND decision_next_attempt_at <= now()
        AND (decision_lease_until IS NULL OR decision_lease_until <= now()))
      AND EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'DISCORD_ROLE_SYNC_SECRET'
        AND decrypted_secret ~ '^[A-Za-z0-9+/]{43}=$');
  $job$
);
SELECT jobid, jobname, schedule, active FROM cron.job
WHERE jobname = 'exopitwall-lap-decision-sync';
