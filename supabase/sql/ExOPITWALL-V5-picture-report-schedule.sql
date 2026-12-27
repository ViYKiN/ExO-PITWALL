-- Use the existing secret stored in Edge Function secrets and Vault.
SELECT cron.schedule('exopitwall-picture-report-notifications','* * * * *',$job$
 SELECT net.http_post(
 url:='https://hjbkkiliaqqlygqlxkvz.supabase.co/functions/v1/member-support',
 headers:=jsonb_build_object('Content-Type','application/json','x-exo-role-sync',(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='DISCORD_ROLE_SYNC_SECRET')),
 body:='{"action":"notify"}'::jsonb,timeout_milliseconds:=60000)
 WHERE EXISTS (SELECT 1 FROM public.profile_picture_reports WHERE status='pending' AND notification_id IS NULL AND notify_after<=now() AND (notify_lease_until IS NULL OR notify_lease_until<=now()))
 AND EXISTS(SELECT 1 FROM vault.decrypted_secrets WHERE name='DISCORD_ROLE_SYNC_SECRET');
$job$);
SELECT cron.schedule('exopitwall-picture-evidence-cleanup','15 4 * * *',$job$
 SELECT public.prune_picture_report_evidence();
$job$);
SELECT jobname,schedule,active FROM cron.job WHERE jobname IN ('exopitwall-picture-report-notifications','exopitwall-picture-evidence-cleanup');
