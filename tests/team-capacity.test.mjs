// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {TEAM_CAPACITY_LIMITS,teamCapacityView} from '../src/teamCapacity.js'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/\r\n/g,'\n')
const migration=read('supabase/sql/ExOPITWALL-V5-team-capacity.sql')
test('capacity uses confirmed owner tier and actual counts, including the owner',()=>{
 assert.deepEqual(TEAM_CAPACITY_LIMITS,{BASIC:5,PRO:50})
 assert.deepEqual(teamCapacityView({tier:'PRO',limit:50,members:12}),{tier:'PRO',limit:50,members:12,spaces:38,full:false,over:false,percent:24})
 assert.deepEqual(teamCapacityView({tier:'BASIC',limit:5,members:5}),{tier:'BASIC',limit:5,members:5,spaces:0,full:true,over:false,percent:100})
 assert.deepEqual(teamCapacityView({tier:'BASIC',limit:5,members:50}),{tier:'BASIC',limit:5,members:50,spaces:0,full:true,over:true,percent:100})
 assert.equal(teamCapacityView({tier:'PRO',limit:50,members:49}).spaces,1)
 for(const bad of [undefined,null,{}, {tier:'PRO',limit:50,members:-1},{tier:'PRO',limit:0,members:1},{tier:'PRO',limit:50,members:'12'},{tier:'standard',limit:5,members:1}])assert.equal(teamCapacityView(bad),null)
})
test('server guard serializes actual admissions without changing membership or entitlement grants',()=>{
 assert.match(migration,/exo_driver_pro_badge_for\(t.owner_id\)/)
 assert.match(migration,/THEN 50 ELSE 5 END/)
 assert.match(migration,/count\(\*\) FROM public.exo_team_members m WHERE m.team_id=t.id/)
 assert.match(migration,/UPDATE public.exo_teams SET updated_at=updated_at WHERE id=NEW.team_id/)
 for(const [trigger,table] of [['members','exo_team_members'],['requests','exo_team_requests'],['links','exo_team_invite_links']])assert.match(migration,new RegExp('CREATE TRIGGER exo_team_capacity_'+trigger+' BEFORE INSERT[^\\n]* ON public\\.'+table))
 assert.match(migration,/NEW.team_id=OLD.team_id AND NEW.user_id=OLD.user_id THEN RETURN NEW/)
 assert.match(migration,/>= \(capacity->>'limit'\)::integer/)
 assert.doesNotMatch(migration,/DELETE FROM public.exo_team_members|UPDATE public.exo_team_members|INSERT INTO public.exo_driver_pro_entitlements/)
 for(const signature of ['exo_team_capacity_snapshot\\(uuid\\)','exo_team_capacity_guard\\(\\)'])assert.match(migration,new RegExp('REVOKE ALL ON FUNCTION public\\.'+signature+' FROM PUBLIC,anon,authenticated'))
})
test('original read projections retain privacy and data except for capacity fields',()=>{
 const stage=read('supabase/sql/ExOPITWALL-V5-team-hub-stage1.sql'),follow=read('supabase/sql/ExOPITWALL-V5-team-hub-followup.sql')
 for(const [name,source] of [['exo_team_detail',stage],['exo_team_state',stage],['exo_team_preview_invite_link',follow]]){
  const get=s=>s.slice(s.indexOf('FUNCTION public.'+name+'(')).split('REVOKE ALL ON FUNCTION')[0].trim()
  const remove=s=>s.replace(/'capacity',public\.exo_team_capacity_snapshot\((?:t.id|link.team_id)\),/g,'').replace(/,'capacity',public\.exo_team_capacity_snapshot\((?:t.id|link.team_id)\)/g,'')
  assert.equal(remove(get(migration)),get(source))
 }
})
test('capacity UI blocks only new admissions and retains decline, leave and owner transfer',()=>{
 const t=read('src/MemberTeamHub.jsx'),i=read('src/TeamInviteLinks.jsx'),m=read('src/Membership.jsx'),c=read('src/TeamCapacity.jsx')
 assert.match(t,/const full=teamCapacityView\(team.capacity\)\?\.full===true/)
 assert.equal((t.match(/<TeamCapacity value=\{team.capacity\}/g)||[]).length,2)
 assert.match(t,/full\|\|team.require_public_laps/)
 assert.match(t,/closed=\{team.recruitment==='closed'\|\|team.status==='grace'\} full=\{full\}/)
 assert.match(t,/disabled=\{busy\} onClick=\{\(\)=>requestAction\('decline_request'/)
 assert.match(t,/disabled=\{busy\} onClick=\{\(\)=>call\('transfer'/)
 assert.match(t,/disabled=\{busy\} onClick=\{\(\)=>call\('leave'/)
 assert.match(i,/disabled=\{busy\|\|closed\|\|!links\}/)
 assert.match(i,/full\?CN\(Date.now\(\)\):perform/)
 assert.match(t,/full\?CN\(Date.now\(\)\):V/)
 assert.match(i,/Team capacity reached/)
 assert.match(t,/Team capacity reached/)
 assert.match(i,/const eligible=!full&&state/)
 assert.match(c,/Existing members can stay/)
 assert.match(c,/Capacity unavailable/)
 assert.match(m,/Maximum team size as owner',TEAM_CAPACITY_LIMITS.BASIC,TEAM_CAPACITY_LIMITS.PRO/)
 assert.match(m,/joining a PRO-owned team does not grant PRO/)
})
test('rollback embeds identical migration and exercises all admission routes and downgrade',()=>{
 const sql=read('supabase/tests/team-capacity-rollback.sql')
 assert.ok(sql.startsWith(migration.split('\nCOMMIT;')[0]))
 assert.doesNotMatch(sql,/^\s*COMMIT\s*;/im)
 assert.match(sql,/^ROLLBACK;/m)
 for(const message of ['Application accepted at capacity','Invitation accepted at capacity','Invite link accepted at capacity','51st driver admitted','Expiry lost existing members','Revocation lost existing members','Transfer lost existing members','Over-capacity leave blocked','Team member inherited PRO','Capacity permission leak'])assert.ok(sql.includes(message))
})
