-- Requires DISCORD_ROLE_SYNC_SECRET in both Edge Function secrets and Vault.
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

SELECT cron.schedule(
  'exopitwall-discord-role-sync',
  '* * * * *',
  $job$
    SELECT net.http_post(
      url := 'https://hjbkkiliaqqlygqlxkvz.supabase.co/functions/v1/discord-role-sync',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-exo-role-sync', (
          SELECT decrypted_secret FROM vault.decrypted_secrets
          WHERE name = 'DISCORD_ROLE_SYNC_SECRET'
        )
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 60000
    )
    WHERE EXISTS (
      SELECT 1 FROM public.discord_role_jobs
      WHERE next_run_at <= now()
        AND (lease_until IS NULL OR lease_until <= now())
    )
    AND EXISTS (
      SELECT 1 FROM vault.decrypted_secrets
      WHERE name = 'DISCORD_ROLE_SYNC_SECRET'
        AND decrypted_secret ~ '^[A-Za-z0-9+/]{43}=$'
    );
  $job$
);


SELECT jobid, jobname, schedule, active
FROM cron.job
WHERE jobname = 'exopitwall-discord-role-sync';
