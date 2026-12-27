-- Run after deploying discord-thread-access with JWT verification OFF.
-- Uses the existing role synchronisation secret. No new Discord permissions or tokens.
SELECT cron.schedule('exopitwall-private-ticket-access','*/2 * * * *',$job$
 SELECT net.http_post(
  url:='https://hjbkkiliaqqlygqlxkvz.supabase.co/functions/v1/discord-thread-access',
  headers:=jsonb_build_object('Content-Type','application/json','x-exo-role-sync',(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='DISCORD_ROLE_SYNC_SECRET')),
  body:='{}'::jsonb,timeout_milliseconds:=60000)
 WHERE EXISTS(SELECT 1 FROM vault.decrypted_secrets WHERE name='DISCORD_ROLE_SYNC_SECRET');
$job$);
SELECT jobname,schedule,active FROM cron.job WHERE jobname='exopitwall-private-ticket-access';
