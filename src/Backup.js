import {games} from './simData.js'
import {journalError} from './performance.js'
export const backupKeys=['exopitwall-lap-records-v1','exo-journal-v1','exo-hardware-v1']
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)
const str=x=>typeof x==='string'&&x.length<=20000
const required=x=>str(x)&&x.trim().length>0
const num=x=>(typeof x==='number'||typeof x==='string')&&Number.isFinite(Number(x))&&Number(x)>=0
const lapMs=x=>{const m=typeof x==='string'&&/^(\d+):([0-5]\d)\.(\d{3})$/.exec(x);return m?Number(m[1])*60000+Number(m[2])*1000+Number(m[3]):0}
export function validateBackup(raw){
 const data=raw?.format==='ExOPITWALL-backup'&&raw.version===1?raw.records:raw;
 if(!obj(data)||Object.keys(data).length!==3||!backupKeys.every(k=>Array.isArray(data[k])))throw Error('Unsupported backup file.');
 const result={};
 for(const [i,k] of backupKeys.entries()){
 if(data[k].length>20000)throw Error('Too many records in backup.');
 const ids=new Set();result[k]=data[k].map(r=>{
 if(!obj(r)||!required(r.id)||ids.has(r.id)||!required(r.game)||!Object.hasOwn(games,r.game))throw Error('Invalid or duplicate record in backup.');ids.add(r.id);
 if(i===1&&r.kind==='coach_note'){
  if(r.game!=='Assetto Corsa Competizione'||!required(r.question)||!required(r.answer)||r.question.length>500||r.answer.length>2000||!/^\d{4}-\d{2}-\d{2}$/.test(r.date)||!num(r.createdAt))throw Error('Invalid Race Coach journal note.');
  return {id:r.id,kind:'coach_note',game:r.game,question:r.question,answer:r.answer,date:r.date,createdAt:r.createdAt};
 }
 const allowed=i===2?['id','name','type','brand','model','game','platform','pedals','rim','settings','notes','createdAt']:['id','game','carClass','car','track','conditions','session','date','lap','milliseconds','createdAt','setupType','ambient','trackTemp','sector1','sector2','sector3','duration','laps','start','finish','notes','adjustments','improve','rating'];
 const clean={};for(const field of allowed){if(!Object.hasOwn(r,field))continue;const v=r[field];if(field==='settings'){if(!obj(v)||Object.entries(v).some(([a,b])=>!required(a)||!str(b)||['__proto__','constructor','prototype'].includes(a)))throw Error('Invalid hardware settings.');clean[field]={...v};}else{if(!str(v)&&!(typeof v==='number'&&Number.isFinite(v)))throw Error('Invalid record field.');clean[field]=v;}}
 if(i===2){if(!required(r.name)||!required(r.brand)||!obj(r.settings)||!['Wheelbase','Controller'].includes(r.type??'Wheelbase')||(r.type!=='Controller'&&!required(r.model))||(r.type==='Controller'&&r.model!==undefined&&!str(r.model)))throw Error('Invalid hardware profile.');}
 else {
   const untimed = i === 1 && r.lap === '' && r.milliseconds === 0 && !journalError(r)
   if(!['carClass','car','track','session','date'].every(f=>required(r[f]))||!/^\d{4}-\d{2}-\d{2}$/.test(r.date)||!['Dry','Damp','Mixed','Wet'].includes(r.conditions)||(!untimed && !lapMs(r.lap))||lapMs(r.lap)!==r.milliseconds||!num(r.createdAt))throw Error('Invalid lap or session record.')
   if(i===1&&(!num(r.duration)||!num(r.laps)))throw Error('Invalid session duration or lap count.')
 }
 return clean;
 });}
 return result;
}
