import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {selectedTeam,teamMembershipLabel} from '../src/teamLabels.js'

const read=path=>readFileSync(new URL(`../${path}`,import.meta.url),'utf8')

test('Manage Teams labels show name, tag and role without exposing missing UUIDs',()=>{
 const id='b6dd4c12-a22d-4dd0-bb1a-10dc02d7111c'
 assert.equal(teamMembershipLabel({teamId:id,name:'Apex Racing',tag:'APEX',role:'owner'}),'Apex Racing (APEX) · Owner')
 assert.equal(teamMembershipLabel({teamId:id,name:'Apex Racing',role:'owner'}),'Apex Racing (tag unavailable) · Owner')
 assert.equal(teamMembershipLabel({teamId:id,role:'driver'}),'Team details unavailable · Driver')
 assert.doesNotMatch(teamMembershipLabel({teamId:id,role:'driver'}),new RegExp(id))
 const ui=read('src/MemberTeamHub.jsx')
 assert.match(ui,/value=\{m.teamId\}>\{teamMembershipLabel\(m\)\}/)
 assert.match(ui,/Team names or tags are unavailable/)
})

test('two owned teams retain UUID selection and switch to the matching team detail',()=>{
 const teams=[{teamId:'11111111-1111-4111-8111-111111111111',name:'First',tag:'ONE',role:'owner'},
  {teamId:'22222222-2222-4222-8222-222222222222',name:'Second',tag:'TWO',role:'owner'}]
 assert.equal(selectedTeam(teams,null)?.teamId,teams[0].teamId)
 assert.equal(selectedTeam(teams,teams[1].teamId)?.teamId,teams[1].teamId)
 assert.equal(selectedTeam(teams,teams[0].teamId)?.teamId,teams[0].teamId)
 const ui=read('src/MemberTeamHub.jsx')
 assert.match(ui,/onChange=\{e=>M\(e.target.value\)\}/)
 assert.match(ui,/key=\{managedTeam.teamId\} id=\{managedTeam.teamId\}/)
 const migration=read('supabase/sql/ExOPITWALL-V5-team-multi-membership.sql')
 assert.match(migration,/'name',t.name,'tag',t.tag/)
 const rollback=read('supabase/tests/team-multi-rollback.sql')
 assert.match(rollback,/Owned team labels missing/)
 assert.match(rollback,/Switching owned team details failed/)
})
