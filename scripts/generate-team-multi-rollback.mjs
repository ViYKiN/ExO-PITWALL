import {readFileSync,writeFileSync} from 'node:fs'
const root=new URL('../',import.meta.url)
const read=path=>readFileSync(new URL(path,root),'utf8')
const bootstrap=read('supabase/tests/team-hub-stage1-isolated.sql').split('\nBEGIN;')[0]
const pro=read('supabase/sql/ExOPITWALL-V5-driver-pro-strategy.sql')
const membership=read('supabase/sql/ExOPITWALL-V5-driver-pro-membership.sql')
const table=pro.slice(pro.indexOf('CREATE TABLE public.exo_driver_pro_entitlements'),pro.indexOf('ALTER TABLE public.exo_driver_pro_entitlements'))
const start=membership.indexOf('CREATE FUNCTION public.exo_driver_pro_badge_for')
const badge=membership.slice(start,membership.indexOf('REVOKE ALL ON FUNCTION public.exo_driver_pro_badge_for',start))
const migration=read('supabase/sql/ExOPITWALL-V5-team-multi-membership.sql').replace(/^.*?\nBEGIN;\n/s,'').replace(/\nCOMMIT;\s*$/,'')
const checks=`\nDO $$ DECLARE first_team uuid; second_team uuid; result jsonb; BEGIN
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
 first_team:=(public.exo_team_action('create',p_name=>'Basic One',p_tag=>'BONE',p_recruitment=>'applications')->>'teamId')::uuid;
 BEGIN
  PERFORM public.exo_team_action('create',p_name=>'Basic Two',p_tag=>'BTWO',p_recruitment=>'applications');
  RAISE EXCEPTION 'BASIC created two teams';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Team membership limit reached.' AND SQLERRM<>'Team ownership limit reached.' THEN RAISE; END IF; END;
 INSERT INTO public.exo_driver_pro_entitlements(user_id,granted_at,expires_at,source) VALUES('00000000-0000-4000-8000-000000000001',now()-interval '30 days',now()+interval '30 days','subscription');
 second_team:=(public.exo_team_action('create',p_name=>'Pro Two',p_tag=>'PTWO',p_recruitment=>'applications')->>'teamId')::uuid;
 result:=public.exo_team_state();
 IF (SELECT count(*) FROM jsonb_array_elements(result->'memberships') m WHERE m->>'role'='owner' AND ((m->>'name'='Basic One' AND m->>'tag'='BONE') OR (m->>'name'='Pro Two' AND m->>'tag'='PTWO')))<>2 THEN RAISE EXCEPTION 'Owned team labels missing'; END IF;
 IF public.exo_team_detail(first_team)->>'name'<>'Basic One' OR public.exo_team_detail(second_team)->>'name'<>'Pro Two' THEN RAISE EXCEPTION 'Switching owned team details failed'; END IF;
 PERFORM set_config('exo.multi.first',first_team::text,true);
 INSERT INTO public.exo_driver_pro_entitlements(user_id,granted_at,expires_at,source) VALUES('00000000-0000-4000-8000-000000000002',now()-interval '30 days',now()+interval '30 days','subscription');
 INSERT INTO public.exo_team_members(user_id,team_id,role) VALUES('00000000-0000-4000-8000-000000000002',first_team,'driver');
 result:=public.exo_team_state();
 IF jsonb_array_length(result->'memberships')<>2 OR result->>'memberLimit'<>'2' THEN RAISE EXCEPTION 'PRO two-team state missing'; END IF;
 BEGIN
  PERFORM public.exo_team_action('create',p_name=>'Pro Three',p_tag=>'PTHREE',p_recruitment=>'applications');
  RAISE EXCEPTION 'PRO created three teams';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Team membership limit reached.' AND SQLERRM<>'Team ownership limit reached.' THEN RAISE; END IF; END;
 UPDATE public.exo_driver_pro_entitlements SET expires_at=now()-interval '1 hour' WHERE user_id='00000000-0000-4000-8000-000000000001';
 IF (public.exo_team_policy(first_team)->>'status')<>'grace' OR (public.exo_team_policy(second_team)->>'status')<>'grace' THEN RAISE EXCEPTION 'Downgrade grace missing'; END IF;
 BEGIN
  PERFORM public.exo_team_action('invite',p_team=>first_team,p_driver=>'10000000-0000-4000-8000-000000000002');
  RAISE EXCEPTION 'Grace admitted a new driver';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Admissions are paused during the team grace period.' THEN RAISE; END IF; END;
 UPDATE public.exo_driver_pro_entitlements SET expires_at=now()-interval '8 days' WHERE user_id='00000000-0000-4000-8000-000000000001';
 IF (public.exo_team_policy(first_team)->>'status')<>'suspended' OR (public.exo_team_policy(second_team)->>'status')<>'suspended' THEN RAISE EXCEPTION 'Team suspension missing'; END IF;
 IF public.exo_team_detail(first_team)->'requests'<>'[]'::jsonb THEN RAISE EXCEPTION 'Suspended team workspace leaked'; END IF;
 BEGIN
  PERFORM public.exo_team_action('update',p_team=>first_team,p_name=>'Changed',p_tag=>'CHANGED',p_recruitment=>'applications');
  RAISE EXCEPTION 'Suspended team updated';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Team suspended pending eligible PRO ownership.' THEN RAISE; END IF; END;
 PERFORM public.exo_team_action('transfer',p_team=>first_team,p_driver=>'10000000-0000-4000-8000-000000000002');
 IF (public.exo_team_policy(first_team)->>'status')<>'active' OR (public.exo_team_policy(second_team)->>'status')<>'suspended' THEN RAISE EXCEPTION 'Transfer recovery or remaining suspension failed'; END IF;
 UPDATE public.exo_driver_pro_entitlements SET granted_at=now()-interval '1 minute',expires_at=now()+interval '30 days',revoked_at=NULL WHERE user_id='00000000-0000-4000-8000-000000000001';
 IF (public.exo_team_policy(second_team)->>'status')<>'active' THEN RAISE EXCEPTION 'Renewal did not restore access'; END IF;
 INSERT INTO public.exo_team_members(user_id,team_id,role) SELECT ('00000000-0000-4000-8000-00000000000'||n)::uuid,first_team,'driver' FROM generate_series(3,6) n;
 UPDATE public.exo_driver_pro_entitlements SET expires_at=now()-interval '1 hour' WHERE user_id='00000000-0000-4000-8000-000000000002';
 IF (public.exo_team_policy(first_team)->>'status')<>'grace' OR (public.exo_team_policy(second_team)->>'status')<>'active' THEN RAISE EXCEPTION 'Over-capacity downgrade did not isolate affected team'; END IF;
 UPDATE public.exo_driver_pro_entitlements SET expires_at=now()-interval '8 days' WHERE user_id='00000000-0000-4000-8000-000000000002';
 IF (public.exo_team_policy(first_team)->>'status')<>'suspended' THEN RAISE EXCEPTION 'Over-capacity team did not suspend'; END IF;
 UPDATE public.exo_driver_pro_entitlements SET granted_at=now()-interval '1 minute',expires_at=now()+interval '30 days' WHERE user_id='00000000-0000-4000-8000-000000000002';
 IF (public.exo_team_policy(first_team)->>'status')<>'active' THEN RAISE EXCEPTION 'Over-capacity team renewal failed'; END IF;
 INSERT INTO public.exo_driver_pro_entitlements(user_id,granted_at,expires_at,source) VALUES('00000000-0000-4000-8000-000000000003',now()-interval '30 days',now()+interval '30 days','subscription');
 INSERT INTO public.exo_team_members(user_id,team_id,role) VALUES('00000000-0000-4000-8000-000000000003',second_team,'driver');
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
 UPDATE public.exo_driver_pro_entitlements SET expires_at=now()-interval '1 hour' WHERE user_id='00000000-0000-4000-8000-000000000003';
 IF (public.exo_team_member_state(auth.uid(),second_team)->>'status')<>'grace' THEN RAISE EXCEPTION 'Regular membership grace missing'; END IF;
 PERFORM public.exo_team_choose_basic_membership(first_team);
 UPDATE public.exo_driver_pro_entitlements SET expires_at=now()-interval '8 days' WHERE user_id='00000000-0000-4000-8000-000000000003';
 IF (public.exo_team_member_state(auth.uid(),second_team)->>'status')<>'suspended' OR (public.exo_team_policy(second_team)->>'status')<>'active' THEN RAISE EXCEPTION 'Excess regular membership was not independently suspended'; END IF;
 PERFORM public.exo_team_action('leave',p_team=>second_team);
 IF (SELECT count(*) FROM public.exo_team_members WHERE user_id=auth.uid())<>1 THEN RAISE EXCEPTION 'Suspended member could not leave'; END IF;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
DO $$ BEGIN
 IF has_table_privilege(current_user,'public.exo_team_members','INSERT') OR has_table_privilege(current_user,'public.exo_team_downgrades','SELECT')
 THEN RAISE EXCEPTION 'Direct team or downgrade table access leaked'; END IF;
 BEGIN
  PERFORM public.exo_team_choose_basic_membership(current_setting('exo.multi.first')::uuid);
  RAISE EXCEPTION 'Unauthorised member changed retention';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'No excess membership to choose.' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.exo_team_action('update',p_team=>current_setting('exo.multi.first')::uuid,p_name=>'Hijack',p_tag=>'HIJACK',p_recruitment=>'applications');
  RAISE EXCEPTION 'Unauthorised team update';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Team management permission required.' THEN RAISE; END IF; END;
END $$;
RESET ROLE;
ROLLBACK;
SELECT 'Team multi-membership rollback passed' AS result;
`
writeFileSync(new URL('supabase/tests/team-multi-rollback.sql',root),bootstrap+'\n'+table+badge+'\n\\ir ../sql/ExOPITWALL-V5-team-capacity.sql\nBEGIN;\n'+migration+checks)
