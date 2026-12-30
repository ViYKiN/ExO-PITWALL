import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {coachTopics,coachContexts} from '../supabase/seed/raceCoachSeed.mjs'
import {coachResponse} from '../src/raceCoachMatch.js'
import {validateBackup} from '../src/Backup.js'

const bank={topics:coachTopics.map(([id,category,title,aliases,answer,source])=>({id,category,title,aliases,answer,source})),contexts:coachContexts.map(([id,aliases,advice])=>({id,aliases,advice})),custom:[]}
test('reviewed bank has at least 300 distinct context-specific answers',()=>{
 const answers=bank.topics.flatMap(topic=>bank.contexts.map(context=>topic.answer+(context.advice?' '+context.advice:'')))
 assert.ok(answers.length>=300)
 assert.equal(new Set(answers).size,answers.length)
 assert.ok(bank.topics.some(topic=>topic.category==='Circuit guidance'))
})
test('known wording matches and unknown or ambiguous questions do not invent answers',()=>{
 assert.match(coachResponse(bank,'How do I trail brake?').answer,/progressively release/)
 assert.match(coachResponse(bank,'How should I defend a corner?').answer,/defensive position/)
 assert.match(coachResponse(bank,'How can I brake in the wet?').answer,/wet/)
 assert.match(coachResponse(bank,'Any tips for Monza Turn 1?').answer,/chicane/)
 assert.equal(coachResponse(bank,'Who won yesterday?'),null)
 assert.equal(coachResponse(bank,'Tell me something useful'),null)
})
test('private SQL gate and staff path use established permissions',()=>{
 const sql=readFileSync(new URL('../supabase/sql/ExOPITWALL-V5-race-coach.sql',import.meta.url),'utf8')
 const staff=readFileSync(new URL('../supabase/functions/admin-drivers/index.ts',import.meta.url),'utf8')
 assert.match(sql,/NOT public\.exo_my_driver_pro\(\)/)
 assert.match(sql,/REVOKE ALL ON public\.race_coach_topics,public\.race_coach_contexts,public\.race_coach_custom_answers,public\.race_coach_reports FROM PUBLIC,anon,authenticated/)
 assert.match(staff,/Read live Discord membership\/roles on EVERY call/)
 assert.match(staff,/coach_add_answer/)
})
test('saved coach answer round-trips in journal backup without becoming a session',()=>{
 const note={id:'coach-1',kind:'coach_note',game:'Assetto Corsa Competizione',question:'How do I trail brake?',answer:'Release the brake progressively.',date:'2026-12-30',createdAt:1}
 const data={'exopitwall-lap-records-v1':[],'exo-journal-v1':[note],'exo-hardware-v1':[]}
 assert.deepEqual(validateBackup(data)['exo-journal-v1'],[note])
})
