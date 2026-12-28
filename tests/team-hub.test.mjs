import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {hasPromotion,containsPromotion,changedRecordsHavePromotion,validateTeam,PROMOTION_MESSAGE} from '../src/contentPolicy.js'
const base={name:'Pitwall Racing',tag:'PWR',about:'GT3 drivers focused on endurance racing.',recruitment:'applications'}
const source=path=>readFileSync(new URL(path,import.meta.url),'utf8')
const migration=source('../supabase/sql/ExOPITWALL-V5-team-hub-stage1.sql')
test('recognizable URLs, Discord links, social handles and promotion are blocked',()=>{
 for(const v of [
 'https://example.com','HTTP : //example.com','www . example.com','discord.gg/test','Discord.COM/invite/test',
 'discord [dot] gg / example','discord dot gg/example','d\u200bi\u200bs\u200bc\u200bo\u200br\u200bd.gg/example',
 'ｄｉｓｃｏｒｄ．ｇｇ/test','example.co.uk','example[.]net','driver@example.com',
 'join our Discord','follow me on Twitch','Twitch: driver','check out my channel','promo code TEST','sponsored by Example','buy now'
 ])assert.equal(hasPromotion(v),true,v)
})
test('ordinary driver names, racing descriptions, equipment and timing stay usable',()=>{
 for(const v of ['B.Grol','S. Phillips','GT3','Fanatec DD+','PS5','Porsche 992 GT3 R','1:42.123','We race on Tuesday.','Apply to our team here','Discord account verification failed','Steering angle 450.0','brake bias 54.5%','Practice at Spa'])assert.equal(hasPromotion(v),false,v)
})
test('validation enforces bounded name tag about and approved recruitment modes',()=>{
 assert.equal(validateTeam(base),'')
 assert.equal(validateTeam({...base,recruitment:'invite_only'}),'')
 for(const f of [{name:'A'},{name:'x'.repeat(81)},{tag:'A'},{tag:'A/B'},{tag:'x'.repeat(17)},{about:'x'.repeat(501)},{recruitment:'anyone'}])assert.ok(validateTeam({...base,...f}))
 assert.equal(validateTeam({...base,about:'Join our Discord'}),PROMOTION_MESSAGE)
 assert.equal(validateTeam({...base,name:'www.example.com'}),PROMOTION_MESSAGE)
})
test('nested record strings and user-defined hardware setting keys checked',()=>{
 assert.equal(containsPromotion({settings:{'discord.gg/example':'yes'}}),true)
 assert.equal(containsPromotion({settings:{note:'Check out my channel'}}),true)
 assert.equal(containsPromotion([{notes:'Follow us on Twitch'}]),true)
 assert.equal(containsPromotion({settings:{'Brake force':'95'},laps:20,notes:'Good pace'}),false)
})
test('changed record guard preserves export/deletion of old private data but rejects new promotional content',()=>{
 const legacy={id:'one',notes:'discord.gg/old'}
 const clean={id:'two',notes:'Practice'}
 assert.equal(changedRecordsHavePromotion([legacy],[{...legacy},clean]),false)
 assert.equal(changedRecordsHavePromotion([legacy],[clean]),false)
 assert.equal(changedRecordsHavePromotion([legacy],[{...legacy,notes:'Practice'}]),false)
 assert.equal(changedRecordsHavePromotion([legacy],[{...legacy,lap:'1:30.000'}]),true)
 assert.equal(changedRecordsHavePromotion([],[legacy]),true)
 assert.equal(changedRecordsHavePromotion([],{notes:'wrong shape'}),true)
})
test('local record comparison tolerates JSON key order, preserves duplicates and blocks altered imports',()=>{
 assert.equal(changedRecordsHavePromotion([{id:'one',settings:{a:1,b:'discord.gg/test'}}],[{settings:{b:'discord.gg/test',a:1},id:'one'}]),false)
 assert.equal(changedRecordsHavePromotion([],[{id:'one',settings:{a:1,b:'discord.gg/test'}}]),true)
})
test('migration contains RLS and no client table grants, and limits RPC execution to registered callers',()=>{
 for(const t of ['exo_teams','exo_team_members','exo_team_requests'])assert.match(migration,new RegExp('ALTER TABLE public\\.'+t+' ENABLE ROW LEVEL SECURITY'))
 assert.match(migration,/REVOKE ALL ON public\.exo_teams,public\.exo_team_members,public\.exo_team_requests FROM PUBLIC,anon,authenticated/)
 assert.doesNotMatch(migration,/GRANT [^;]* ON (?:TABLE )?public\.exo_team(?:s|_members|_requests) TO (?:authenticated|anon|PUBLIC)/i)
 assert.match(migration,/pg_advisory_xact_lock/)
 assert.match(migration,/user_id uuid PRIMARY KEY REFERENCES auth\.users/)
 assert.match(migration,/Only the team owner can change roles/)
 assert.match(migration,/Only the owner can remove managers/)
 assert.match(migration,/public\.exo_member_profiles_allowed\(\)/)
 assert.match(migration,/CREATE TRIGGER exo_profile_no_promotion_guard/)
 assert.match(migration,/CREATE TRIGGER exo_driver_data_no_promotion_guard/)
})
test('new team projections use public IDs and no operational Discord invite fields',()=>{
 const ui=source('../src/MemberTeamHub.jsx')
 assert.doesNotMatch(ui,/discord\.gg|discord\.com\/invite|discord_url|logo_url/i)
 assert.match(ui,/p_driver:p\.public_id/)
 assert.match(ui,/list_member_driver_profiles_v2/)
 assert.match(ui,/Transfer ownership/)
 assert.doesNotMatch(ui,/LocalTeamDrafts/)
 assert.match(source('../src/LocalTeamDrafts.jsx'),/localStorage/)
 const detail=migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION public.exo_team_detail'),migration.indexOf('-- All membership transitions'))
 assert.match(detail,/'publicId',p\.public_id/)
 assert.doesNotMatch(detail,/'userId'|'email'|'discord'/)
})
test('old clients are not forced onto picture rules v2 by core migration',()=>{
 assert.doesNotMatch(migration,/CREATE OR REPLACE FUNCTION public\.profile_picture_rules_version/)
 assert.match(source('../src/DriverAvatar.jsx'),/SUPPORTED_RULES_VERSIONS=\[1,2\]/)
 assert.match(source('../supabase/sql/ExOPITWALL-V5-promotion-picture-rules.sql'),/SELECT 2/)
})

