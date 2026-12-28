-- REVIEW SEPARATELY. Apply only after every live frontend supports profile picture rules versions 1 and 2.
-- Earlier V5 clients only recognize version 1; applying before frontend rollout would disable their picture controls.
BEGIN;
CREATE OR REPLACE FUNCTION public.profile_picture_rules_version()
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT 2 $$;
REVOKE ALL ON FUNCTION public.profile_picture_rules_version() FROM PUBLIC,anon,authenticated;
COMMIT;
SELECT true AS updated_picture_rules_ready;
