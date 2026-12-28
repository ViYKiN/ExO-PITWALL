// SPDX-License-Identifier: GPL-3.0-only
import {containsPromotion, PROMOTION_MESSAGE} from './contentPolicy.js'
export const PRESETS=['Balanced','Long first','Short first','Long final','Minimum refuel','Custom']
export const RACE_FIELDS=['carClass','car','track','duration','lap','fuel','tank','reserve','formation','stops','refuel','tyres','window','open','close','category','drivers','swaps','max']
export const emptyAdvanced=()=>({preset:'Balanced',fuelMode:'Automatic',custom:[],manual:[]})
const EPS=1e-8
const num=v=>typeof v==='string'&&/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(v)?Number(v):NaN
const whole=v=>typeof v==='string'&&/^\d{1,6}$/.test(v)?Number(v):NaN
const ceil=n=>Math.ceil(n-EPS)
const floor=n=>Math.floor(n+EPS)
const lapSeconds=v=>{const m=/^(\d{1,2}):([0-5]\d)\.(\d{3})$/.exec(v||'');return m?Number(m[1])*60+Number(m[2])+Number(m[3])/1000:0}
export function raceInputs(f){
 const seconds=lapSeconds(f.lap),duration=num(f.duration),fuel=num(f.fuel),tank=num(f.tank),stops=whole(f.stops)
 const laps=Math.floor(duration*60000/Math.round(seconds*1000))+1,reserve=whole(f.reserve)*fuel,formation=f.formation==='Full'?fuel:0.5
 if(![seconds,duration,fuel,tank,laps,reserve,formation,stops].every(Number.isFinite)||seconds<=0||duration<=0||fuel<=0||tank<=0||laps<1||laps>=10000||stops<0||stops>10||!['0','1','2','3'].includes(f.reserve))return {error:'Enter valid race and fuel information.'}
 if(f.fuelStanding!==undefined&&!['Yes','No'].includes(f.fuelStanding))return {error:'Enter a valid fuel standing time.'}
 if(f.category!=='Solo Race')return {error:'Driver swap and maximum stint scheduling are not validated yet. Use Solo Race for this advanced preview.'}
 if(f.window==='Yes'&&(!Number.isFinite(num(f.open))||!Number.isFinite(num(f.close))||num(f.close)<=num(f.open)||num(f.close)>duration))return {error:'Enter a valid mandatory pit window.'}
 return {seconds,duration,fuel,tank,stops,laps,reserve,formation}
}
export function balancedLaps(laps,n){return Array.from({length:n},(_,i)=>Math.floor(laps/n)+(i<laps%n?1:0))}
export function stintLengths(laps,n,preset,custom=[]){
 if(!Number.isInteger(n)||n<1||n>100||!Number.isInteger(laps)||laps<n||laps>=10000)return []
 const balanced=balancedLaps(laps,n)
 if(preset==='Balanced')return balanced
 if(preset==='Custom'){
  const first=balanced.slice(0,-1).map((v,i)=>custom[i]==null?v:whole(custom[i]))
  return [...first,laps-first.reduce((a,b)=>a+b,0)]
 }
 const weights=balanced.map((_,i)=>preset==='Long first'&&i===0?2:preset==='Short first'&&i===0?0.5:preset==='Long final'&&i===n-1?2:1)
 const sum=weights.reduce((a,b)=>a+b,0)
 const shares=weights.map(w=>(laps-n)*w/sum)
 const counts=shares.map(v=>1+Math.floor(v))
 const order=shares.map((v,i)=>({i,remainder:v-Math.floor(v)})).sort((a,b)=>b.remainder-a.remainder||a.i-b.i)
 for(let i=0,left=laps-counts.reduce((a,b)=>a+b,0);i<left;i++)counts[order[i].i]++
 return counts
}
export function allocateFuel(counts,r,mandatoryRefuel,manual=[]){
 let carry=0,done=0
 return counts.map((count,i)=>{
  const use=count*r.fuel+(i===0?r.formation:0)
  const suggested=Math.max(i>0&&i<=r.stops&&mandatoryRefuel?1:0,ceil(use+r.reserve-carry),0)
  const add=manual[i]==null?suggested:whole(manual[i])
  const start=carry+add
  carry=start-use;done+=count
  return {count,done,add,start,carry,suggested,remaining:floor(carry)}
 })
}
// ACC in-game MFD evidence: 1 L = 3.2 s, 10 L = 5 s, 20 L = 7 s,
// 30 L = 9 s, 40 L = 11 s, 50 L = 13 s, 110 L = 25 s,
// 119 L = 26.8 s. Variable fuel + tyres still needs direct verification.
export function fuelServiceSeconds(f,litres){
 if(!Number.isFinite(litres)||litres<0)return NaN
 if(litres===0)return 0
 return f.fuelStanding==='Yes'?25:3+litres/5
}
const standingFor=(f,litres,hasTyres)=>{
 const fuel=fuelServiceSeconds(f,litres)
 if(!Number.isFinite(fuel))return NaN
 // Retain the existing combined-service estimate, never below fuel-only time.
 return hasTyres?litres>0?Math.max(30,fuel):25:fuel
}
export function pitServiceSchedule(f,plan,seconds){
 let elapsed=0
 return plan.slice(0,-1).map((p,i)=>{
  const fuelSeconds=fuelServiceSeconds(f,plan[i+1].add)
  const tyreSeconds=f.tyres==='Yes'&&i===Math.floor(plan.length/2)-1?25:0
  const standingSeconds=standingFor(f,plan[i+1].add,tyreSeconds>0)
  const arrivalSeconds=p.done*seconds+elapsed
  elapsed+=standingSeconds
  return {fuelSeconds,tyreSeconds,standingSeconds,arrivalSeconds}
 })
}
export const totalStanding=stops=>stops.reduce((sum,p)=>sum+p.standingSeconds,0)
export const standingLabel=seconds=>Number.isFinite(seconds)?Number(seconds.toFixed(1))+' sec':'—'

