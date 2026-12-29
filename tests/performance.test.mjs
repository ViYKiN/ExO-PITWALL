import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {ACC,parseLap,formatLap,validDate,journalError,journalPBUpdate,saveJournalAndPB,bestRecords,comparableSessions,selectPaceGroup,paceSummary,rank,referenceFor,overallRating,benchmarkTime,racePosition} from '../src/performance.js'
import {validateBackup} from '../src/Backup.js'
import communityBenchmarks from '../src/communityBenchmarks.json' with {type:'json'}
import benchmarkCars from '../src/benchmarkCars.json' with {type:'json'}
const base={id:'session-one',game:ACC,carClass:'GT3',car:'Test Car',track:'Test Circuit',conditions:'Dry',session:'Race',date:'2026-12-27',duration:'60',laps:'20',lap:'1:40.000',milliseconds:100000,createdAt:1,start:'2',finish:'1'}
const makeId=()=> 'new-pb'
const withLap=(lap,extra={})=>({...base,lap,milliseconds:parseLap(lap),...extra})
const dataset=JSON.parse(readFileSync(new URL('../src/benchmarks.json',import.meta.url),'utf8'))
test('community benchmarks contain 84 sourced console references without filling gaps',()=>{
 const {benchmarks,sources}=communityBenchmarks
 const entries=Object.entries(benchmarks).flatMap(([cls,tracks])=>Object.entries(tracks).map(([track,ms])=>({cls,track,ms})))
 assert.equal(entries.length,84)
 for(const {cls,track,ms} of entries){
  assert.ok(Number.isSafeInteger(ms)&&ms>0)
  assert.ok(sources[cls]?.[track]?.patch)
  assert.equal(benchmarkTime(benchmarks,cls,track),ms)
  assert.equal(benchmarkTime(benchmarks,cls,track,'Wet'),null)
 }
 assert.equal(benchmarkTime(benchmarks,'GT3','Unknown circuit'),null)
})
test('each displayed benchmark car matches its unchanged reference time',()=>{
 for(const [cls,tracks] of Object.entries(communityBenchmarks.benchmarks)){
  for(const [track,ms] of Object.entries(tracks)){
   const entry=benchmarkCars[cls]?.[track]
   assert.equal(entry?.milliseconds,ms)
   assert.ok(entry.cars.length>0 && entry.cars.every(car=>typeof car==='string'&&car.trim()))
  }
 }
})
// Entirely fictional values for unit tests; never imported by the application.
const fixture={GT3:{'Test Circuit':100000},'Porsche Cup':{'Test Circuit':100000}}
test('lap parsing and formatting, valid actual dates',()=>{
 assert.equal(parseLap('1:40.001'),100001);assert.equal(parseLap('1:60.000'),0)
 assert.equal(parseLap('1:00.00'),0);assert.equal(parseLap('0:00.000'),0)
 assert.equal(formatLap(59999.9),'1:00.000');assert.equal(formatLap(0),'0:00.000')
 assert.equal(validDate('2026-02-30'),false);assert.equal(validDate('2024-02-29'),true)
})
test('journal validation rejects invalid counts, dates, positions and time',()=>{
 for(const bad of [{laps:'0'},{laps:'1.5'},{duration:'Infinity'},{date:'2026-02-30'},{finish:'1.5'},{lap:'x'},{track:' '}]){
  assert.ok(journalError({...base,...bad}))
 }
 assert.equal(journalError(base),'')
})
test('new journal PB has full editable shape and independent id',()=>{
 const x=journalPBUpdate([],base,makeId);assert.equal(x.status,'new')
 assert.equal(x.records[0].id,'new-pb');assert.notEqual(x.records[0].id,base.id)
 for(const k of ['ambient','trackTemp','sector1','sector2','sector3','notes','setupType'])assert.equal(typeof x.records[0][k],'string')
 assert.equal(x.records[0].setupType,'Not recorded')
})
test('faster replaces category only, slower and tied never replace',()=>{
 const existing={...base,id:'old-pb',carClass:' gt3 ',track:' TEST CIRCUIT ',car:'Other Car'}
 const other={...base,id:'wet-pb',conditions:'Wet'}
 const rows=[existing,other]
 assert.equal(journalPBUpdate(rows,withLap('1:41.000'),makeId).records,rows)
 assert.equal(journalPBUpdate(rows,base,makeId).status,'unchanged')
 const next=journalPBUpdate(rows,withLap('1:39.999'),makeId)
 assert.deepEqual(next.records.map(r=>r.id),['wet-pb','new-pb']);assert.equal(rows.length,2)
})
test('mixed is journal-only; damp and wet remain separate',()=>{
 assert.equal(journalPBUpdate([], {...base,conditions:'Mixed'},makeId).status,'mixed')
 for(const conditions of ['Damp','Wet'])assert.equal(journalPBUpdate([base],{...base,conditions},makeId).records.length,2)
 assert.equal(journalPBUpdate([],{...base,milliseconds:99},makeId).status,'invalid')
})
test('journal write must succeed before PB; failed PB can be retried without duplicate session',()=>{
 let calls=[]
 const args={rows:[],records:[],session:base,makeId,save:()=>{calls.push('journal');return false},persist:()=>{calls.push('PB');return true}}
 assert.equal(saveJournalAndPB(args),'journal-blocked');assert.deepEqual(calls,['journal'])
 calls=[];assert.equal(saveJournalAndPB({...args,save:()=>{calls.push('journal');return true},persist:()=>{calls.push('PB');return false}}),'pb-blocked');assert.deepEqual(calls,['journal','PB'])
 assert.equal(saveJournalAndPB({...args,rows:[base],save:rows=>{assert.equal(rows.length,1);return true}}),'new')
 assert.equal(saveJournalAndPB({...args,records:[base],save:()=>true,persist:()=>{throw Error('must not replace equal PB')}}),'unchanged')
})
test('deduplicate personal bests; malformed values not rated',()=>{
 assert.deepEqual(bestRecords([base,withLap('1:39.000',{id:'faster'}),{...base,milliseconds:0}]).map(x=>x.id),['faster'])
})
test('actual session fastest-lap history, chronological order and spread',()=>{
 assert.equal(paceSummary([]),null)
 assert.equal(paceSummary([base]).spread,null)
 const rows=[withLap('1:42.000',{id:'late',date:'2026-12-29'}),base,withLap('1:39.000',{id:'early',date:'2026-12-26'})]
 const p=paceSummary(rows);assert.equal(p.best,99000);assert.equal(p.spread,3000);assert.equal(p.change,-3000);assert.equal(Math.round(p.average),100333)
 assert.equal(comparableSessions([...rows,{...base,date:'bad'}]).length,3)
})
test('benchmark boundaries match displayed rounding; no real references in dataset',()=>{
 assert.ok(Object.values(dataset).every(group=>Object.keys(group).length===0))
 assert.equal(benchmarkTime(dataset,'GT3','Test Circuit'),null)
 assert.equal(rank(100000,null),'Pending')
 assert.equal(rank(1007,1000),'ALIEN');assert.equal(rank(1008,1000),'PLATINUM')
 for(const [ms,r] of [[100000,'ALIEN'],[100750,'ALIEN'],[100751,'PLATINUM'],[101500,'PLATINUM'],[101501,'GOLD'],[103000,'GOLD'],[103001,'SILVER'],[105000,'SILVER'],[105001,'BRONZE']])assert.equal(rank(ms,100000),r)
})
test('all session types use matching ACC condition benchmarks',()=>{
 assert.equal(referenceFor(fixture,base),100000)
 for(const session of ['Practice','Qualifying','Race','Hotlap'])assert.equal(referenceFor(fixture,{...base,session}),100000)
 for(const conditions of ['Wet','Damp'])assert.equal(referenceFor({GT3:{[conditions]:{'Test Circuit':110000}}},{...base,conditions}),110000)
 for(const bad of [{conditions:'Wet'},{conditions:'Damp'},{conditions:'Mixed'},{game:'Other'}])assert.equal(referenceFor(fixture,{...base,...bad}),null)
 assert.equal(referenceFor(fixture,{...base,carClass:'Cup',car:'Porsche 992 GT3 Cup'}),100000)
 assert.equal(referenceFor(fixture,{...base,carClass:'Cup',car:'Unknown Cup'}),null)
 assert.deepEqual(overallRating([base],dataset),{label:'Unrated',count:0})
 assert.deepEqual(overallRating([base],fixture),{label:'ALIEN',count:1})
})
test('damp PBs and new journal-generated record shape survive backup validation',()=>{
 const r={...base,conditions:'Damp'}
 const x=journalPBUpdate([],r,makeId)
 const result=validateBackup({'exopitwall-lap-records-v1':x.records,'exo-journal-v1':[r],'exo-hardware-v1':[]})
 assert.equal(result['exopitwall-lap-records-v1'][0].conditions,'Damp')
 assert.equal(result['exopitwall-lap-records-v1'][0].sector1,'')
 assert.equal(racePosition('1'),1);assert.equal(racePosition('1.2'),null);assert.equal(racePosition(''),null)
})

