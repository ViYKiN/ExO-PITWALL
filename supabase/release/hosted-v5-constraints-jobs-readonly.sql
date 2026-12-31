-- Final V5 reconciliation check. Read-only: constraint definitions and cron job
-- names/schedules only. Does not return job commands, secrets or account rows.
SELECT 'constraint' AS kind,
       'public.lap_verification_thresholds.'||c.conname AS object_name,
       pg_catalog.pg_get_constraintdef(c.oid) AS detail
FROM pg_catalog.pg_constraint c
WHERE c.conrelid='public.lap_verification_thresholds'::regclass
UNION ALL
SELECT 'cron', j.jobname,
       j.schedule || ' | active=' || j.active::text
FROM cron.job j
WHERE j.jobname LIKE 'exopitwall-%'
ORDER BY kind,object_name;
