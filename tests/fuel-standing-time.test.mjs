// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {advancedPlan,emptyAdvanced,pitServiceSchedule,totalStanding,fuelServiceSeconds,standingLabel,snapshotStrategy,snapshotError} from '../src/raceStrategy.js'
const race={carClass:'GT3',car:'Ford Mustang GT3',track:'Brands Hatch',duration:'30',lap:'1:23.500',fuel:'2.9',tank:'120',reserve:'1',formation:'Full',stops:'1',refuel:'Yes',tyres:'No',window:'No',open:'10',close:'20',category:'Solo Race',drivers:'2',swaps:'1',max:'0'}
const calc=(changes={},settings={})=>advancedPlan({...race,...changes},{...emptyAdvanced(),preset:'Minimum refuel',...settings})
function valid(result){
 assert.equal(result.error,'')
 assert.deepEqual(result.warnings,[])
 assert.equal(result.plan.at(-1).done,result.laps)
 for(const p of result.plan){
  assert.ok(p.start<=result.tank+1e-8)
  assert.ok(p.carry>=result.reserve-1e-8)
  assert.ok(Number.isInteger(p.add)&&p.add>=0)
 }
}
test('short ACC no-standing sprint targets a one-litre late stop without unnecessary tank fill',()=>{
 const r=calc();valid(r)
 assert.deepEqual(r.counts,[21,1])
 assert.deepEqual(r.plan.map(p=>p.add),[69,1])
 assert.equal(totalStanding(r.pitStops),3.2)
 assert.equal(r.pitStops[0].arrivalSeconds,21*83.5)
})
test('multiple mandatory refuels target one litre each when feasible, capacity-limited raises fuel amount',()=>{
 const m=calc({stops:'3'});valid(m)
 assert.deepEqual(m.plan.slice(1).map(p=>p.add),[1,1,1])
 const r=calc({duration:'60'});valid(r)
 assert.equal(r.plan[0].add,120)
 assert.ok(r.plan[1].add>1)
 const x=calc({duration:'60',tank:'75',stops:'2'});valid(x)
 assert.ok(x.plan[1].add>1)
})
test('optional fuel and no-stop strategies do not invent mandatory refuels',()=>{
 const r=calc({refuel:'No',fuelStanding:'Yes'});valid(r)
 assert.equal(r.plan[1].add,0)
 assert.equal(totalStanding(r.pitStops),0)
 const z=calc({stops:'0',tyres:'No',fuelStanding:'Yes'});valid(z)
 assert.equal(z.plan.length,1)
 assert.deepEqual(z.pitStops,[])
})
test('ACC fixed fuel and tyre service remains 25 seconds each, 30 combined; variable combination is estimated',()=>{
 const both=calc({tyres:'Yes',fuelStanding:'Yes'});valid(both)
 assert.equal(both.pitStops[0].fuelSeconds,25)
 assert.equal(both.pitStops[0].tyreSeconds,25)
 assert.equal(totalStanding(both.pitStops),30)
 const variable=calc({tyres:'Yes',fuelStanding:'No'});valid(variable)
 assert.equal(variable.pitStops[0].fuelSeconds,3.2)
 assert.equal(totalStanding(variable.pitStops),30)
 const nofuel=calc({refuel:'No',tyres:'Yes',fuelStanding:'Yes'});valid(nofuel)
 assert.equal(nofuel.pitStops[0].fuelSeconds,0)
 assert.equal(totalStanding(nofuel.pitStops),25)
 const fuel=calc({fuelStanding:'Yes'});valid(fuel)
 assert.equal(totalStanding(fuel.pitStops),25)
 const manual=calc({fuelStanding:'Yes'},{fuelMode:'Manual',manual:['69','0']})
 assert.equal(manual.pitStops[0].fuelSeconds,0)
 assert.ok(manual.warnings.some(w=>w.includes('mandatory refuel')))
 assert.deepEqual(pitServiceSchedule(race,[{done:4,add:50}],83.5),[])
})
test('late stops respect pit window and subsequent arrival includes earlier known standing time',()=>{
 const r=calc({window:'Yes',stops:'2',fuelStanding:'Yes'});valid(r)
 assert.equal(r.plan[1].add,1)
 assert.equal(r.plan[2].add,1)
 assert.equal(r.pitStops[1].arrivalSeconds,r.plan[1].done*r.seconds+25)
 assert.ok(r.pitStops.every(p=>p.arrivalSeconds>=600&&p.arrivalSeconds<=1200))
 const combined=calc({window:'Yes',stops:'2',fuelStanding:'Yes',tyres:'Yes'});valid(combined)
 assert.equal(combined.pitStops[0].standingSeconds,30)
 assert.equal(combined.pitStops[1].arrivalSeconds,combined.plan[1].done*combined.seconds+30)
 assert.ok(combined.pitStops.every(p=>p.arrivalSeconds>=600&&p.arrivalSeconds<=1200))
 const variable=calc({window:'Yes',stops:'2',fuelStanding:'No',tyres:'Yes'});valid(variable)
 assert.equal(variable.pitStops[1].arrivalSeconds,variable.plan[1].done*variable.seconds+30)
 assert.ok(calc({window:'Yes',open:'0',close:'1'}).error)
 assert.ok(calc({tank:'1'}).error)
})
test('manual minimum refuel keeps safety checks and other presets remain unchanged',()=>{
 const r=calc({}, {fuelMode:'Manual',manual:['69','1']});valid(r)
 assert.ok(calc({}, {fuelMode:'Manual',manual:['1','1']}).warnings.some(w=>w.includes('insufficient')))
 assert.ok(calc({}, {fuelMode:'Manual',manual:['121','1']}).warnings.some(w=>w.includes('capacity')))
 const b=calc({}, {preset:'Balanced'})
 const yes=calc({fuelStanding:'Yes'}, {preset:'Balanced'})
 assert.deepEqual(b.counts,yes.counts)
 assert.deepEqual(b.plan,yes.plan)
 assert.equal(totalStanding(yes.pitStops),25)
})
test('minimum refuel plans cover short and longer races without exceeding tank or reserve',()=>{
 for(const duration of ['15','30','45','60','90','120'])for(const tank of ['65','90','120'])for(const stops of ['0','1','2','3'])for(const fuel of ['2.2','2.9','3.8']){
  const r=calc({duration,tank,stops,fuel});valid(r)
  for(const p of r.plan.slice(1,Number(stops)+1))assert.ok(p.add>=1)
 }
})
test('saved default No preserves old shape, Yes and Minimum refuel round-trip; other fields rejected',()=>{
 const settings={...emptyAdvanced(),preset:'Minimum refuel'}
 const legacy=snapshotStrategy('Standard',race,emptyAdvanced())
 assert.ok(!('fuelStanding' in legacy.race))
 assert.equal(snapshotError(legacy),'')
 const yes=snapshotStrategy('Advanced',{...race,fuelStanding:'Yes'},settings)
 assert.equal(yes.race.fuelStanding,'Yes')
 assert.equal(yes.preset,'Minimum refuel')
 assert.equal(snapshotError(JSON.parse(JSON.stringify(yes))),'')
 const no=snapshotStrategy('Advanced',{...race,fuelStanding:'No'},settings)
 assert.ok(!('fuelStanding' in no.race))
 assert.equal(snapshotError(no),'')
 for(const value of [null,true,25,'Maybe'])assert.ok(snapshotError({...yes,race:{...yes.race,fuelStanding:value}}))
 assert.ok(snapshotError({...yes,race:{...yes.race,extra:'x'}}))
 assert.ok(snapshotError({...yes,preset:'Unknown'}))
})
test('migration only extends private validator and rollback runs identical SQL with input and privilege checks',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
 const sql=read('supabase/sql/ExOPITWALL-V5-fuel-standing-time.sql')
 const rollback=read('supabase/tests/fuel-standing-time-rollback.sql')
 assert.match(sql,/CREATE OR REPLACE FUNCTION public\.exo_strategy_config_valid/)
 assert.match(sql,/REVOKE ALL ON FUNCTION public\.exo_strategy_config_valid\(jsonb\) FROM PUBLIC,anon,authenticated/)
 assert.match(sql,/key<>'fuelStanding'/)
 assert.match(sql,/'Minimum refuel'/)
 assert.doesNotMatch(sql,/GRANT |CREATE TABLE|UPDATE public\.|INSERT INTO|DELETE FROM/)
 assert.ok(rollback.startsWith(sql.slice(0,sql.indexOf('COMMIT;'))))
 assert.doesNotMatch(rollback,/^COMMIT;/m)
 assert.match(rollback,/^ROLLBACK;/m)
 assert.match(rollback,/has_function_privilege\('authenticated'/)
})