test('pace grouping never mixes simulator, class, circuit, conditions or session type',()=>{
 const rows=[base,withLap('1:39.000',{id:'same'}),{...base,id:'wet',conditions:'Wet'},{...base,id:'qual',session:'Qualifying'},{...base,id:'other-circuit',track:'Other Circuit'},{...base,id:'other-class',carClass:'GT4'},{...base,id:'other-sim',game:'Other'}]
 const {matches,controls}=selectPaceGroup(rows,{game:ACC,carClass:'GT3',track:'Test Circuit',conditions:'Dry',session:'Race'})
 assert.deepEqual(matches.map(r=>r.id),['session-one','same'])
 assert.equal(controls[3].options.includes('Wet'),true)
 assert.equal(selectPaceGroup(rows,{game:'Other',carClass:'GT4',track:'Missing'}).matches[0].id,'other-sim')
})

test('untimed journal notes survive full backup and never enter PB or pace calculations',()=>{
 const note={...base,lap:'',milliseconds:0,duration:'',laps:'',notes:'Review braking points'}
 let saved
 const result=saveJournalAndPB({rows:[],records:[base],session:note,
   makeId:()=>assert.fail('unexpected PB'),save:rows=>{saved=rows;return true},
   persist:()=>assert.fail('unexpected PB write')})
 assert.equal(result,'untimed')
 assert.deepEqual(comparableSessions(saved),[])
 assert.equal(bestRecords(saved).length,0)
 const backup={'exopitwall-lap-records-v1':[base],'exo-journal-v1':saved,'exo-hardware-v1':[]}
 assert.deepEqual(validateBackup(backup),backup)
 assert.throws(()=>validateBackup({...backup,'exopitwall-lap-records-v1':saved}))
 assert.throws(()=>validateBackup({...backup,'exo-journal-v1':[{...note,notes:''}]}))
})

