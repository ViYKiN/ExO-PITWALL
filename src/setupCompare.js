const groups={basicSetup:{tyres:'Tyres',alignment:'Alignment',electronics:'Electronics',strategy:'Fuel and strategy'},advancedSetup:{mechanicalBalance:'Mechanical grip',dampers:'Dampers',aeroBalance:'Aerodynamics',drivetrain:'Drivetrain'}}
const corners=['Left front','Right front','Left rear','Right rear']
const label=key=>key.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/\b\w/g,c=>c.toUpperCase())
const cornerFields=new Set(['tyrePressure','camber','toe','wheelRate','bumpStopRateUp','bumpStopWindow','bumpSlow','bumpFast','reboundSlow','reboundFast','brakeDuct','rideHeight'])
const pathLabel=path=>path.split('.').map((part,index,all)=>/^\d+$/.test(part)
 ?cornerFields.has(all[index-1])?corners[Number(part)]||`Item ${Number(part)+1}`:`Item ${Number(part)+1}`
 :label(part)).join(' · ')
function flatten(node,prefix='',out=[],depth=0){
 if(depth>10||out.length>1200)throw Error('Setup contains too many settings to compare.')
 if(Array.isArray(node)){node.forEach((item,i)=>flatten(item,prefix?`${prefix}.${i}`:String(i),out,depth+1));return out}
 if(node&&typeof node==='object'){
  for(const [key,value] of Object.entries(node))flatten(value,prefix?`${prefix}.${key}`:key,out,depth+1)
  return out
 }
 if(node===null||!['number','string','boolean'].includes(typeof node))return out
 out.push({key:prefix,label:pathLabel(prefix),value:node})
 return out
}
export function compatibleSetups(left,right){
 if(!left||!right||typeof left.carName!=='string'||!left.carName.trim()||left.carName!==right.carName)return 'Choose setups for the same car.'
 if(!Number.isInteger(left.trackBopType)||left.trackBopType!==right.trackBopType)return 'Choose setups with the same track BOP type.'
 if(!left.basicSetup||!right.basicSetup||!left.advancedSetup||!right.advancedSetup)return 'Both files must contain complete ACC setups.'
 return ''
}
export function compareSetups(left,right){
 const error=compatibleSetups(left,right)
 if(error)return {error,groups:[]}
 const result=[]
 for(const [section,subgroups] of Object.entries(groups))for(const [key,title] of Object.entries(subgroups)){
  const a=new Map(flatten(left[section]?.[key]).map(row=>[row.key,row]))
  const b=new Map(flatten(right[section]?.[key]).map(row=>[row.key,row]))
  const rows=[...new Set([...a.keys(),...b.keys()])].sort().map(path=>{
   const before=a.get(path)?.value,after=b.get(path)?.value
   const changed=before!==after
   const difference=typeof before==='number'&&typeof after==='number'&&Number.isFinite(before)&&Number.isFinite(after)?after-before:null
   return {key:path,label:a.get(path)?.label||b.get(path)?.label||path,left:before,right:after,changed,difference}
  })
  if(rows.length)result.push({key:`${section}.${key}`,title,rows})
 }
 return {error:'',groups:result}
}