// Load as much useful race fuel as the tank allows, leaving the minimum
// mandatory additions for later stops. Never fill unused tank space just
// because it is available. Values are whole litres; carry stays precise.
function minimumFuelLoad(r,mandatory,i,done,carry){
 const required=mandatory&&i>0&&i<=r.stops?1:0
 const future=mandatory?Math.max(0,r.stops-i):0
 const use=(r.laps-done)*r.fuel+(i===0?r.formation:0)
 return Math.max(0,Math.min(floor(r.tank-carry),Math.max(required,ceil(use+r.reserve-carry-future),0)))
}
function minimumFuelCounts(f,r,n){
 const counts=[]
 let carry=0,done=0,elapsed=0
 const mandatory=f.refuel==='Yes'
 // Reserve time for later mandatory stops using an upper bound on useful
 // refuel quantities, not a full-tank stop when only a splash is needed.
 // Mandatory stops remain the first r.stops stops.
 const tyreAt=i=>f.tyres==='Yes'&&i===Math.floor(n/2)-1?25:0
 for(let i=0;i<n;i++){
  const add=minimumFuelLoad(r,mandatory,i,done,carry)
  if(add< (mandatory&&i>0&&i<=r.stops?1:0))return null
  const start=carry+add
  const formation=i===0?r.formation:0
  let count=Math.min(r.laps-done-(n-i-1),floor((start-formation-r.reserve)/r.fuel))
  if(i===n-1){
   if(count!==r.laps-done)return null
  }else if(i<r.stops){
   let laterDelay=0
   const remainingFuel=ceil((r.laps-done)*r.fuel+formation+r.reserve-start)
   const upperAdd=Math.min(floor(r.tank),Math.max(mandatory?1:0,remainingFuel-(mandatory?r.stops-i-1:0)))
   for(let j=i;j<r.stops-1;j++)laterDelay+=standingFor(f,upperAdd,tyreAt(j)>0)
   const close=f.window==='Yes'?num(f.close):r.duration
   count=Math.min(count,floor((close*60-elapsed-laterDelay)/r.seconds)-done-(r.stops-1-i))
   if(f.window==='Yes'&&(done+count)*r.seconds+elapsed<num(f.open)*60-EPS)return null
  }
  if(count<1)return null
  done+=count
  carry=start-count*r.fuel-formation
  counts.push(count)
  if(i<n-1)elapsed+=standingFor(f,minimumFuelLoad(r,mandatory,i+1,done,carry),tyreAt(i)>0)
 }
 return counts
}
function allocateMinimumFuel(counts,r,mandatory,manual=[]){
 let carry=0,done=0
 return counts.map((count,i)=>{
  const suggested=minimumFuelLoad(r,mandatory,i,done,carry)
  const add=manual[i]==null?suggested:whole(manual[i])
  const start=carry+add
  carry=start-count*r.fuel-(i===0?r.formation:0)
  done+=count
  return {count,done,add,start,carry,suggested,remaining:floor(carry)}
 })
}
export function advancedPlan(f,settings){
 const r=raceInputs(f)
 if(r.error)return {error:r.error,plan:[],warnings:[],n:0}
 const minimum=Math.max(r.stops+1,f.tyres==='Yes'?2:1)
 let n=minimum,minimumCounts=null
 for(;n<=Math.min(r.laps,100);n++){
  if(settings.preset==='Minimum refuel'){
   minimumCounts=minimumFuelCounts(f,r,n)
   if(minimumCounts)break
  }else if(allocateFuel(balancedLaps(r.laps,n),r,f.refuel==='Yes').every(p=>p.start<=r.tank+EPS))break
 }
 if(n>Math.min(r.laps,100))return {...r,error:settings.preset==='Minimum refuel'?'No feasible minimum-refuel plan found. Check fuel, reserve and pit window, or try another preset.':'No feasible tank allocation. Check fuel, tank and race requirements.',plan:[],warnings:[],n:0}
 const counts=minimumCounts||stintLengths(r.laps,n,settings.preset,settings.custom)
 if(counts.some(c=>!Number.isInteger(c)||c<1)||counts.reduce((a,b)=>a+b,0)!==r.laps)return {...r,n,counts,plan:[],warnings:[],error:'Every stint needs at least one lap. Adjust the custom stints.'}
 const plan=(minimumCounts?allocateMinimumFuel:allocateFuel)(counts,r,f.refuel==='Yes',settings.fuelMode==='Manual'?settings.manual:[])
 const pitStops=pitServiceSchedule(f,plan,r.seconds)
 const warnings=[]
 for(const [i,p] of plan.entries()){
  if(!Number.isFinite(p.add)||p.add<0){warnings.push('Stint '+(i+1)+': enter a valid whole-litre fuel load.');continue}
  if(p.start>r.tank+EPS)warnings.push('Stint '+(i+1)+': fuel tank capacity exceeded.')
  if(p.carry < -EPS)warnings.push('Stint '+(i+1)+': insufficient fuel.')
  else if(p.carry<r.reserve-EPS)warnings.push('Stint '+(i+1)+': reserve not met.')
  if(i>0&&i<=r.stops&&f.refuel==='Yes'&&p.add<1)warnings.push('Pit stop '+i+': mandatory refuel required.')
  if(f.window==='Yes'&&i<r.stops&&pitStops[i]&&(pitStops[i].arrivalSeconds/60<num(f.open)-EPS||pitStops[i].arrivalSeconds/60>num(f.close)+EPS))warnings.push('Pit stop '+(i+1)+': outside the mandatory pit window.')
 }
 return {...r,n,counts,plan,pitStops,warnings,error:''}
}
export function setIndexed(values,i,value){
 if(!Number.isInteger(i)||i<0||i>=100)return values
 return Array.from({length:Math.max(values.length,i+1)},(_,j)=>j===i?value:values[j]??null)
}
export function snapshotStrategy(mode,f,settings){
 const advanced=mode==='Advanced'?settings:emptyAdvanced()
 return {version:1,mode,race:{...Object.fromEntries(RACE_FIELDS.map(k=>[k,String(f[k]??'')])),...(f.fuelStanding==='Yes'?{fuelStanding:'Yes'}:{})},preset:advanced.preset,fuelMode:advanced.fuelMode,custom:Array.from(advanced.custom,v=>v??null),manual:Array.from(advanced.manual,v=>v??null)}
}
export function snapshotError(config){
 if(!config||config.version!==1||!['Standard','Advanced'].includes(config.mode)||!PRESETS.includes(config.preset)||!['Automatic','Manual'].includes(config.fuelMode))return 'Invalid saved strategy.'
 const r=config.race
 if(!r||RACE_FIELDS.some(k=>typeof r[k]!=='string'||r[k].length>128)||Object.keys(r).some(k=>!RACE_FIELDS.includes(k)&&k!=='fuelStanding')||('fuelStanding' in r&&!['Yes','No'].includes(r.fuelStanding))||Object.keys(config).length!==7)return 'Invalid saved strategy.'
 if(!['Solo Race','Driver Swap Race'].includes(r.category)||!['Short','Full'].includes(r.formation)||!['0','1','2','3'].includes(r.reserve)||!['Yes','No'].includes(r.refuel)||!['Yes','No'].includes(r.tyres)||!['Yes','No'].includes(r.window)||!/^(0|[1-9]|10)$/.test(r.stops)||!/^\d{1,2}:[0-5]\d\.\d{3}$/.test(r.lap))return 'Invalid saved strategy.'
 if(['duration','fuel','tank','open','close','drivers','swaps','max'].some(k=>!/^\d{0,7}(?:\.\d{1,6})?$/.test(r[k])))return 'Invalid saved strategy.'
 for(const values of [config.custom,config.manual])if(!Array.isArray(values)||values.length>100||values.some(v=>v!==null&&(typeof v!=='string'||!/^\d{1,6}$/.test(v))))return 'Invalid saved strategy.'
 if(containsPromotion(config))return PROMOTION_MESSAGE
 return ''
}
export function strategyNameError(name){
 if(typeof name!=='string'||!name.trim()||name.trim().length>80||/[\x00-\x1f\x7f]/.test(name))return 'Enter a strategy name (1–80 characters).'
 return containsPromotion(name)?PROMOTION_MESSAGE:''
}