test('optional journal details do not relax time validation or change PB eligibility',()=>{
 const session={...base,duration:'',laps:'',notes:'Corner exits'}
 assert.equal(journalPBUpdate([],session,makeId).status,'new')
 assert.equal(journalPBUpdate([base],session,makeId).status,'unchanged')
 for(const lap of ['', '1:02.', '0:00.000']) {
   assert.equal(journalPBUpdate([],{...session,lap},makeId).status,'invalid')
 }
})

test('pace rating counts one saved PB per key and skips missing benchmarks and invalid laps',()=>{
 const references={GT3:{...fixture.GT3,'Second Test Circuit':200000}}
 const second=withLap('3:28.000',{track:'Second Test Circuit'})
 const records=[base,withLap('1:48.000'),second,{...base,track:'No reference'},{...base,conditions:'Wet'}]
 assert.deepEqual(overallRating(records,references),{label:'GOLD',count:2})
 assert.deepEqual(overallRating([withLap('1:40.750')],references),{label:'ALIEN',count:1})
 assert.deepEqual(overallRating([withLap('1:40.751')],references),{label:'PLATINUM',count:1})
 assert.equal(referenceFor(references,{...base,milliseconds:1}),null)
 assert.deepEqual(overallRating([withLap('1:39.000',{session:'Practice'}),base],references),{label:'ALIEN',count:1})
})
test('legacy race positions survive edits and full backup round trips',()=>{
 const edited={...base,notes:'Review corner entry'}
 let rows
 saveJournalAndPB({rows:[base],records:[base],session:edited,makeId,save:value=>{rows=value;return true},persist:()=>assert.fail()})
 const data=validateBackup({'exopitwall-lap-records-v1':[base],'exo-journal-v1':rows,'exo-hardware-v1':[]})
 assert.deepEqual(data['exo-journal-v1'],[edited])
})
