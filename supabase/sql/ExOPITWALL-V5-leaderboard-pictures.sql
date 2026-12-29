-- Phase 3. Apply only after separate approval, following member access and picture reports.
-- Keep the public leaderboard and directory identifiers separate.
BEGIN;
CREATE OR REPLACE FUNCTION public.exo_leaderboard_pictures(p_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE result jsonb;
BEGIN
  IF public.exo_member_profiles_allowed() IS NOT TRUE THEN
    RAISE EXCEPTION 'Registered member access required.';
  END IF;
  -- One leaderboard page at most.
  IF cardinality(p_ids) > 40 THEN RAISE EXCEPTION 'Too many drivers.'; END IF;
  SELECT coalesce(jsonb_object_agg(d.driver_id::text, p.image), '{}'::jsonb)
  INTO result
  FROM (
    SELECT DISTINCT driver_id, user_id, driver_name
    FROM public.leaderboard_eligible_laps WHERE driver_id = ANY(p_ids)
  ) d
  JOIN public.member_driver_profiles m ON m.user_id = d.user_id
    AND m.display_mode = 'driver_name' AND m.display_name = d.driver_name
  JOIN public.member_profile_pictures p ON p.user_id = d.user_id
  WHERE p.image IS NOT NULL AND NOT public.driver_is_restricted(d.user_id,'full');
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.exo_leaderboard_pictures(uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_leaderboard_pictures(uuid[]) TO authenticated;
COMMIT;
