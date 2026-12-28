-- TEST ONLY. Use psql on a NEW EMPTY local PostgreSQL 15+ database named
-- exo_team_test_... . Never run on hosted Supabase or production.
-- Requires a local superuser because it creates test roles and schemas.
\set ON_ERROR_STOP on
DO $$ BEGIN
 IF current_database() NOT LIKE 'exo_team_test_%' OR to_regclass('auth.users') IS NOT NULL
 THEN RAISE EXCEPTION 'Use a new empty local exo_team_test_ database only.'; END IF;
END $$;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END $$;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY,is_anonymous boolean DEFAULT false);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated,anon;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated,anon;
CREATE TABLE public.driver_profiles(user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,driver_name text,gamertags jsonb);
CREATE TABLE public.member_driver_profiles(user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,public_id uuid UNIQUE,display_name text,nationality text DEFAULT '',platforms jsonb DEFAULT '[]',primary_simulator text DEFAULT '');
CREATE TABLE public.driver_data(user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,records jsonb);
CREATE TABLE public.leaderboard_visibility(user_id uuid PRIMARY KEY,enabled boolean NOT NULL);
CREATE TABLE public.test_laps(user_id uuid,driver_name text,car text,track text,car_class text,game text,platform text,conditions text,lap_ms integer,verified boolean);
CREATE VIEW public.leaderboard_eligible_laps AS SELECT l.* FROM public.test_laps l JOIN public.leaderboard_visibility v USING(user_id) WHERE v.enabled;
CREATE TABLE public.test_suspended(user_id uuid PRIMARY KEY);
CREATE FUNCTION public.driver_is_restricted(p_user_id uuid,p_feature text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT EXISTS(SELECT 1 FROM public.test_suspended WHERE user_id=p_user_id) $$;
CREATE FUNCTION public.exo_member_profiles_allowed() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT EXISTS(SELECT 1 FROM auth.users WHERE id=auth.uid() AND NOT is_anonymous) AND NOT public.driver_is_restricted(auth.uid(),'full') $$;
GRANT SELECT,UPDATE ON public.driver_profiles,public.driver_data TO authenticated;
INSERT INTO auth.users(id) SELECT ('00000000-0000-4000-8000-00000000000'||n)::uuid FROM generate_series(1,6) n;
UPDATE auth.users SET is_anonymous=true WHERE id='00000000-0000-4000-8000-000000000005';
INSERT INTO public.driver_profiles SELECT id,'Driver '||right(id::text,1),'{}'::jsonb FROM auth.users;
INSERT INTO public.member_driver_profiles(user_id,public_id,display_name) SELECT id,('10000000-0000-4000-8000-00000000000'||right(id::text,1))::uuid,'Driver '||right(id::text,1) FROM auth.users;
INSERT INTO public.leaderboard_visibility SELECT id,true FROM auth.users;
INSERT INTO public.test_laps SELECT id,'Driver','Car','Spa','GT3','Assetto Corsa Competizione','PC','Dry',140000,false FROM auth.users WHERE NOT is_anonymous;
INSERT INTO public.driver_data SELECT id,'[]'::jsonb FROM auth.users;
\ir ../sql/ExOPITWALL-V5-team-hub-stage1.sql
\ir ../sql/ExOPITWALL-V5-team-hub-followup.sql
BEGIN;
-- Check the actual SQL content policy (not the JS implementation).
DO $$ BEGIN
 IF public.exo_no_promotion('https://example.com') OR public.exo_no_promotion('discord [dot] gg / test') OR public.exo_no_promotion('follow me on Twitch')
 OR public.exo_no_promotion('Twitch: driver') OR NOT public.exo_no_promotion('B.Grol') OR NOT public.exo_no_promotion('GT3 practice and endurance driving') THEN RAISE EXCEPTION 'SQL content policy mismatch'; END IF;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
DO $$ DECLARE t uuid; BEGIN
 IF has_table_privilege(current_user,'public.exo_teams','SELECT') OR has_table_privilege(current_user,'public.exo_team_members','UPDATE')
 OR has_table_privilege(current_user,'public.exo_team_requests','INSERT') THEN RAISE EXCEPTION 'Direct team table privilege leak'; END IF;
 BEGIN
  PERFORM public.exo_team_action('create',p_name=>'Join our Discord',p_tag=>'BAD',p_recruitment=>'applications');
  RAISE EXCEPTION 'unexpected allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'No links, advertising or external promotion are allowed on ExOPITWALL.' THEN RAISE; END IF; END;
 t:=(public.exo_team_action('create',p_name=>'Test Team',p_tag=>'TT',p_about=>'Endurance drivers',p_recruitment=>'applications',p_require_public_laps=>true)->>'teamId')::uuid;
 PERFORM set_config('exo.test.team',t::text,true);
 IF public.exo_team_state()->'membership'->>'role' IS DISTINCT FROM 'owner' THEN RAISE EXCEPTION 'Owner not assigned'; END IF;
 BEGIN
  UPDATE public.driver_profiles SET driver_name='discord.gg/test' WHERE user_id=auth.uid();
  RAISE EXCEPTION 'unexpected allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'No links, advertising or external promotion are allowed on ExOPITWALL.' THEN RAISE; END IF; END;
 BEGIN
  UPDATE public.driver_data SET records='[{"notes":"follow me on Twitch"}]' WHERE user_id=auth.uid();
  RAISE EXCEPTION 'unexpected allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'No links, advertising or external promotion are allowed on ExOPITWALL.' THEN RAISE; END IF; END;
END $$;
-- Follow-up: persistent rules and a link that cannot be used without public laps.
DO $$ DECLARE link jsonb; BEGIN
 IF has_table_privilege(current_user,'public.exo_team_invite_links','SELECT') OR has_table_privilege(current_user,'public.exo_team_logo_rule_acceptance','INSERT') THEN RAISE EXCEPTION 'Follow-up table privilege leak'; END IF;
 IF (public.exo_get_my_team_logo_rules()->>'accepted')::boolean THEN RAISE EXCEPTION 'Unexpected acceptance'; END IF;
 BEGIN
  PERFORM public.exo_team_save_logo(current_setting('exo.test.team')::uuid,'/9j/2Q==',true);
  RAISE EXCEPTION 'unexpected allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'Accept the team logo rules first.' THEN RAISE; END IF; END;
 PERFORM public.exo_accept_team_logo_rules(1);
 IF NOT (public.exo_get_my_team_logo_rules()->>'accepted')::boolean THEN RAISE EXCEPTION 'Acceptance not saved'; END IF;
 link:=public.exo_team_create_invite_link(current_setting('exo.test.team')::uuid);
 PERFORM set_config('exo.test.link',link->>'token',true);
 IF public.exo_team_list_invite_links(current_setting('exo.test.team')::uuid)::text LIKE '%'||(link->>'token')||'%' THEN RAISE EXCEPTION 'Plaintext token leaked in list'; END IF;
 link:=public.exo_team_create_invite_link(current_setting('exo.test.team')::uuid);
 PERFORM public.exo_team_revoke_invite_link((link->>'id')::uuid);
 IF public.exo_team_preview_invite_link(link->>'token') IS NOT NULL THEN RAISE EXCEPTION 'Cancelled link available'; END IF;
END $$;
RESET ROLE;
UPDATE public.leaderboard_visibility SET enabled=false WHERE user_id='00000000-0000-4000-8000-000000000006';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000006',true);
DO $$ BEGIN
 IF (public.exo_get_my_team_logo_rules()->>'accepted')::boolean THEN RAISE EXCEPTION 'Acceptance shared across users'; END IF;
 BEGIN
  PERFORM public.exo_team_accept_invite_link(current_setting('exo.test.link'));
  RAISE EXCEPTION 'unexpected allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'This team requires at least one publicly shared eligible lap.' THEN RAISE; END IF; END;
END $$;
RESET ROLE;
UPDATE public.leaderboard_visibility SET enabled=true WHERE user_id='00000000-0000-4000-8000-000000000006';
SET LOCAL ROLE authenticated;
SELECT public.exo_team_accept_invite_link(current_setting('exo.test.link'));
DO $$ BEGIN
 IF public.exo_team_state()->'membership'->>'role' IS DISTINCT FROM 'driver' THEN RAISE EXCEPTION 'Link did not assign driver'; END IF;
 IF public.exo_team_preview_invite_link(current_setting('exo.test.link')) IS NOT NULL THEN RAISE EXCEPTION 'Used link still available'; END IF;
 BEGIN
  PERFORM public.exo_team_create_invite_link(current_setting('exo.test.team')::uuid);
  RAISE EXCEPTION 'unexpected allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'Team management permission required.' THEN RAISE; END IF; END;
END $$;
-- Driver 2 applies; unrelated driver 3 must not be able to read/accept the application.
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
SELECT public.exo_team_action('apply',p_team=>current_setting('exo.test.team')::uuid,p_experience=>'Experienced',p_format=>'Both');
SELECT set_config('exo.test.req',public.exo_team_state()->'requests'->0->>'id',true);
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
DO $$ BEGIN
 IF jsonb_array_length(public.exo_team_detail(current_setting('exo.test.team')::uuid)->'requests')<>0 THEN RAISE EXCEPTION 'Request privacy leak'; END IF;
 BEGIN
  PERFORM public.exo_team_action('accept_request',p_request=>current_setting('exo.test.req')::uuid);
  RAISE EXCEPTION 'unexpected allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'Request permission required.' THEN RAISE; END IF; END;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
RESET ROLE;
UPDATE public.leaderboard_visibility SET enabled=false WHERE user_id='00000000-0000-4000-8000-000000000002';
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF (public.exo_public_driver_laps('10000000-0000-4000-8000-000000000002')->>'total')::integer<>0 THEN RAISE EXCEPTION 'Private lap leak'; END IF;
 BEGIN
  PERFORM public.exo_team_action('accept_request',p_request=>current_setting('exo.test.req')::uuid);
  RAISE EXCEPTION 'unexpected allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'This team requires at least one publicly shared eligible lap.' THEN RAISE; END IF; END;
END $$;
RESET ROLE;
UPDATE public.leaderboard_visibility SET enabled=true WHERE user_id='00000000-0000-4000-8000-000000000002';
SET LOCAL ROLE authenticated;
SELECT public.exo_team_action('accept_request',p_request=>current_setting('exo.test.req')::uuid);
SELECT public.exo_team_action('set_role',p_team=>current_setting('exo.test.team')::uuid,p_driver=>'10000000-0000-4000-8000-000000000002',p_role=>'manager');
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
DO $$ BEGIN
 IF public.exo_team_state()->'membership'->>'role' IS DISTINCT FROM 'manager' THEN RAISE EXCEPTION 'Manager not assigned'; END IF;
END $$;
SELECT public.exo_team_action('invite',p_team=>current_setting('exo.test.team')::uuid,p_driver=>'10000000-0000-4000-8000-000000000003');
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
SELECT public.exo_team_action('accept_request',p_request=>(public.exo_team_state()->'requests'->0->>'id')::uuid);
DO $$ BEGIN
 IF public.exo_team_state()->'membership'->>'role' IS DISTINCT FROM 'driver' THEN RAISE EXCEPTION 'Invited driver not assigned'; END IF;
 BEGIN
  PERFORM public.exo_team_action('remove',p_team=>current_setting('exo.test.team')::uuid,p_driver=>'10000000-0000-4000-8000-000000000002');
  RAISE EXCEPTION 'unexpected allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'Team management permission required.' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.exo_team_action('create',p_name=>'Another team',p_tag=>'OTHER',p_recruitment=>'invite_only');
  RAISE EXCEPTION 'unexpected allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'Leave your current team before joining another.' THEN RAISE; END IF; END;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
DO $$ BEGIN
 BEGIN
  PERFORM public.exo_team_action('set_role',p_team=>current_setting('exo.test.team')::uuid,p_driver=>'10000000-0000-4000-8000-000000000003',p_role=>'manager');
  RAISE EXCEPTION 'unexpected allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'Only the team owner can change roles.' THEN RAISE; END IF; END;
END $$;
SELECT public.exo_team_action('update',p_team=>current_setting('exo.test.team')::uuid,p_name=>'Test Team',p_tag=>'TT',p_recruitment=>'invite_only');
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
DO $$ BEGIN
 BEGIN
  PERFORM public.exo_team_action('apply',p_team=>current_setting('exo.test.team')::uuid,p_experience=>'Experienced',p_format=>'Both');
  RAISE EXCEPTION 'unexpected allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'This team is not accepting applications.' THEN RAISE; END IF; END;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
DO $$ BEGIN
 BEGIN PERFORM public.exo_team_list(); RAISE EXCEPTION 'unexpected allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'Registered member access required.' THEN RAISE; END IF; END;
END $$;
RESET ROLE;
INSERT INTO public.test_suspended(user_id) VALUES('00000000-0000-4000-8000-000000000004');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
DO $$ BEGIN
 BEGIN PERFORM public.exo_team_state(); RAISE EXCEPTION 'unexpected allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'Registered member access required.' THEN RAISE; END IF; END;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
SELECT public.exo_team_action('transfer',p_team=>current_setting('exo.test.team')::uuid,p_driver=>'10000000-0000-4000-8000-000000000002');
DO $$ BEGIN
 IF public.exo_team_state()->'membership'->>'role' IS DISTINCT FROM 'manager' THEN RAISE EXCEPTION 'Old owner not demoted'; END IF;
 BEGIN PERFORM public.exo_team_action('disband',p_team=>current_setting('exo.test.team')::uuid); RAISE EXCEPTION 'unexpected allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'Only the team owner can disband the team.' THEN RAISE; END IF; END;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
SELECT public.exo_team_action('disband',p_team=>current_setting('exo.test.team')::uuid);
DO $$ BEGIN
 IF public.exo_team_state()->'membership' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'Disband did not remove membership'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
SELECT 'Team Hub isolated database tests passed' AS result;
