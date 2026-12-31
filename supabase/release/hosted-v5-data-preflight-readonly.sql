-- V5 live-data compatibility preflight. Read-only aggregate counts only;
-- returns no account IDs, names, lap times, credentials or record contents.
WITH team_sizes AS (
 SELECT t.id,t.owner_id,count(m.user_id)::integer AS members,
        public.exo_driver_pro_badge_for(t.owner_id) AS owner_pro
 FROM public.exo_teams t LEFT JOIN public.exo_team_members m ON m.team_id=t.id
 GROUP BY t.id,t.owner_id
), member_sizes AS (
 SELECT m.user_id,count(*)::integer AS teams,
        count(*) FILTER (WHERE m.role='owner')::integer AS owned,
        public.exo_driver_pro_badge_for(m.user_id) AS driver_pro
 FROM public.exo_team_members m GROUP BY m.user_id
)
SELECT 'accounts' AS metric,count(*)::bigint AS total FROM auth.users
UNION ALL SELECT 'personal_best_rows',count(*) FROM public.driver_data WHERE category='personal_bests'
UNION ALL SELECT 'published_profiles',count(*) FROM public.member_driver_profiles
UNION ALL SELECT 'opted_in_leaderboards',count(*) FROM public.leaderboard_visibility WHERE enabled
UNION ALL SELECT 'projected_leaderboard_laps',count(*) FROM public.leaderboard_laps
UNION ALL SELECT 'teams',count(*) FROM public.exo_teams
UNION ALL SELECT 'team_memberships',count(*) FROM public.exo_team_members
UNION ALL SELECT 'basic_teams_over_5',count(*) FROM team_sizes WHERE NOT owner_pro AND members>5
UNION ALL SELECT 'pro_teams_over_50',count(*) FROM team_sizes WHERE owner_pro AND members>50
UNION ALL SELECT 'basic_drivers_over_1_team',count(*) FROM member_sizes WHERE NOT driver_pro AND teams>1
UNION ALL SELECT 'pro_drivers_over_2_teams',count(*) FROM member_sizes WHERE driver_pro AND teams>2
UNION ALL SELECT 'basic_drivers_over_1_owned_team',count(*) FROM member_sizes WHERE NOT driver_pro AND owned>1
ORDER BY metric;
