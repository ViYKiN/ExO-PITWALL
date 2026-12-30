// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {games} from '../src/simData.js'
import {ACC,PC_PREVIEW,simulatorOptions,simulatorPreferenceOptions,platformOptions,validSimulatorEdit,validPlatformEdit,validPreferenceEdit,canSelectSimulator,canSelectPlatform} from '../src/simulatorAvailability.js'
import {MEMBERSHIP_PAGE,proDestination} from '../src/proNavigation.js'
const source=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')

test('ACC console alone is available for new simulator entries; all existing IDs remain in catalogue',()=>{
 const choices=simulatorOptions()
 assert.deepEqual(choices.filter(x=>!x.disabled).map(x=>x.value),[ACC])
 assert.match(choices[0].label,/Console/)
 for(const game of [PC_PREVIEW,'Le Mans Ultimate','iRacing','Gran Turismo 7']){
  assert.match(choices.find(x=>x.value===game).label,/Coming soon/)
  assert.equal(validSimulatorEdit(game),false)
 }
 assert.deepEqual(Object.keys(games).sort(),[ACC,'Gran Turismo 7','Le Mans Ultimate','iRacing'].sort())
 assert.equal(games[PC_PREVIEW],undefined)
})
test('legacy record edits retain original simulator without relabelling old ACC as console',()=>{
 for(const game of Object.keys(games)){
  assert.equal(validSimulatorEdit(game,game),true)
  assert.equal(simulatorOptions(game,true).find(o=>o.value===game).disabled,false)
 }
 assert.equal(simulatorOptions(ACC,true)[0].label,'ACC — Saved selection')
 assert.equal(validSimulatorEdit('iRacing','Gran Turismo 7'),false)
 assert.equal(validSimulatorEdit(PC_PREVIEW,PC_PREVIEW),false)
 assert.equal(validSimulatorEdit('made up','made up'),false)
})
test('PS5 and Xbox can be selected; existing PC profiles can retain or remove PC',()=>{
 assert.deepEqual(platformOptions().filter(x=>!x.disabled).map(x=>x.value),['PS5','Xbox'])
 assert.equal(platformOptions('PC').find(x=>x.value==='PC').disabled,false)
 assert.equal(validPlatformEdit('PC'),false)
 assert.equal(validPlatformEdit('PC','PC'),true)
 assert.equal(validPreferenceEdit(['PC','PS5'],['PC'],canSelectPlatform),true)
 assert.equal(validPreferenceEdit(['PS5'],['PC'],canSelectPlatform),true)
 assert.equal(validPreferenceEdit(['PC'],[],canSelectPlatform),false)
})
test('team preferences retain multiple legacy values, disallow new unsupported selections',()=>{
 const original=['Le Mans Ultimate','iRacing']
 assert.deepEqual(simulatorPreferenceOptions(original).filter(o=>!o.disabled).map(o=>o.value),[ACC,...original])
 assert.equal(validPreferenceEdit([ACC,...original],original,canSelectSimulator),true)
 assert.equal(validPreferenceEdit([ACC],original,canSelectSimulator),true)
 assert.equal(validPreferenceEdit(['Gran Turismo 7'],original,canSelectSimulator),false)
 assert.equal(validPreferenceEdit([PC_PREVIEW],[],canSelectSimulator),false)
 assert.equal(validPreferenceEdit([PC_PREVIEW],[PC_PREVIEW],canSelectSimulator),false)
})
test('locked features route to one membership page and never infer PRO from team role',()=>{
 for(const status of ['guest','standard','checking','error','expired','revoked']){
  const access={status,allowed:false,teamRole:'owner',teamPro:true}
  for(const name of ['Advanced','Saved','Future premium feature']){
   assert.equal(proDestination({name,pro:true},access),MEMBERSHIP_PAGE)
  }
  assert.equal(proDestination({name:'Standard'},access),'Standard')
 }
 assert.equal(proDestination({name:'Advanced',pro:true},{status:'allowed',allowed:true}),'Advanced')
 assert.equal(proDestination({name:'Saved',pro:true},{status:'error',allowed:true}),MEMBERSHIP_PAGE)
 assert.equal(proDestination({name:'Saved',pro:true}),MEMBERSHIP_PAGE)
})
test('central membership navigation persists and preserves race strategy state on return',()=>{
 const a=source('src/App.jsx'),p=source('src/ProAccess.jsx'),v=source('src/V5.jsx')
 assert.match(a,/'Feedback',MEMBERSHIP_PAGE,\.\.\.sections/)
 assert.match(a,/addEventListener\(MEMBERSHIP_EVENT,open\)/)
 assert.match(a,/page === MEMBERSHIP_PAGE \? <Membership userId=\{cloudUser\}/)
 assert.match(a,/membershipReturn==='Race Strategy'\)&&<div hidden=\{page!==\'Race Strategy\'\}><Strategy\/>/)
 assert.match(p,/destination===MEMBERSHIP_PAGE\)openMembership\(\)/)
 assert.match(v,/if\(mode!=='Standard'&&!pro.allowed\)return/)
 assert.match(p,/supabase.rpc\('exo_my_driver_pro_status'\)/)
 assert.match(p,/supabase.rpc\('exo_my_driver_pro'\)/)
})
test('new-entry forms use availability rules without changing historical filters or backups',()=>{
 const a=source('src/App.jsx'),v=source('src/V5.jsx'),p=source('src/DriverProfile.jsx'),t=source('src/MemberTeamHub.jsx')
 assert.match(a,/validSimulatorEdit\(form.game,original\?\.game\)/)
 assert.match(a,/\['All', \.\.\.Object.keys\(games\)\]/)
 assert.match(v,/simulatorOptions\(original\?\.game,true\)/)
 assert.match(v,/validPlatformEdit\(f.platform,original\?\.platform\)/)
 assert.match(p,/validPreferenceEdit\(profile.platforms,savedPreferences.platforms,canSelectPlatform\)/)
 assert.match(t,/validPreferenceEdit\(f.simulators,initial.simulators,canSelectSimulator\)/)
 assert.match(t,/simulators.map\(v=><option key=\{v\}>\{v\}/)
})
test('membership comparison keeps free team participation and no separate team subscription',()=>{
 const m=source('src/Membership.jsx')
 assert.match(m,/Create, join and manage a team',true,true/)
 assert.match(m,/Maximum total team memberships',TEAM_MEMBERSHIP_LIMITS.BASIC,TEAM_MEMBERSHIP_LIMITS.PRO/)
 assert.match(m,/View completed race plans shared with your team',true,true/)
 assert.match(m,/Build advanced race plans with your own PRO membership',false,true/)
 assert.match(m,/joining a PRO-owned team does not grant PRO/)
 assert.match(m,/useDriverPro\(userId\)/)
 assert.doesNotMatch(m,/checkout|payment_link|Team PRO/)
})

test('simulator artwork covers all five cards without altering availability',()=>{
 const m=source('src/Membership.jsx'),c=source('src/Membership.css')
 for(const filename of ['acc-console','acc-pc','lmu','iracing','gt7']){
  assert.match(m,new RegExp('./assets/simulators/'+filename+'\\.webp'))
  const data=readFileSync(new URL('../src/assets/simulators/'+filename+'.webp',import.meta.url))
  assert.equal(data.toString('ascii',0,4),'RIFF')
  assert.equal(data.toString('ascii',8,12),'WEBP')
 }
 assert.match(m,/supportedSimulators.map/)
 assert.match(m,/item.available&&<span className="membership-sim-live"/)
 assert.match(m,/!item.available&&<span className="membership-sim-soon"/)
 assert.match(c,/grid-column:1\/-1/)
 assert.match(c,/@container \(max-width:650px\)/)
})
