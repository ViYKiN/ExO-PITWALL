import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {modelChoices,modelSelection,modelPlatforms,validHardwareModel} from '../src/hardwareModels.js'
import {validateBackup} from '../src/Backup.js'

test('Hardware Garage keeps saved profiles and exposes only documented presets', () => {
  const source = readFileSync(new URL('../src/V5.jsx', import.meta.url), 'utf8')
  assert.match(source, /const\s+brands\s*=/)
  assert.match(source, /const controllerSettings=\['Vibration Intensity','Deadzone','Speed Sensitivity','Speed Filter','Steer Speed','Steer Gamma','Steer Assist','Control Bindings'\]/)
  assert.match(source, /const clubSportDdPlusSettings=\['SEN','FF','FUL','NDP','NFR','NIN','INT','FEI','FOR','SPR','DPR'\]/)
  assert.match(source, /catalogueModels\(f\.brand,catalogueFilter\)/)
  assert.match(source, /const custom=Object\.keys\(settings\)\.filter/)
  assert.match(source, /rows\.filter\(r=>r\.id!==f\.id\)/)
  assert.match(source, /<details className="hardware-settings">/)
  assert.doesNotMatch(source, /<details className="hardware-settings" open/)
})

test('model choices follow manufacturer and reject cross-brand selections',()=>{
 assert.ok(modelChoices('Fanatec').includes('ClubSport DD+'))
 assert.equal(modelSelection('MOZA Racing','ClubSport DD+'),'custom')
 assert.deepEqual(modelPlatforms('MOZA Racing','R3'),['Xbox'])
 assert.equal(validHardwareModel({type:'Wheelbase',brand:'MOZA Racing',model:'ClubSport DD+'}),false)
 assert.equal(validHardwareModel({type:'Wheelbase',brand:'MOZA Racing',model:'R3',platform:'Xbox'}),true)
 assert.equal(validHardwareModel({type:'Wheelbase',brand:'MOZA Racing',model:'R3',platform:'PS5'}),false)
 assert.equal(validHardwareModel({type:'Wheelbase',brand:'Fanatec',model:'CSL DD',platform:'PS5'}),false)
 assert.equal(validHardwareModel({type:'Wheelbase',brand:'Other',model:'My unlisted base'}),true)
 assert.equal(validHardwareModel({type:'Controller',brand:'Controller',model:''}),true)
 assert.equal(validHardwareModel({type:'Wheelbase',brand:'MOZA Racing',model:'ClubSport DD+',platform:'PS5'},{brand:'MOZA Racing',model:'ClubSport DD+',platform:'PS5'}),true)
})

test('current and historical hardware survives backup validation',()=>{
 const base={id:'one',name:'Wheel',brand:'Fanatec',model:'ClubSport DD+',game:'Assetto Corsa Competizione',platform:'PS5',settings:{SEN:'1080',BRF:'55'}}
 const controller={...base,id:'two',name:'Pad',type:'Controller',brand:'Controller',model:'',settings:{Deadzone:'2'}}
 const records={'exopitwall-lap-records-v1':[],'exo-journal-v1':[],'exo-hardware-v1':[base,controller]}
 assert.deepEqual(validateBackup(records)['exo-hardware-v1'],[base,controller])
})

test('race positions remain in individual journal details and editor',()=>{
 const source=readFileSync(new URL('../src/V5.jsx',import.meta.url),'utf8')
 assert.match(source,/\['Starting position',r\.start\]/)
 assert.match(source,/label="Finishing position" value=\{f\.finish/)
 assert.match(source,/f\.session==='Race'&&<details/)
})

test('Account deletion stays under Sign Out with its confirmation', () => {
  const source = readFileSync(new URL('../src/Account.jsx', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /Account Settings/)
  assert.match(source, /Sign Out<\/button><button className="account-danger account-delete-entry"/)
  assert.match(readFileSync(new URL('../src/Account.css', import.meta.url), 'utf8'), /\.account-delete-entry\{margin-top:10px\}/)
  assert.match(source, /page==='home'&&deleting&&<section/)
  assert.match(source, /Type DELETE to confirm/)
  assert.match(source, /Current password/)
})

test('Missing identity RPC fails closed', () => {
  const profile = readFileSync(new URL('../src/DriverProfile.jsx', import.meta.url), 'utf8')
  assert.match(profile, /identityResult\.error\?\.code==='PGRST202'/)
  assert.match(profile, /if\(failed\)return <p role="alert"/)
})
