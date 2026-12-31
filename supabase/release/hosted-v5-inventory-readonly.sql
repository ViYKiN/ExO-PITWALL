-- V5 hosted schema inventory. Read-only: returns object names and definition hashes,
-- not account rows, credentials, or function bodies. Run in the hosted SQL Editor
-- and export the result as CSV for comparison with the isolated V5 database.
WITH objects AS (
  SELECT 'relation' AS kind,
         n.nspname || '.' || c.relname AS object_name,
         md5(c.relkind::text || '|' || c.relrowsecurity::text || '|' ||
             coalesce((SELECT string_agg(a.attname || ':' || pg_catalog.format_type(a.atttypid,a.atttypmod) || ':' || a.attnotnull::text,
                                         ';' ORDER BY a.attnum)
                       FROM pg_catalog.pg_attribute a
                       WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),'') || '|' ||
             coalesce((SELECT string_agg(pg_catalog.pg_get_constraintdef(k.oid),';' ORDER BY k.conname)
                       FROM pg_catalog.pg_constraint k WHERE k.conrelid=c.oid),'')) AS definition_hash
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m')
  UNION ALL
  SELECT 'function', n.nspname || '.' || p.proname || '(' || pg_catalog.pg_get_function_identity_arguments(p.oid) || ')',
         md5(pg_catalog.pg_get_functiondef(p.oid))
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public'
  UNION ALL
  SELECT 'trigger', n.nspname || '.' || c.relname || '.' || t.tgname,
         md5(pg_catalog.pg_get_triggerdef(t.oid))
  FROM pg_catalog.pg_trigger t
  JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid
  JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND NOT t.tgisinternal
  UNION ALL
  SELECT 'policy', schemaname || '.' || tablename || '.' || policyname,
         md5(coalesce(cmd,'') || '|' || coalesce(qual,'') || '|' || coalesce(with_check,''))
  FROM pg_catalog.pg_policies
)
SELECT kind,object_name,definition_hash
FROM objects
ORDER BY kind,object_name;
