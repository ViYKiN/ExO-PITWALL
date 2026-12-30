import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

test('Hardware Garage keeps saved profiles and exposes only documented presets', () => {
  const source = readFileSync(new URL('../src/V5.jsx', import.meta.url), 'utf8')
  assert.match(source, /const\s+brands\s*=/)
  assert.match(source, /const controllerSettings=\['Vibration Intensity','Deadzone','Speed Sensitivity','Speed Filter','Steer Speed','Steer Gamma','Steer Assist','Control Bindings'\]/)
  assert.match(source, /const clubSportDdPlusSettings=\['SEN','FF','FUL','NDP','NFR','NIN','INT','FEI','FOR','SPR','DPR'\]/)
  assert.match(source, /f\.model\.trim\(\)==='ClubSport DD\+'/)
  assert.match(source, /const custom=Object\.keys\(settings\)\.filter/)
  assert.match(source, /rows\.filter\(r=>r\.id!==f\.id\)/)
  assert.match(source, /<details className="hardware-settings">/)
  assert.doesNotMatch(source, /<details className="hardware-settings" open/)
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
