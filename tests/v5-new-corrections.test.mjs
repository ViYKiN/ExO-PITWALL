import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {wheelChoices,pedalChoices,validAccessories} from '../src/hardwareComponents.js'
import {cutoffTime,RANK_LIMITS} from '../src/performance.js'
import community from '../src/communityBenchmarks.json' with {type:'json'}

const read=name=>readFileSync(new URL(`../src/${name}`,import.meta.url),'utf8')

test('Journal keeps guest driving time calculation',()=>{
 const source=read('V5.jsx')
 assert.match(source,/const drivingTime=rows=>/)
 assert.match(source,/\["Total Driving Time",drivingTime\(sessions\)\]/)
})

test('Race Coach has no Standard return but other PRO gates can still use it',()=>{
 assert.match(read('RaceCoach.jsx'),/<ProGate feature="Race Coach" access=\{pro\}\/>/)
 assert.match(read('ProAccess.jsx'),/onBack&&<button/)
})

test('hardware accessories follow maker and platform, while legacy values survive editing',()=>{
 assert.ok(wheelChoices('Fanatec','Xbox','ClubSport DD').includes('CSL Elite Steering Wheel WRC'))
 assert.ok(!wheelChoices('Fanatec','Xbox','ClubSport DD').includes('ClubSport Steering Wheel RS'))
 assert.ok(pedalChoices('Thrustmaster','PS5').includes('T-LCM Pedals'))
 assert.equal(validAccessories({brand:'Fanatec',platform:'PS5',model:'ClubSport DD+',rim:'G920 integrated wheel',pedals:''}),false)
 assert.equal(validAccessories({brand:'Fanatec',platform:'PS5',model:'ClubSport DD+',rim:'Legacy custom rim',pedals:'Custom pedals'}),true)
 const legacy={brand:'Fanatec',platform:'PS5',rim:'G920 integrated wheel',pedals:'old pedals'}
 assert.equal(validAccessories({...legacy,model:'ClubSport DD+'},legacy),true)
})

test('old Gain value remains visible and customs have rename and delete controls',()=>{
 const source=read('V5.jsx')
 assert.match(source,/k==='Gain'\?settings\['In-game FFB'\]/)
 assert.match(source,/FFB Strength \(FF\)/)
 assert.match(source,/onRename=\{name=>/)
 assert.match(source,/onDelete=\{\(\)=>/)
 assert.match(source,/formRef\.current\?\.scrollIntoView/)
})

test('suggested verification thresholds use existing ALIEN cutoff, dry references and staff save',()=>{
 const source=read('ThresholdManagement.jsx')
 assert.match(source,/cutoffTime\(time,RANK_LIMITS\[0\]\)/)
 assert.match(source,/conditions:'Dry'/)
 assert.match(source,/Existing manual thresholds are never replaced/)
 assert.match(source,/thresholdAction\(\{/)
 assert.equal(cutoffTime(community.benchmarks.GT3.Barcelona,RANK_LIMITS[0]),103411)
})

test('ExO favicon variants exist',()=>{
 for(const name of ['favicon.svg','icon-192.png','icon-512.png','apple-touch-icon.png','site.webmanifest'])assert.ok(existsSync(new URL(`../public/${name}`,import.meta.url)))
})
