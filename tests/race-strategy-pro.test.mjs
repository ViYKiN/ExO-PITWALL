// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {advancedPlan,emptyAdvanced,stintLengths,snapshotStrategy,snapshotError,strategyNameError,setIndexed} from '../src/raceStrategy.js'
const f={carClass:'GT3',car:'Ford Mustang GT3',track:'Silverstone',duration:'80',lap:'1:59.000',fuel:'2.7',tank:'120',reserve:'1',formation:'Short',stops:'2',refuel:'Yes',tyres:'Yes',window:'No',open:'10',close:'70',category:'Solo Race',drivers:'2',swaps:'1',max:'0'}
const plan=(race={},settings={})=>advancedPlan({...f,...race},{...emptyAdvanced(),...settings})
test('shared race distance, balanced allocations, formation and reserve, whole litre displays',()=>{
 const a=plan()
 assert.equal(a.laps,41)
 assert.deepEqual(a.counts,[14,14,13])
 assert.equal(a.formation,0.5)
 assert.equal(a.plan[0].add,41)
 assert.equal(a.plan[0].remaining,2)
 assert.equal(a.warnings.length,0)
 assert.equal(a.plan.at(-1).done,41)
 for(const p of a.plan){assert.ok(Number.isInteger(p.add));assert.ok(p.carry>=a.reserve-1e-8)}
 const full=plan({formation:'Full'})
 assert.equal(full.formation,2.7)
 assert.ok(full.plan[0].add>a.plan[0].add)
})
test('all presets cover all laps exactly with positive integer allocations',()=>{
 for(let l=1;l<180;l++)for(let n=1;n<=Math.min(l,12);n++)for(const preset of ['Balanced','Long first','Short first','Long final']){
  const counts=stintLengths(l,n,preset)
  assert.equal(counts.length,n)
  assert.equal(counts.reduce((a,b)=>a+b,0),l)
  assert.ok(counts.every(v=>Number.isInteger(v)&&v>0))
 }
 assert.ok(plan({}, {preset:'Long first'}).counts[0]>plan().counts[0])
 assert.ok(plan({}, {preset:'Short first'}).counts[0]<plan().counts[0])
 const final=plan({}, {preset:'Long final'}).counts
 assert.ok(final[2]>final[0])
})
test('custom final stint computed automatically; invalid counts rejected',()=>{
 assert.deepEqual(plan({}, {preset:'Custom',custom:['21','10']}).counts,[21,10,10])
 for(const custom of [['40','2'],['0','20'],['1.5','20'],['','20'],['-3','20']])assert.ok(plan({}, {preset:'Custom',custom}).error)
})
test('manual fuel correctly credits carry and detects reserve underflow, excess and invalid loads',()=>{
 const manual=plan({}, {fuelMode:'Manual',manual:['70','20','30']})
 assert.equal(manual.plan[0].carry,70-14*2.7-0.5)
 assert.equal(manual.plan[1].start,manual.plan[0].carry+20)
 assert.equal(manual.plan[2].start,manual.plan[1].carry+30)
 assert.equal(manual.warnings.length,0)
 assert.ok(plan({}, {fuelMode:'Manual',manual:['121']}).warnings.some(w=>w.includes('capacity')))
 assert.ok(plan({}, {fuelMode:'Manual',manual:['1']}).warnings.some(w=>w.includes('insufficient')))
 assert.ok(plan({}, {fuelMode:'Manual',manual:['39']}).warnings.some(w=>w.includes('reserve')))
 assert.ok(plan({}, {fuelMode:'Manual',manual:['','-1']}).warnings.some(w=>w.includes('valid whole-litre')))
 assert.ok(plan({}, {fuelMode:'Manual',manual:['120','0']}).warnings.some(w=>w.includes('mandatory refuel')))
})
test('mandatory pit windows, no stops, additional tank stops and impossible tank',()=>{
 assert.ok(plan({window:'Yes',open:'30',close:'35'}).warnings.some(w=>w.includes('outside')))
 assert.ok(plan({window:'Yes',open:'70',close:'50'}).error)
 assert.equal(plan({stops:'0',tyres:'No'}).n,1)
 assert.equal(plan({stops:'0',tyres:'No',tank:'45'}).n,3)
 assert.ok(plan({tank:'1'}).error)
 assert.ok(plan({tank:'46'},{preset:'Long first'}).warnings.some(w=>w.includes('capacity')))
})
test('reject invalid or unvalidated inputs, bound large plans',()=>{
 for(const race of [{fuel:'0'},{fuel:'Infinity'},{tank:'0'},{stops:'11'},{duration:'99999'},{lap:'0:00.000'},{lap:'1:70.000'},{reserve:'4'},{category:'Driver Swap Race'}])assert.ok(plan(race).error)
 assert.ok(!plan({fuel:'.5'}).error)
})
test('saved strategy snapshot contains only approved fields and preserves manual tank override',()=>{
 const custom={...emptyAdvanced(),preset:'Custom',fuelMode:'Manual',custom:['21','10'],manual:['74','30','30']}
 const x=snapshotStrategy('Advanced',{...f,tank:'90',unrelated:'private'},custom)
 assert.equal(x.race.tank,'90')
 assert.ok(!('unrelated' in x.race))
 assert.equal(snapshotError(x),'')
 assert.equal(snapshotError({...x,version:2}),'Invalid saved strategy.')
 assert.ok(snapshotError({...x,manual:['no']}))
 assert.ok(snapshotError({...x,race:{...x.race,track:'discord.gg/test'}}))
 assert.equal(snapshotStrategy('Standard',f,custom).preset,'Balanced')
 assert.equal(strategyNameError('Silverstone — Sunday Race'),'')
 assert.ok(strategyNameError('Join my Discord'))
 assert.ok(strategyNameError(''))
 assert.deepEqual(setIndexed([],2,'30'),[null,null,'30'])
})
test('database migration is private and restricted to current entitled owner; no hardcoded grants',()=>{
 const sql=readFileSync(new URL('../supabase/sql/ExOPITWALL-V5-driver-pro-strategy.sql',import.meta.url),'utf8')
 for(const table of ['exo_driver_pro_entitlements','exo_saved_strategies']){
  assert.match(sql,new RegExp('ALTER TABLE public\\.'+table+' ENABLE ROW LEVEL SECURITY'))
  assert.match(sql,new RegExp('REVOKE ALL ON public\\.'+table+' FROM PUBLIC,anon,authenticated'))
 }
 assert.match(sql,/exo_member_profiles_allowed\(\) AND EXISTS/)
 assert.match(sql,/e\.user_id=auth\.uid\(\) AND e\.revoked_at IS NULL/)
 assert.match(sql,/e\.expires_at>now\(\)/)
 assert.match(sql,/WHERE id=p_id AND user_id=me AND updated_at=p_expected_updated_at/g)
 assert.match(sql,/exo_no_promotion\(clean_name\).*exo_json_no_promotion\(p_config\)/)
 assert.doesNotMatch(sql,/INSERT INTO public\.exo_driver_pro_entitlements/i)
})
test('rollback test uses the identical migration and never commits',()=>{
 const sql=readFileSync(new URL('../supabase/sql/ExOPITWALL-V5-driver-pro-strategy.sql',import.meta.url),'utf8')
 const rollback=readFileSync(new URL('../supabase/tests/driver-pro-rollback.sql',import.meta.url),'utf8')
 assert.ok(rollback.startsWith(sql.slice(0,sql.lastIndexOf('COMMIT;'))))
 assert.doesNotMatch(rollback,/^COMMIT;/m)
 assert.match(rollback,/^ROLLBACK;/m)
})
