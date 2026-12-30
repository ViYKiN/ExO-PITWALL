import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {performanceProAnalysis,nextRatingTarget} from '../src/performancePro.js'
import {cutoffTime} from '../src/performance.js'
import {modelChoices,modelPlatforms,controllerChoices,validHardwareModel,hardwareSources} from '../src/hardwareModels.js'

const lap=(id,track,ms,conditions='Dry')=>({id,game:'Assetto Corsa Competizione',carClass:'GT3',car:'BMW M4 GT3',track,conditions,session:'Practice',date:'2026-12-30',lap:`${Math.floor(ms/60000)}:${((ms%60000)/1000).toFixed(3).padStart(6,'0')}`,milliseconds:ms})
test('exact next target follows existing millisecond cutoffs',()=>{
 const ref=100000
 assert.deepEqual(nextRatingTarget(106000,ref),{rating:'SILVER',cutoff:cutoffTime(ref,1050),improvement:1000})
 assert.deepEqual(nextRatingTarget(101600,ref),{rating:'PLATINUM',cutoff:cutoffTime(ref,1015),improvement:100})
 assert.equal(nextRatingTarget(100000,ref),null)
})
test('PRO analysis separates rated, pending and ineligible laps',()=>{
 const analysis=performanceProAnalysis([lap('a','Monza',101000),lap('b','Spa',104000),lap('c','Pending',105000),{...lap('d','Monza',110000,'Wet'),conditions:'Mixed'}],{GT3:{Monza:100000,Spa:100000}})
 assert.equal(analysis.rated.length,2)
 assert.equal(analysis.pending.length,1)
 assert.equal(analysis.unrated.length,1)
 assert.equal(analysis.strongest.track,'Monza')
 assert.equal(analysis.weakest.track,'Spa')
 assert.equal(Object.values(analysis.distribution).reduce((a,b)=>a+b,0),2)
})
test('catalogue covers every listed manufacturer and platform-specific controllers',()=>{
 const source=readFileSync(new URL('../src/V5.jsx',import.meta.url),'utf8')
 const brands=/const brands=\[([^\]]+)\]/.exec(source)[1].match(/'[^']+'/g).map(x=>x.slice(1,-1)).filter(x=>x!=='Other')
 assert.ok(brands.every(brand=>modelChoices(brand).length>0))
 assert.ok(brands.every(brand=>/^https:\/\//.test(hardwareSources[brand])))
 assert.deepEqual(modelPlatforms('MOZA Racing','R3'),['Xbox'])
 assert.ok(controllerChoices('PS5').includes('DualSense Edge wireless controller'))
 assert.ok(controllerChoices('Xbox').includes('Xbox Wireless Controller'))
 assert.equal(validHardwareModel({type:'Controller',brand:'Controller',model:'DualSense wireless controller',platform:'Xbox'}),false)
 assert.equal(validHardwareModel({type:'Controller',brand:'Controller',model:'DualSense wireless controller',platform:'PS5'}),true)
})
test('PRO tabs and public badge remain gated and privacy-bound',()=>{
 const view=readFileSync(new URL('../src/V5.jsx',import.meta.url),'utf8')
 const badge=readFileSync(new URL('../supabase/sql/ExOPITWALL-V5-public-pace-badge.sql',import.meta.url),'utf8')
 assert.match(view,/proTab&&!access\.allowed\?<ProGate/)
 assert.match(view,/\{name:'Circuit Analysis',pro:true\}/)
 assert.match(view,/\{name:'Benchmarks',pro:true\}/)
 assert.match(badge,/leaderboard_visibility v ON v\.user_id=p\.user_id AND v\.enabled/)
 assert.match(badge,/NOT public\.exo_member_profiles_allowed\(\)/)
 assert.match(badge,/REVOKE ALL ON public\.exo_pace_badge_benchmarks FROM PUBLIC,anon,authenticated/)
 const membership=readFileSync(new URL('../src/Membership.jsx',import.meta.url),'utf8')
 for(const feature of ['Overall Pace Rating','Circuit ratings','Compare saved setups','Race Coach'])assert.ok(membership.includes(feature))
 assert.doesNotMatch(membership,/Advanced team comparison and endurance planning/)
})
