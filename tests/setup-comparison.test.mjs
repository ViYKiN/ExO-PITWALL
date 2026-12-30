import test from 'node:test'
import assert from 'node:assert/strict'
import {compareSetups,compatibleSetups} from '../src/setupCompare.js'
import {readFileSync} from 'node:fs'

const setup=(carName='audi_r8_gt3',trackBopType=1,pressure=20,tc=3)=>({carName,trackBopType,
 basicSetup:{tyres:{tyrePressure:[pressure,20,20,20]},alignment:{camber:[1,1,1,1]},electronics:{tC1:tc},strategy:{fuel:50}},
 advancedSetup:{mechanicalBalance:{aRBFront:2},dampers:{bumpSlow:[3,3,3,3]},aeroBalance:{rearWing:4},drivetrain:{preload:5}}})

test('same car and BOP compare by collapsible categories with exact raw differences',()=>{
 const result=compareSetups(setup(),setup('audi_r8_gt3',1,22,4))
 assert.equal(result.error,'')
 const tyres=result.groups.find(group=>group.title==='Tyres')
 assert.equal(tyres.rows.find(row=>row.label==='Tyre Pressure · Left front').difference,2)
 assert.equal(tyres.rows.filter(row=>row.changed).length,1)
 assert.equal(result.groups.find(group=>group.title==='Electronics').rows.find(row=>row.key==='tC1').difference,1)
 assert.ok(result.groups.find(group=>group.title==='Dampers'))
})
test('incompatible or incomplete setups never produce a comparison',()=>{
 assert.match(compatibleSetups(setup(),setup('other_car')),/same car/)
 assert.match(compatibleSetups(setup(),setup('audi_r8_gt3',2)),/same track BOP/)
 assert.match(compatibleSetups(setup(),{carName:'audi_r8_gt3',trackBopType:1}),/complete ACC/)
 assert.equal(compareSetups(setup(),setup('other_car')).groups.length,0)
})
test('comparison remains behind existing PRO status and keeps free upload',()=>{
 const source=readFileSync(new URL('../src/SetupComparison.jsx',import.meta.url),'utf8')
 const app=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8')
 assert.match(source,/useDriverPro\(userId\)/)
 assert.match(source,/pro\.allowed\?<>/)
 assert.match(source,/ProGate feature="Setup Comparison"/)
 assert.match(source,/Show Differences Only/)
 assert.match(app,/<SetupComparison packs=\{setupPacks\} userId=\{cloudUser\}/)
 assert.match(app,/Upload Setup Pack/)
})
