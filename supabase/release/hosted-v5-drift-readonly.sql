-- Targeted follow-up to the V5 hosted inventory. Read-only catalog metadata only;
-- no account rows or credentials. Export the result as CSV.
WITH details AS (
 SELECT 'columns' AS kind, 'public.'||c.relname AS object_name,
        string_agg(a.attname||' '||pg_catalog.format_type(a.atttypid,a.atttypmod)||
                   CASE WHEN a.attnotnull THEN ' NOT NULL' ELSE '' END,
                   '; ' ORDER BY a.attnum) AS detail
 FROM pg_catalog.pg_class c
 JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
 WHERE n.nspname='public' AND c.relname IN
   ('leaderboard_laps','lap_verification_thresholds','exo_teams','exo_team_members')
 GROUP BY c.relname
 UNION ALL
 SELECT 'function', 'public.'||p.proname||'('||pg_catalog.pg_get_function_identity_arguments(p.oid)||')',
        pg_catalog.pg_get_functiondef(p.oid)
 FROM pg_catalog.pg_proc p
 JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.proname IN
   ('claim_private_ticket_access_checks','profile_picture_rules_version')
)
SELECT kind,object_name,detail FROM details ORDER BY kind,object_name;