test('variable refuelling matches all eight in-game MFD measurements up to 119 litres',()=>{
 for(const [litres,seconds] of [[1,3.2],[10,5],[20,7],[30,9],[40,11],[50,13],[110,25],[119,26.8]]){
  assert.equal(fuelServiceSeconds(race,litres),seconds)
  const schedule=pitServiceSchedule(race,[{done:1,add:60},{done:2,add:litres}],83.5)
  assert.equal(schedule[0].standingSeconds,seconds)
  assert.equal(fuelServiceSeconds({...race,fuelStanding:'Yes'},litres),25)
 }
 assert.equal(fuelServiceSeconds(race,0),0)
 assert.equal(fuelServiceSeconds({...race,fuelStanding:'Yes'},0),0)
 for(const litres of [-1,NaN,Infinity])assert.ok(Number.isNaN(fuelServiceSeconds(race,litres)))
 assert.equal(standingLabel(3.200000000000001),'3.2 sec')
 assert.equal(standingLabel(26.8),'26.8 sec')
 assert.equal(standingLabel(25),'25 sec')
 assert.equal(standingLabel(NaN),'—')
})
test('variable fuel times accumulate into later arrival and mandatory pit window checks',()=>{
 const r=calc({stops:'3',window:'Yes',open:'10',close:'29'});valid(r)
 assert.deepEqual(r.plan.slice(1).map(p=>p.add),[1,1,1])
 assert.equal(r.pitStops[1].arrivalSeconds,r.plan[1].done*r.seconds+3.2)
 assert.equal(r.pitStops[2].arrivalSeconds,r.plan[2].done*r.seconds+6.4)
 assert.equal(standingLabel(totalStanding(r.pitStops)),'9.6 sec')
 const b=calc({stops:'2',window:'Yes',open:'0',close:'19.5'},{preset:'Custom',custom:['7','7']})
 assert.equal(b.plan[1].done,14)
 assert.ok(b.pitStops[1].arrivalSeconds>14*b.seconds)
 assert.ok(b.warnings.some(w=>w.includes('Pit stop 2: outside')))
})
test('variable combined estimate is not smaller than fuel-only service; both views use shared timing',()=>{
 const p=[{done:2,add:20},{done:4,add:119}]
 const combined=pitServiceSchedule({...race,tyres:'Yes'},p,83.5)[0]
 assert.equal(combined.fuelSeconds,26.8)
 assert.equal(combined.standingSeconds,30)
 const extrapolated=pitServiceSchedule({...race,tyres:'Yes'},[{done:1,add:10},{done:2,add:150}],83.5)[0]
 assert.equal(extrapolated.standingSeconds,33)
 for(const file of ['V5.jsx','RaceStrategyPro.jsx']){
  const code=readFileSync(new URL('../src/'+file,import.meta.url),'utf8')
  assert.match(code,/standingLabel\(totalStanding\(pitStops\)\)/)
  assert.match(code,/standingLabel\(pitStops\[i\]\.fuelSeconds\)/)
  assert.match(code,/standingLabel\(pitStops\[i\]\.standingSeconds\)/)
  assert.match(code,/Variable fuel plus tyres uses an estimated combined time; not yet verified/)
 }
})
