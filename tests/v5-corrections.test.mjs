import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {catalogueBrands,catalogueModels,controllerChoices,validHardwareModel} from '../src/hardwareModels.js'

const source=name=>readFileSync(new URL(`../src/${name}`,import.meta.url),'utf8')

test('console catalogues retain Logitech gear variants and reject incompatible saves',()=>{
 assert.ok(catalogueModels('Logitech','PS5').includes('G29 Driving Force'))
 assert.ok(catalogueModels('Logitech','Xbox').includes('G920 Driving Force'))
 assert.ok(catalogueModels('Logitech','PS5').includes('G923 (PlayStation)'))
 assert.ok(catalogueModels('Logitech','Xbox').includes('G923 (Xbox)'))
 assert.ok(!catalogueModels('Logitech','PS5').includes('G920 Driving Force'))
 assert.ok(catalogueBrands('All Platforms').includes('Simucube'))
 assert.ok(catalogueModels('Simucube','All Platforms').includes('Simucube 2 Pro'))
 assert.ok(!catalogueBrands('PS5').includes('Simucube'))
 assert.ok(controllerChoices('All Platforms').includes('Xbox Wireless Controller'))
 assert.ok(controllerChoices('All Platforms').includes('DualSense wireless controller'))
 assert.equal(validHardwareModel({type:'Wheelbase',brand:'Logitech',model:'G920 Driving Force',platform:'PS5'}),false)
 assert.equal(validHardwareModel({type:'Wheelbase',brand:'Logitech',model:'G29 Driving Force',platform:'PS5'}),true)
})

test('Performance no longer reads Journal while Journal and PB rules remain',()=>{
 const v5=source('V5.jsx')
 const performance=v5.slice(v5.indexOf('function PaceRating('),v5.indexOf('const brands='))
 assert.doesNotMatch(performance,/Pace History|exo-journal-v1|<PaceHistory|Driving Activity/)
 assert.match(performance,/bestRecords\(records\)/)
 assert.match(performance,/eligibleForRating/)
 assert.match(v5,/export function Journal/)
})

test('Setup Comparison is a persistent top tab and premium opens Membership in place',()=>{
 const app=source('App.jsx'),modal=source('MembershipModal.jsx'),comparison=source('SetupComparison.jsx')
 assert.match(app,/setup-main-tabs/)
 assert.match(app,/hidden=\{setupView!=='Setup Comparison'\}/)
 assert.match(app,/membershipFocus\.current=document\.activeElement;setMembershipOpen\(true\)/)
 assert.match(app,/<MembershipModal userId=\{cloudUser\}/)
 assert.match(modal,/role="dialog" aria-modal="true"/)
 assert.match(modal,/returnFocus\?\.focus/)
 assert.match(comparison,/useDriverPro\(userId\)/)
})
