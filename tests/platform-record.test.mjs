import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {platformLabel} from '../src/platformLabels.js'
import {platformChoices,singleRegisteredPlatform} from '../src/platformPolicy.js'
import {journalPBUpdate} from '../src/performance.js'

test('reported platform and verification evidence remain distinct',()=>{
 assert.equal(platformLabel({platform:'PS5',verified:false,verifiedPlatform:null}),'PS5 (self-reported)')
 assert.equal(platformLabel({platform:'PS5',verified:true,verifiedPlatform:'Xbox'}),'PS5 (self-reported) · Xbox (verification evidence)')
 assert.equal(platformLabel({platform:null,verified:true,verifiedPlatform:'Xbox'}),'Xbox (verification evidence)')
 assert.equal(platformLabel({platform:null,verified:false,verifiedPlatform:null}),'Platform not recorded')
 assert.equal(platformLabel({platform:'Xbox',verified:true}),'Xbox (verification evidence)')
})

test('only one compatible registered platform supplies a default',()=>{
 assert.equal(singleRegisteredPlatform('Assetto Corsa Competizione',['PS5']),'PS5')
 assert.equal(singleRegisteredPlatform('Assetto Corsa Competizione',['PS5','Xbox']),'')
 assert.equal(singleRegisteredPlatform('Assetto Corsa Competizione',['PC']),'')
 assert.deepEqual(platformChoices('Assetto Corsa Competizione'),['PS5','Xbox'])
})

test('journal-created personal best copies only a known self-reported platform',()=>{
 const base={game:'Assetto Corsa Competizione',carClass:'GT3',car:'Test car',track:'Brands Hatch',conditions:'Dry',session:'Practice',date:'2026-12-30',lap:'1:25.000',milliseconds:85000,duration:'',laps:'',id:'session',createdAt:1}
 assert.equal(journalPBUpdate([],{...base,platform:'PS5'},()=> 'pb').records[0].platform,'PS5')
 assert.equal(journalPBUpdate([],{...base,platform:'unknown'},()=> 'pb').records[0].platform,'')
})

test('projection keeps historical platform null and does not use self-report as proof',()=>{
 const sql=readFileSync(new URL('../supabase/sql/ExOPITWALL-V5-personal-best-platform.sql',import.meta.url),'utf8')
 assert.match(sql,/ADD COLUMN IF NOT EXISTS reported_platform text/)
 assert.match(sql,/l\.reported_platform AS platform/)
 assert.match(sql,/proof\.platform AS verified_platform/)
 assert.match(sql,/proof\.id IS NOT NULL AS verified/)
 assert.match(sql,/v\.status = 'approved'/)
 assert.doesNotMatch(sql,/UPDATE public\.leaderboard_laps SET reported_platform/)
})
