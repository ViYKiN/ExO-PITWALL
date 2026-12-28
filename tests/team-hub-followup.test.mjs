import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {TEAM_TABS,readChoice,saveChoice,inviteFromHash,captureTeamInvite,clearTeamInvite,readPendingInvite,teamInviteUrl} from '../src/teamNavigation.js'
const source=p=>readFileSync(new URL(p,import.meta.url),'utf8')
const sql=source('../supabase/sql/ExOPITWALL-V5-team-hub-followup.sql')
const storage=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}}
const token='a'.repeat(64)
test('refresh preferences persist only allowed navigation choices and tolerate blocked storage',()=>{
 const s=storage();assert.equal(readChoice(s,'tab',TEAM_TABS,'My Team'),'My Team')
 saveChoice(s,'tab','Find Teams');assert.equal(readChoice(s,'tab',TEAM_TABS,'My Team'),'Find Teams')
 saveChoice(s,'tab','invalid');assert.equal(readChoice(s,'tab',TEAM_TABS,'My Team'),'My Team')
 assert.equal(readChoice(null,'tab',TEAM_TABS,'My Team'),'My Team')
})
test('invite URL is same-origin fragment, strict secret format; auth hashes untouched',()=>{
 assert.equal(teamInviteUrl({origin:'https://example.com',pathname:'/'},token),'https://example.com/#team-invite='+token)
 assert.equal(inviteFromHash('#team-invite='+token),token)
 for(const value of ['#access_token=abc','#team-invite=abc','#team-invite='+token+'&other=1'])assert.equal(inviteFromHash(value),null)
 assert.throws(()=>teamInviteUrl({origin:'https://example.com',pathname:'/'},'evil'))
})
test('capture persists through refresh and clears only invite fragment, dismissal clears secret',()=>{
 const s=storage(),calls=[],history={state:null,replaceState:(...a)=>calls.push(a)}
 assert.equal(captureTeamInvite({hash:'#team-invite='+token,pathname:'/',search:''},history,s),token)
 assert.deepEqual(calls,[[null,'','/']])
 assert.equal(captureTeamInvite({hash:'#access_token=abc',pathname:'/',search:''},history,s),token)
 assert.equal(calls.length,1)
 clearTeamInvite(s);assert.equal(readPendingInvite(s),null)
})
test('invite secrets hashed, one use, seven day expiry, no direct authenticated table access',()=>{
 assert.match(sql,/sha256\(convert_to\(token,'UTF8'\)\)/)
 assert.match(sql,/expires_at timestamptz NOT NULL DEFAULT \(now\(\)\+interval '7 days'\)/)
 assert.match(sql,/l.used_at IS NULL AND l.revoked_at IS NULL AND l.expires_at>now\(\)/)
 assert.match(sql,/SET used_at=now\(\),used_by=me/)
 assert.match(sql,/REVOKE ALL ON public.exo_team_invite_links FROM PUBLIC,anon,authenticated/)
 assert.match(sql,/pg_advisory_xact_lock\(673241,1\)/)
})
test('acceptance rechecks profile, membership, recruitment, public laps and capacity',()=>{
 const fn=sql.slice(sql.indexOf('CREATE FUNCTION public.exo_team_accept_invite_link'),sql.indexOf('-- Permanent cancellation'))
 for(const pattern of [/exo_member_profiles_allowed/,/member_driver_profiles WHERE user_id=me/,/exo_team_members WHERE user_id=me/,/t.recruitment='closed'/,/exo_team_has_public_laps\(me\)/,/>=100/,/FOR UPDATE/])assert.match(fn,pattern)
 assert.match(sql,/exo_team_cancel_links_on_close/)
 assert.match(sql,/exo_team_cancel_links_on_role_loss/)
})
test('saved rules checked on server and versioned; existing driver rule version untouched',()=>{
 assert.match(sql,/exo_team_logo_rule_acceptance WHERE user_id=me AND version=public.exo_team_logo_rules_version\(\)/)
 assert.match(sql,/REVOKE ALL ON public.exo_team_logo_rule_acceptance FROM PUBLIC,anon,authenticated/)
 assert.match(sql,/p_version IS DISTINCT FROM public.exo_team_logo_rules_version/)
 assert.doesNotMatch(sql,/CREATE OR REPLACE FUNCTION public.profile_picture_rules_version/)
 const ui=source('../src/TeamLogo.jsx')
 assert.match(ui,/Acknowledge rules/)
 assert.match(ui,/View rules/)
 assert.match(ui,/Hide rules/)
 assert.match(ui,/driver-avatar-accepted/)
})
test('no focus based reset interrupting file selector; old drafts not displayed or deleted',()=>{
 const ui=source('../src/MemberTeamHub.jsx')
 assert.doesNotMatch(ui,/addEventListener\('focus',refresh\)/)
 assert.doesNotMatch(ui,/LocalTeamDrafts|removeItem/)
 assert.match(source('../src/App.jsx'),/exo-active-page-v1/)
 assert.match(ui,/exo-team-tab-v1/)
})
test('profile layout separates public content and management; report only for another uploader',()=>{
 const ui=source('../src/MemberTeamHub.jsx')
 assert.match(ui,/detailTabs=\['Overview','Drivers','Recruitment','Settings'\]/)
 assert.match(ui,/active==='Recruitment'&&manager/)
 assert.match(ui,/active==='Settings'&&team.myRole/)
 assert.match(ui,/active==='Overview'&&logo\?\.mine===false/)
 assert.match(sql,/'mine',coalesce\(uploaded_by=auth.uid\(\),false\)/)
 assert.match(source('../src/TeamLogo.jsx'),/logo\?\.mine!==false/)
 assert.match(ui,/exo-team-detail-v1:/)
})