test('public lap requirement enforced at application, invitation and acceptance on server',()=>{
 assert.match(migration,/IF t.require_public_laps AND NOT public.exo_team_has_public_laps\(me\)/)
 assert.equal((migration.match(/IF t.require_public_laps AND NOT public.exo_team_has_public_laps\(target\)/g)||[]).length,2)
 const projection=migration.slice(migration.indexOf('CREATE FUNCTION public.exo_public_driver_laps'),migration.indexOf('CREATE OR REPLACE FUNCTION public.exo_team_state'))
 assert.match(projection,/public.leaderboard_eligible_laps/)
 assert.match(projection,/public.leaderboard_visibility/)
 assert.doesNotMatch(projection,/public.driver_data|gamertags|discord_user_id|evidence/)
 assert.match(source('../src/MemberTeamHub.jsx'),/ApplicationForm/)
 assert.equal(validateTeam({...base,recruitment:'closed'}),'')
})
test('logo reports and evidence isolated; staff writes require live authority',()=>{
 for(const t of ['exo_team_logos','exo_team_logo_reports','exo_team_notices'])assert.match(migration,new RegExp('ALTER TABLE public\\.'+t+' ENABLE ROW LEVEL SECURITY'))
 assert.match(migration,/REVOKE ALL ON public.exo_team_logos,public.exo_team_logo_reports FROM PUBLIC,anon,authenticated/)
 assert.match(migration,/p_acknowledged IS DISTINCT FROM true/)
 assert.match(migration,/octet_length\(bytes\)>65536/)
 assert.match(migration,/revision=r.revision/)
 assert.match(migration,/actual_owner IS DISTINCT FROM p_expected_owner/)
 const admin=source('../supabase/functions/admin-drivers/index.ts')
 assert.match(admin,/await targetCanBeManaged\(ownerId\)/)
 assert.match(admin,/await targetCanBeManaged\(uploaderId\)/)
 assert.match(admin,/if\(!canManageTarget\)return reply/)
})
