import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {compareSetups,compatibleSetups,setupViewerGroups} from '../src/setupCompare.js'
import {convertTyres,convertToe,convertCamber,convertCaster,convertElectronics,convertFuelStrategy,convertMechanicalGrip,convertDampers,convertAero} from '../src/setupEngine/accConverter.js'

const source=readFileSync(new URL('../src/SetupComparison.jsx',import.meta.url),'utf8')
const app=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8')
const file=readFileSync(new URL('../tests-setups/GO 1.9.8 992 CUP BRH R Esport.json',import.meta.url),'utf8')
const file2=readFileSync(new URL('../tests-setups/GO 1.9.8 992 CUP BRH R Esport V2.json',import.meta.url),'utf8')
const first=JSON.parse(file),second=JSON.parse(file2)

test('the two acceptance ACC files show identical values in Viewer and Comparison',()=>{
 const compared=compareSetups(first,second)
 assert.equal(compared.error,'')
 const left=setupViewerGroups(first),right=setupViewerGroups(second)
 for(let g=0;g<left.length;g++)for(let c=0;c<left[g].cards.length;c++)for(let r=0;r<left[g].cards[c].rows.length;r++){
  const item=compared.groups[g].cards[c].rows[r]
  assert.equal(item.left,left[g].cards[c].rows[r].display)
  assert.equal(item.right,right[g].cards[c].rows[r].display)
 }
 // Independent Viewer expressions for representative values in every category.
 const displayed=(g,c,r)=>compared.groups[g].cards[c].rows[r]
 assert.equal(displayed(0,0,0).left,`${convertTyres(first).leftFront.toFixed(1)} PSI`)
 assert.equal(displayed(0,0,1).left,`${convertToe(first).leftFront.toFixed(2).replace('-','−')}°`)
 assert.equal(displayed(0,0,2).left,`${convertCamber(first).leftFront.toFixed(1).replace('-','−')}°`)
 assert.equal(displayed(0,0,3).left,`${convertCaster(first).leftFront.toFixed(1)}°`)
 assert.equal(displayed(1,0,0).left,String(convertElectronics(first).tractionControl))
 assert.equal(displayed(2,0,0).left,`${convertFuelStrategy(first).fuel} L`)
 assert.equal(displayed(3,0,0).left,String(convertMechanicalGrip(first).frontARB))
 assert.equal(displayed(4,0,0).left,String(convertDampers(first)[0].bump))
 assert.equal(displayed(5,0,0).left,`${convertAero(first).rearRideHeight} mm`)
 assert.ok(compared.groups.flatMap(g=>g.cards.flatMap(c=>c.rows)).some(r=>r.changed))
 assert.ok(!JSON.stringify(compared.groups).includes('staticCamber'))
})
test('compatibility and PRO restrictions remain in place',()=>{
 assert.match(compatibleSetups(first,{...second,carName:'another_car'}),/same car/)
 assert.match(compatibleSetups(first,{...second,trackBopType:99}),/same track BOP/)
 assert.match(compatibleSetups(first,{carName:first.carName,trackBopType:first.trackBopType}),/complete ACC/)
 assert.match(source,/useDriverPro\(userId\)/)
 assert.match(source,/ProGate feature="Setup Comparison"/)
 assert.match(source,/Show Differences Only/)
 assert.match(app,/<SetupComparison packs=\{setupPacks\} userId=\{cloudUser\}/)
 assert.match(app,/Upload Setup Pack/)
})
