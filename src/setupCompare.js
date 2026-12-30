import {convertTyres,convertToe,convertCamber,convertCaster,convertElectronics,convertFuelStrategy,convertMechanicalGrip,convertDampers,convertAero} from './setupEngine/accConverter.js'

const corners=[['LEFT FRONT','leftFront'],['RIGHT FRONT','rightFront'],['LEFT REAR','leftRear'],['RIGHT REAR','rightRear']]
const row=(label,value,unit='',precision=null,display=null)=>({label,value,unit,precision,display:display??(value==null?'Unverified':`${value}${unit}`)})
const card=(heading,rows)=>({heading,rows})

// Mirror the fields and formatting shown by Setup Viewer; never enumerate raw JSON.
export function setupViewerGroups(setup){
 const t=convertTyres(setup),toe=convertToe(setup),camber=convertCamber(setup),caster=convertCaster(setup)
 const e=convertElectronics(setup),f=convertFuelStrategy(setup),m=convertMechanicalGrip(setup),d=convertDampers(setup),a=convertAero(setup)
 const tyres=corners.map(([heading,key])=>card(heading,[
  row('Tyre Pressure',t?.[key],' PSI',1,`${t?.[key]?.toFixed(1)??'Unavailable'} PSI`),
  row('Toe',toe?.[key],'°',2,toe?.[key]==null?'Unverified':`${toe[key].toFixed(2).replace('-', '−')}°`),
  row('Camber',camber?.[key],'°',1,camber?.[key]==null?'Unverified':`${camber[key].toFixed(1).replace('-', '−')}°`),
  ...(key==='leftFront'||key==='rightFront'?[row('Caster',caster?.[key],'°',1,caster?.[key]==null?'Unverified':`${caster[key].toFixed(1)}°`)]:[]),
 ]))
 const electronics=card('ELECTRONICS',[row('Traction Control',e?.tractionControl),row('ABS',e?.abs),row('ECU Map',e?.ecuMap),row('Telemetry Laps',e?.telemetryLaps),row('Traction Control 2',e?.tractionControl2)])
 const fuel=card('FUEL & STRATEGY',[row('Fuel',f?.fuel,' L'),row('Tyre Compound',f?.tyreCompound),row('Tyre Set',f?.tyreSet),row('Front Brake Pads',f?.frontBrakePads),row('Rear Brake Pads',f?.rearBrakePads),row('Fuel Per Lap',f?.fuelPerLap,' L',1)])
 const front=card('FRONT',[row('Front Anti-Roll Bar',m?.frontARB),row('Brake Power',m?.brakePower,'%'),row('Brake Bias',m?.brakeBias,'%'),row('Steer Ratio',m?.steerRatio)])
 const suspension=(m?.suspension??[]).map(w=>card(corners.find(([,key])=>key===w.corner)?.[0]??w.corner,[row('Wheel Rate',w.wheelRate,' N/m'),row('Bumpstop Rate',w.bumpstopRate),row('Bumpstop Range',w.bumpstopRange)]))
 const rear=card('REAR',[row('Rear Anti-Roll Bar',m?.rearARB),row('Differential Preload',m?.differentialPreload,' Nm')])
 const dampers=d.map(w=>card(corners.find(([,key])=>key===w.corner)?.[0]??w.corner,[row('Bump',w.bump),row('Fast Bump',w.fastBump),row('Rebound',w.rebound),row('Fast Rebound',w.fastRebound)]))
 const aero=[card('REAR',[row('Ride Height',a?.rearRideHeight,' mm'),row('Rear Wing',a?.rearWing),row('Brake Ducts',a?.rearBrakeDuct)]),card('FRONT',[row('Ride Height',a?.frontRideHeight,' mm'),row('Brake Ducts',a?.frontBrakeDuct)])]
 return [{title:'Tyres',cards:tyres},{title:'Electronics',cards:[electronics]},{title:'Fuel & Strategy',cards:[fuel]},{title:'Mechanical Grip',cards:[front,...suspension,rear]},{title:'Dampers',cards:dampers},{title:'Aero',cards:aero}]
}
export function compatibleSetups(left,right){
 if(!left||!right||typeof left.carName!=='string'||!left.carName.trim()||left.carName!==right.carName)return 'Choose setups for the same car.'
 if(!Number.isInteger(left.trackBopType)||left.trackBopType!==right.trackBopType)return 'Choose setups with the same track BOP type.'
 if(!left.basicSetup||!right.basicSetup||!left.advancedSetup||!right.advancedSetup)return 'Both files must contain complete ACC setups.'
 return ''
}
function difference(left,right){
 if(left.display===right.display)return '—'
 const before=Number(left.value),after=Number(right.value)
 if(left.value==null||right.value==null||left.value===''||right.value===''||!Number.isFinite(before)||!Number.isFinite(after))return 'Changed'
 const precision=left.precision??right.precision??Math.min(3,Math.max((String(left.value).split('.')[1]??'').length,(String(right.value).split('.')[1]??'').length))
 const delta=Number((after-before).toFixed(precision))
 if(delta===0)return 'Changed'
 return `${delta>0?'+':'−'}${Math.abs(delta).toFixed(precision)}${left.unit}`
}
export function compareSetups(left,right){
 const error=compatibleSetups(left,right)
 if(error)return {error,groups:[]}
 const before=setupViewerGroups(left),after=setupViewerGroups(right)
 const groups=before.map((group,index)=>({title:group.title,key:group.title,cards:group.cards.map((source,cardIndex)=>({
  heading:source.heading,key:`${group.title}:${cardIndex}`,
  rows:source.rows.map((item,rowIndex)=>{const target=after[index].cards[cardIndex].rows[rowIndex];return {key:`${cardIndex}:${item.label}`,label:item.label,left:item.display,right:target.display,changed:item.display!==target.display,difference:difference(item,target)}})
 }))}))
 return {error:'',groups}
}
