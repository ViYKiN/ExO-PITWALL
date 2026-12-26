-- Requires the previously configured Discord role automation secret in Vault.
SELECT cron.schedule(
  'exopitwall-community-sync',
  '*/2 * * * *',
  $job$
    SELECT net.http_post(
      url := 'https://hjbkkiliaqqlygqlxkvz.supabase.co/functions/v1/discord-community-sync',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-exo-role-sync', (
          SELECT decrypted_secret
          FROM vault.decrypted_secrets
          WHERE name = 'DISCORD_ROLE_SYNC_SECRET'
        )
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 60000
    );
  $job$
);
