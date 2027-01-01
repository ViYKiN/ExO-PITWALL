import {useCloudRecords,useCloud} from './Cloud'
import {useDriverPro,ProTabs,ProGate} from './ProAccess'
import {AdvancedControls,AdvancedResults,useSavedStrategies,StrategySave,SavedStrategies} from './RaceStrategyPro'
import {advancedPlan,emptyAdvanced,snapshotStrategy,snapshotError,raceInputs,pitServiceSchedule,totalStanding,standingLabel} from './raceStrategy.js'
import {notify} from './Notifications'
import {supabase} from './supabase'
import {hasPromotion,containsPromotion,PROMOTION_MESSAGE} from './contentPolicy.js'
import React,{useState,useEffect,useRef} from 'react'
import {games,getCars,getTracks,accTracks} from './simData'
import {simulatorOptions,platformOptions,validSimulatorEdit,validPlatformEdit} from './simulatorAvailability.js'
import {platformChoices,singleRegisteredPlatform,useDriverPlatforms} from './recordPlatform.js'
import {modelChoices,modelSelection,modelPlatforms,catalogueModels,catalogueBrands,controllerChoices,validHardwareModel,hardwareSources} from './hardwareModels.js'
import {wheelChoices,pedalChoices,validAccessories} from './hardwareComponents.js'
import {performanceProAnalysis} from './performancePro.js'
import {openMembership} from './proNavigation.js'
import communityBenchmarks from './communityBenchmarks.json'
import benchmarkCars from './benchmarkCars.json'
const {benchmarks}=communityBenchmarks
import {parseLap,formatLap,personalBestKey,bestRecords,journalError,saveJournalAndPB,overallRating,benchmarkTime,positiveNumber,eligibleForRating,RANKS,RANK_LIMITS,cutoffTime} from './performance.js'
import fuelCapacities from './fuelCapacities.json'
const tankFor=car=>String(fuelCapacities[car]??'')
const ACC='Assetto Corsa Competizione'
export const read=(k,d=[])=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}}
const useLocal=(k,d=[])=>{const [v,s]=useState(()=>read(k,d));const save=n=>{localStorage.setItem(k,JSON.stringify(n));s(n)};return [v,save]}
const uid=()=>crypto.randomUUID()
const fmt=n=>Number.isFinite(n)?`${Math.floor(n/60000)}:${((n%60000)/1000).toFixed(3).padStart(6,'0')}`:'—'
const parse=s=>{const m=/^(\d+):([0-5]\d)\.(\d{3})$/.exec(s);return m?+m[1]*60000+ +m[2]*1000+ +m[3]:0}
const Btn=({children,...p})=><button className="primary-button" type="button" {...p}>{children}</button>
const Field=({label,value,onChange,options,type='text',...p})=><label className="v5-field"><span>{label}</span>{options?<select value={value} onChange={e=>onChange(e.target.value)}>{options.map(x=>typeof x==='string'?<option key={x}>{x}</option>:<option key={x.value} value={x.value} disabled={x.disabled}>{x.label}</option>)}</select>:<input type={type} value={value} onChange={e=>onChange(e.target.value)} {...p}/>}</label>
const Tabs=({items,value,onChange})=><div className="v5-tabs">{items.map(x=><button type="button" key={x} className={x===value?'active':''} onClick={()=>onChange(x)}>{x}</button>)}</div>
function CustomHardwareSetting({name,value,onValue,onRename,onDelete}){
 const [draft,D]=useState(name)
 useEffect(()=>D(name),[name])
 return <div className="hardware-custom-row"><label className="v5-field"><span>Setting name</span><input value={draft} onChange={e=>D(e.target.value)} onBlur={()=>{if(draft.trim()&&draft.trim()!==name)onRename(draft.trim())}}/></label><Field label="Value" value={value} onChange={onValue}/><button type="button" className="secondary-button" onClick={onDelete} aria-label={`Delete ${name}`}>Delete</button></div>
}
const Stats=({items})=><div className="v5-stats">{items.map(([label,value])=><div key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
const Lap=({value,onChange,label='Fastest lap'})=>{
  const refs=useRef([]);
  const latest=useRef(value);
  latest.current=value;
  const parts=value.split(/[:.]/);
  const update=(i,text)=>{
    const a=latest.current.split(/[:.]/);
    a[i]=text;
    const next=`${a[0]||''}:${a[1]||''}.${a[2]||''}`;
    latest.current=next;
    onChange(next);
  };
  return <div className="v5-field"><span>{label}</span><div className="v5-lap">{[0,1,2].map(i=><React.Fragment key={i}>{i>0&&<span>{i===1?':':'.'}</span>}<input ref={el=>refs.current[i]=el} aria-label={['Minutes','Seconds','Milliseconds'][i]} inputMode="numeric" maxLength={i===2?3:2} placeholder={['M','SS','mmm'][i]} value={parts[i]||''} onFocus={e=>e.target.select()} onChange={e=>{const limit=i===2?3:2;const text=e.target.value.replace(/\D/g,'').slice(0,limit);update(i,text);if(i<2&&text.length===limit)refs.current[i+1]?.focus()}} onKeyDown={e=>{if(e.key==='Backspace'&&!e.currentTarget.value&&i>0){e.preventDefault();refs.current[i-1]?.focus()}}} onBlur={()=>{const text=latest.current.split(/[:.]/)[i];if(i>0&&text)update(i,text.padStart(i===2?3:2,'0'))}}/></React.Fragment>)}</div></div>

}
const Panel=({title,children})=><section className="panel v5-panel"><h2>{title}</h2>{children}</section>
const download=(name,data)=>{const u=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
export function PBBackup({records,persist}) {
  const [notice, setNotice] = useState(null)
  const input = useRef(null)
  const latest = useRef(records)
  latest.current = records

  async function upload(event) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    try {
      const data = JSON.parse(await file.text())
      if (!Array.isArray(data) || !data.every(r =>
        ['game','carClass','car','track','conditions','lap'].every(k => typeof r[k] === 'string')
        && parse(r.lap) > 0 && parse(r.lap) === r.milliseconds
      )) throw Error()
      const merged = new Map()
      for (const r of [...latest.current, ...data]) {
        const key = personalBestKey(r)
        if (!merged.has(key) || merged.get(key).milliseconds > r.milliseconds) {
          merged.set(key, {...r, id:r.id || uid()})
        }
      }
      if (!confirm('Merge this backup with your personal bests? Only the fastest lap for each simulator, class, circuit and condition will be kept.')) return
      const ok = persist([...merged.values()])
      setNotice(ok ? {text:'Backup merged. Check sync status for online saves.'} : {error:true,text:'Upload blocked. Check your save status.'})
    } catch {
      setNotice({error:true,text:'Choose a valid personal best JSON backup. Use Backup & Restore in your account for full backups.'})
    }
  }

  return <details className="panel record-backup">
    <summary>Personal Best Backup</summary>
    <div className="backup-options">
      <div>
        <p>Download your personal bests as a JSON file. For journal and hardware records too, use Backup &amp; Restore in your account.</p>
        <Btn onClick={() => {
          download('ExOPITWALL-PBs.json', records)
          setNotice({text:'Backup download started.'})
        }}>Create Backup</Btn>
      </div>
      <div>
        <p>Choose a personal best JSON file to merge with your records. The fastest lap for each simulator, class, circuit and condition wins.</p>
        <button type="button" className="secondary-button" onClick={() => input.current.click()}>Upload Backup</button>
        <input hidden type="file" ref={input} accept=".json" onChange={upload}/>
      </div>
    </div>
    {notice && <p role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
  </details>
}
const initial={game:ACC,carClass:'GT3',car:getCars(ACC,'GT3')[0],track:getTracks(ACC)[0],conditions:'Dry',session:'Practice',date:new Date().toISOString().slice(0,10),duration:'30',laps:'',lap:'',ambient:'',trackTemp:'',start:'',finish:'',notes:'',adjustments:'',improve:''}
const journalInitial=()=>({...initial,duration:'',setupType:'Not recorded',platform:'',date:new Date().toLocaleDateString('en-CA')})
function Selection({f,u,original}){return <div className="v5-grid"><Field label="Simulator" value={f.game} options={simulatorOptions(original?.game,true)} onChange={g=>{if(validSimulatorEdit(g,original?.game))u({game:g,carClass:games[g].classes[0],car:getCars(g,games[g].classes[0])[0]||'',track:getTracks(g)[0]||''})}}/><Field label="Class" value={f.carClass} options={games[f.game].classes} onChange={c=>u({carClass:c,car:getCars(f.game,c)[0]||''})}/><Field label="Car" value={f.car} options={getCars(f.game,f.carClass)} onChange={car=>u({car})}/><Field label="Circuit" value={f.track} options={getTracks(f.game)} onChange={track=>u({track})}/></div>}
function SessionCard({r,edit,remove}) {
  const details = [
    ['Simulator', r.game], ['Car', r.car], ['Class', r.carClass],
    ['Duration', r.duration && r.duration+' min'], ['Laps', r.laps],
    ['Setup type', r.setupType], ['Air temperature', r.ambient && r.ambient+' °C'],
    ['Track temperature', r.trackTemp && r.trackTemp+' °C'],
    ['Session rating', r.rating && r.rating+'/5'],
    ...(r.session==='Race'?[['Starting position',r.start],['Finishing position',r.finish]]:[]),

  ]
  return <details className="journal-card">
    <summary>
      <span><strong>{r.track}</strong><small>{r.date} · {r.session} · {r.conditions}</small></span>
      <strong className="journal-lap">{r.lap || 'Notes'}</strong>
    </summary>
    <div className="journal-meta">
      {details.filter(([,v]) => v).map(([k,v]) => <div key={k}><small>{k}</small><strong>{v}</strong></div>)}
    </div>
    <div className="journal-notes">
      {[['Session notes',r.notes],['Setup adjustments',r.adjustments],['Next steps',r.improve]].map(([k,v]) =>
        v ? <div key={k}><h4>{k}</h4><p>{v}</p></div> : null)}
    </div>
    <div className="journal-actions">
      <button type="button" className="journal-edit" onClick={edit}>Edit</button>
      <button type="button" className="journal-delete" onClick={remove}>Delete</button>
    </div>
  </details>
}
function CircuitSearch({value,onChange}){const [open,O]=useState(false);const ref=useRef(null);useEffect(()=>{const close=e=>{if(!ref.current?.contains(e.target))O(false)};document.addEventListener('pointerdown',close);return()=>document.removeEventListener('pointerdown',close)},[]);return <div className="v5-field" ref={ref}><span>Search circuits</span><div className="benchmark-picker"><input aria-label="Search circuits" value={value} placeholder="All Circuits" onFocus={()=>O(true)} onClick={()=>O(true)} onChange={e=>{onChange(e.target.value);O(true)}} onKeyDown={e=>{if(e.key==='Escape')O(false)}}/><button type="button" className="benchmark-toggle" aria-label="Show all circuits" aria-expanded={open} onClick={()=>O(!open)}>▾</button>{open&&<div className="search-dropdown"><button type="button" onClick={()=>{onChange('');O(false)}}>All Circuits</button>{[...accTracks].sort((a,b)=>a.localeCompare(b)).filter(t=>t.toLowerCase().includes(value.toLowerCase())||accTracks.includes(value)).map(t=><button type="button" key={t} onClick={()=>{onChange(t);O(false)}}>{t}</button>)}</div>}</div></div>}
const drivingTime=rows=>{const n=Math.round(rows.reduce((total,row)=>total+positiveNumber(row.duration),0));return n>=60?`${Math.floor(n/60)}h ${n%60}m`:`${n}m`}
export function Journal({records,persist,userId}){const [rows,save]=useCloudRecords('exo-journal-v1');const [f,S]=useState(journalInitial);const [edit,E]=useState(null);const [notice,N]=useState(null);const registeredPlatforms=useDriverPlatforms(userId);const u=x=>{N(null);S(o=>({...o,...x}))};
  const sessions=rows.filter(row=>row.kind!=='coach_note'),coachNotes=rows.filter(row=>row.kind==='coach_note')
  useEffect(()=>{if(!edit)S(o=>o.platform?o:{...o,platform:singleRegisteredPlatform(o.game,registeredPlatforms)})},[registeredPlatforms,edit])
 useEffect(() => {
   if (!notice || notice.error) return
   const timer = setTimeout(() => N(null), 5000)
   return () => clearTimeout(timer)
 }, [notice])
 const editor = useRef(null)
  const reset = () => { E(null); S({...journalInitial(),platform:singleRegisteredPlatform(ACC,registeredPlatforms)}); editor.current.open = false }
 const remove = id => {
   if (!confirm('Delete session? Saved personal bests are kept.')) return
   if (!save(rows.filter(x=>x.id!==id))) {
     N({error:true,text:'Could not delete session. Check sync status.'})
     return
   }
   if (edit === id) reset()
   N({text:'Session deleted. Personal bests kept.'})
 }
 const saveSession=()=>{
   const entry = f.lap === ':.' ? {...f,lap:''} : f
   const error=journalError(entry);if(error){N({error:true,text:error});return}
   if(containsPromotion(f)){N({error:true,text:PROMOTION_MESSAGE});return}
   const original=rows.find(x=>x.id===edit);
   if(!validSimulatorEdit(f.game,original?.game)){N({error:true,text:'This simulator is coming soon.'});return}
    if(f.platform&&!platformChoices(f.game,f.platform).includes(f.platform)){N({error:true,text:'Select a compatible platform or leave it unrecorded.'});return}
   const r={...entry,id:edit||uid(),milliseconds:parseLap(f.lap),createdAt:original?.createdAt??Date.now()};
   const result=saveJournalAndPB({rows,records,session:r,makeId:uid,save,persist});
   if(result==='invalid'){N({error:true,text:'Invalid journal entry. Check the session details.'});return}
   if(result==='journal-blocked'){N({error:true,text:'Journal save blocked. Check your account sync status and retry.'});return}
   if(result==='pb-blocked'){
     E(r.id);S(r);N({error:true,text:'Journal entry saved, but the personal best could not be saved. Check sync status, then save changes to retry.'});return
   }
   N({error:false,text:result==='new'?'Journal entry saved · New personal best: '+r.lap:result==='mixed'?'Journal entry saved · Mixed conditions are not eligible for automatic personal bests.':result==='untimed'?'Journal notes saved.':'Journal entry saved. Personal best unchanged.'});
   reset();
   editor.current.scrollIntoView({block:"start"})
 };
 return <>
  <Stats items={[["Total sessions",sessions.length],["Laps completed",sessions.reduce((a,r)=>a+positiveNumber(r.laps),0)],["Total Driving Time",drivingTime(sessions)]]}/>
 <p>Use the journal when you want to review a session. You can save notes without a lap time, or record a lap without writing notes.</p>
 <details className="panel v5-panel journal-editor" ref={editor}>
   <summary>{edit ? 'Edit journal entry' : '+ Add journal entry'}</summary>
   <Tabs items={["Practice","Qualifying","Race"]} value={f.session} onChange={session=>u({session})}/><h3>Session Information</h3><Selection f={f} u={u} original={rows.find(x=>x.id===edit)}/><Field label="Platform (self-reported)" value={f.platform||''} options={[{value:'',label:'Not recorded'},...platformChoices(f.game,f.platform).map(value=>({value,label:value}))]} onChange={platform=>u({platform})}/><h3>Track Conditions</h3><Tabs items={["Dry","Damp","Mixed","Wet"]} value={f.conditions} onChange={conditions=>u({conditions})}/><div className="v5-grid">{[['date','Date',null,'date'],['duration','Duration in minutes (optional)',null,'number'],['laps','Laps completed (optional)',null,'number'],['ambient','Air temperature'],['trackTemp','Track temperature']].map(([k,l,o,t])=><Field key={k} label={l} value={f[k]} options={o} type={t} onChange={v=>u({[k]:v})}/>)}</div><h3>Session Performance</h3><Lap label="Fastest lap (optional)" value={f.lap} onChange={lap=>u({lap})}/><Field label="Setup type" value={f.setupType||"Not recorded"} options={["Not recorded","Race","Qualifying","Default","Custom"]} onChange={setupType=>u({setupType})}/><p className="benchmark-note">A faster eligible lap updates your personal best for this simulator, class, circuit and conditions. Session notes are copied to that lap record. Mixed sessions remain journal-only. Saved personal bests are independent records; edit or delete them from Personal Bests if a journal correction is needed.</p><h3>Driver Notes</h3>{[['adjustments','Setup adjustments'],['notes','What went well or proved difficult?'],['improve','What will you practise next?']].map(([k,l])=><label className="v5-field" key={k}>{l}<textarea value={f[k] ?? ''} onChange={e=>u({[k]:e.target.value})}/></label>)}<p>Session rating (optional)</p><div className="v5-tabs">{[1,2,3,4,5].map(n=><button key={n} type="button" className={n<=(f.rating||0)?"active":""} onClick={()=>u({rating:n===f.rating?0:n})}>★</button>)}</div>
   {f.session==='Race'&&<details className="hardware-settings"><summary>Race positions (optional)</summary><div className="v5-grid"><Field label="Starting position" value={f.start||''} type="number" min="1" onChange={start=>u({start})}/><Field label="Finishing position" value={f.finish||''} type="number" min="1" onChange={finish=>u({finish})}/></div></details>}
   <div className="journal-actions">
     <Btn onClick={saveSession}>{edit ? 'Save changes' : 'Save journal entry'}</Btn>
     <button type="button" className="secondary-button" onClick={() => {reset();N(null)}}>Cancel</button>
   </div>
 </details>
 {notice && <div className={'toast-notification '+(notice.error?'toast-error':'toast-success')} role={notice.error?'alert':'status'}>
   <p>{notice.text}</p><button type="button" aria-label="Dismiss" onClick={()=>N(null)}>×</button>
 </div>}
 <Panel title="Session History">
    {!sessions.length && <p>No sessions recorded yet.</p>}
    {[...sessions].sort((a,b)=>String(b.date).localeCompare(String(a.date))||b.createdAt-a.createdAt).map(r =>
     <SessionCard key={r.id} r={r} remove={()=>remove(r.id)} edit={()=>{
       S({...journalInitial(),...r})
       E(r.id)
       N(null)
       editor.current.open = true
       editor.current.scrollIntoView({block:'start'})
     }}/>
   )}
 </Panel>
  {coachNotes.length>0&&<Panel title="Saved Race Coach Answers">{[...coachNotes].sort((a,b)=>b.createdAt-a.createdAt).map(note=><article className="v5-item" key={note.id}><strong>{note.question}</strong><p>{note.answer}</p><button type="button" className="secondary-button" onClick={()=>{if(confirm('Delete saved answer?'))save(rows.filter(row=>row.id!==note.id))}}>Delete</button></article>)}</Panel>}
 </>
}
const strategyInitial=()=>({...initial,duration:'80',lap:'1:23.500',fuel:'',tank:tankFor(initial.car),reserve:'1',formation:'Short',stops:'2',refuel:'Yes',fuelStanding:'No',tyres:'Yes',window:'No',open:'10',close:'70',category:'Solo Race',drivers:'2',swaps:'1',max:'0'})
export function Strategy(){
 const [saved,S]=useLocal('exo-strategy-v1',strategyInitial())
 const [mode,M]=useState('Standard'),[settings,AS]=useState(emptyAdvanced),[loaded,L]=useState(null),[loadedRace,LR]=useState(null),[raceSettingsOpen,RSO]=useState(false)
 const {id}=useCloud(),pro=useDriverPro(id),store=useSavedStrategies(pro.allowed,pro.refresh)
 useEffect(()=>{if(!pro.allowed){L(null);LR(null);AS(emptyAdvanced())}},[pro.allowed])
 const source=pro.allowed&&loadedRace?loadedRace:saved
 const f={...source,fuelStanding:source.fuelStanding==='Yes'?'Yes':'No',tank:source.tankCar===source.car?source.tank:tankFor(source.car)}
 const u=x=>{const next={...f,...x};if(next.car!==f.car)next.tank=tankFor(next.car);next.tankCar=next.car;if(pro.allowed&&loadedRace)LR(next);else S(next)}
 const reset=()=>{if(loadedRace){LR({...strategyInitial(),tankCar:initial.car});L(null)}else S(strategyInitial());AS(emptyAdvanced())}
 const load=row=>{
  if(!pro.allowed||snapshotError(row.config))return
  const {race,mode,preset,fuelMode,custom,manual}=row.config
  if(!games[ACC].classes.includes(race.carClass)||!getCars(ACC,race.carClass).includes(race.car)||!getTracks(ACC).includes(race.track)){notify('The car or circuit in this saved strategy is no longer available.','error');return}
  LR({...initial,...race,tankCar:race.car});AS({preset,fuelMode,custom,manual});L(row);M(mode)
 }
const lap=parse(f.lap),fuel=+f.fuel,tank=+f.tank,d=+f.duration,formation=f.formation==='Full'?fuel:0.5,res=+f.reserve*fuel,laps=lap?Math.floor(d*60000/lap)+1:0;const valid=lap>0&&fuel>0&&tank>0&&d>0&&laps<10000&&Number.isInteger(+f.stops)&&+f.stops>=0&&+f.stops<=10;let n=valid?Math.max(+f.stops+1,f.tyres==='Yes'?2:1,f.category==='Driver Swap Race'?+f.swaps+1:1):0;let plan=[],pitStops=[],error='';if(valid){for(;n<=Math.min(laps,100);n++){let carry=0,done=0;plan=[];for(let i=0;i<n;i++){const count=Math.floor(laps/n)+(i<laps%n?1:0),need=Math.ceil(count*fuel+(i===0?formation:0)+res),add=Math.max(i&&f.refuel==='Yes'&&i<=+f.stops?1:0,Math.ceil(need-carry)),start=carry+add;done+=count;carry=start-count*fuel-(i===0?formation:0);plan.push({count,add,start,carry,done})}if(plan.every(p=>p.start<=tank))break}if(n>Math.min(laps,100))error='No feasible tank allocation';pitStops=pitServiceSchedule(f,plan,lap/1000);if(f.window==='Yes'&&(!(+f.open>=0&&+f.close>+f.open&&+f.close<=d)||pitStops.slice(0,+f.stops).some(p=>p.arrivalSeconds/60<+f.open-1e-8||p.arrivalSeconds/60>+f.close+1e-8)))error='Equal-stint plan does not satisfy pit window. Adjust inputs.';if(f.category==='Driver Swap Race')error='Driver swap and maximum stint scheduling not validated yet.'}
 const advanced=mode==='Advanced'&&pro.allowed?advancedPlan(f,settings):null
 const snapshot=snapshotStrategy(mode,f,advanced?{...settings,custom:settings.custom.slice(0,Math.max(0,advanced.n-1)),manual:settings.manual.slice(0,advanced.n)}:settings)
 const saveValid=mode==='Standard'?valid&&!error&&!raceInputs(f).error&&plan.length>0&&!snapshotError(snapshot):!!advanced&&!advanced.error&&!advanced.warnings.length&&advanced.plan.length>0&&!snapshotError(snapshot)
 const tabs=<ProTabs items={[{name:'Standard'},{name:'Advanced',pro:true},{name:'Saved',pro:true}]} active={mode} onChange={M} access={pro}/>
 if(mode!=='Standard'&&!pro.allowed)return <>{tabs}<ProGate feature={mode==='Advanced'?'Advanced Race Strategy':'Saved Race Strategies'} access={pro} onBack={()=>M('Standard')}/></>
 if(mode==='Saved')return <>{tabs}<SavedStrategies store={store} onLoad={load} onDelete={row=>{if(loaded?.id===row.id)L(null)}} onRename={row=>{if(loaded?.id===row.id)L(row)}}/></>
 const raceSettings=<><div className="pro-race-information-column"><Panel title="Race Information"><div className="v5-field pro-race-category"><span>Race category</span><Tabs items={['Solo Race','Driver Swap Race']} value={f.category} onChange={category=>u({category})}/></div><div className="v5-grid"><Field label="Car class" value={f.carClass} options={games[ACC].classes} onChange={carClass=>u({carClass,car:getCars(ACC,carClass)[0]})}/><Field label="Car" value={f.car} options={getCars(ACC,f.carClass)} onChange={car=>u({car})}/><Field label="Circuit" value={f.track} options={getTracks(ACC)} onChange={track=>u({track})}/><Field label="Race duration (min)" value={f.duration} onChange={duration=>u({duration})}/><div className="v5-field" style={{gridColumn:'1 / -1'}}><Lap value={f.lap} onChange={lap=>u({lap})} label="Fastest qualifying lap"/><small style={{color:'#a4afbd',lineHeight:1.5,fontSize:'0.8rem'}}>Use the fastest driver's qualifying lap rather than your own average race pace. This helps avoid underestimating the race distance and running short of fuel.</small></div></div><div className="v5-field" style={{gap:0}}><span>Formation lap</span><Tabs items={['Short','Full']} value={f.formation} onChange={formation=>u({formation})}/></div></Panel></div><div className="pro-race-requirements-column"><Panel title="Fuel Information"><div className="v5-grid">{[['fuel','Fuel per lap (L)'],['tank','Fuel tank capacity (L)'],['reserve','Reserve laps',['0','1','2','3']]].map(([k,l,o])=><Field key={k} label={l} value={f[k]} options={o} onChange={v=>u({[k]:v})}/>)}</div><small>Tank capacity is filled automatically for the selected car and can be overridden. Enter measured fuel consumption. Formation fuel is estimated.</small></Panel><Panel title="Pit Stop Requirements"><Field label="Mandatory pit stops" value={f.stops} type="number" min={0} max={10} step={1} onChange={stops=>{if(stops===""||/^(?:[0-9]|10)$/.test(stops))u({stops})}}/>{[['refuel','Does your race require fuel to be added during mandatory pit stops?'],['fuelStanding','25-second fixed refuelling time?'],['tyres','Would you like to change tyres during the race?'],['window','Does your race have a set time period for mandatory pit stops?']].map(([k,l])=><div key={k}><p>{l}</p><Tabs items={['Yes','No']} value={f[k]} onChange={v=>u({[k]:v})}/></div>)}<p className="account-note">{f.fuelStanding==='Yes'?'Fixed fuel service: 25 seconds.':'Variable fuel service: 3 seconds + 0.2 seconds per litre added.'}</p>{f.tyres==='Yes'&&<p>Tyre change time: 25 seconds</p>}{f.window==='Yes'&&<div className="v5-grid"><Field label="Pit window opens (min)" value={f.open} onChange={open=>u({open})}/><Field label="Pit window closes (min)" value={f.close} onChange={close=>u({close})}/></div>}</Panel>{f.category==='Driver Swap Race'&&<Panel title="Driver Swap Requirements">{[['drivers','Number of drivers'],['swaps','Mandatory swaps'],['max','Maximum driver stint (min, 0 unlimited)']].map(([k,l])=><Field key={k} label={l} value={f[k]} onChange={v=>u({[k]:v})}/>)}</Panel>}</div></>
 const savePanel=pro.allowed?<StrategySave snapshot={snapshot} valid={saveValid} store={store} loaded={loaded} onSaved={L}/>:null
 if(advanced)return <>{tabs}
  <section className="panel pro-race-summary">
   <div className="pro-race-summary-row"><div><h2>{f.track} · {f.carClass}</h2><p>{f.car} · {f.duration||'—'} min · {f.stops||'0'} mandatory stops</p><small>{f.fuel||'—'} L/lap · {f.tank||'—'} L tank · {f.formation} formation lap · {f.reserve} reserve laps · {f.fuelStanding==='Yes'?'25-second fuel standing time':'Variable refuelling'}</small></div><button type="button" className="secondary-button" aria-expanded={raceSettingsOpen} aria-controls="pro-race-settings" onClick={()=>RSO(v=>!v)}>{raceSettingsOpen?'Hide race settings':'Edit race settings'} {raceSettingsOpen?'▲':'▼'}</button></div>
   {raceSettingsOpen&&<div id="pro-race-settings" className="pro-race-settings">{raceSettings}</div>}
  </section>
  <div className="pro-mobile-jump"><button type="button" className="secondary-button" onClick={()=>document.getElementById('pro-strategy-controls')?.scrollIntoView({block:'start'})}>Strategy controls</button><button type="button" className="secondary-button" onClick={()=>document.getElementById('pro-strategy-results')?.scrollIntoView({block:'start'})}>Live results</button></div>
  <div className="pro-strategy-workspace"><div id="pro-strategy-controls" className="pro-strategy-left"><AdvancedControls race={f} settings={settings} onChange={AS} result={advanced}/>{savePanel}<Btn onClick={reset}>Reset Calculator</Btn></div><div id="pro-strategy-results" className="pro-strategy-right"><AdvancedResults race={f} settings={settings} onChange={AS} result={advanced}/></div></div>
 </>
 return <>{tabs}<div className="v5-workspace"><div>{raceSettings}</div><div><Panel title="Strategy Results">{!valid?'Enter valid race and fuel information.':error||<><Stats items={[["Estimated race laps",laps],["Starting fuel",plan[0]?.start+' L'],["Total planned fuel",plan.reduce((a,p)=>a+p.add,0)+' L'],["Planned pit stops",plan.length-1]]}/><p>Formation allowance: {formation.toFixed(1)} L · Reserve: {f.reserve} laps</p><p>Planned standing time: {standingLabel(totalStanding(pitStops))}</p><p className="account-note">Conservative race laps use qualifying pace. Pit estimates include fuel and tyre service. Repairs and pit-lane transit are excluded. Variable fuel plus tyres uses an estimated combined time; not yet verified.</p><div className="v5-timeline">{plan.map((p,i)=><button key={i} style={{flex:p.count}} onClick={()=>document.getElementById('stint-'+i)?.scrollIntoView({behavior:'smooth'})}>Stint {i+1}</button>)}</div><div className="v5-line"><small>Race start</small><small>Race finish</small></div>{plan.map((p,i)=><article className="v5-item" id={'stint-'+i} key={i}><div className="v5-line"><h3>STINT {i+1}</h3><strong>{p.count} laps</strong></div>{[[i?'Fuel added at pit stop':'Starting fuel',p.add+' L'],['Estimated driving time',fmt(p.count*lap)],['Lap range',`${p.done-p.count+1}–${p.done}`]].map(([k,v])=><div className="v5-line" key={k}><span>{k}</span><strong>{v}</strong></div>)}<div className="v5-inset"><h4>{i===plan.length-1?'FINISH RACE':'PIT STOP '+(i+1)}</h4>{i<plan.length-1&&<div className="v5-line"><span>Pit at end of lap</span><strong>{p.done}</strong></div>}{i<plan.length-1&&<div className="v5-line"><span>Estimated race time</span><strong>{fmt(pitStops[i].arrivalSeconds*1000)}</strong></div>}<div className="v5-line"><span>Estimated fuel remaining</span><strong>{Math.floor(p.carry)} L</strong></div>{i<plan.length-1&&<><div className="v5-line"><span>Fuel to add</span><strong>{plan[i+1].add} L</strong></div><div className="v5-line"><span>Change tyres</span><strong>{pitStops[i].tyreSeconds?'Yes — 25 sec':'No'}</strong></div><div className="v5-line"><span>Fuel standing time</span><strong>{plan[i+1].add===0?'No refuel':standingLabel(pitStops[i].fuelSeconds)}</strong></div><div className="v5-line"><span>Total standing time</span><strong>{standingLabel(pitStops[i].standingSeconds)}</strong></div></>}</div></article>)}</>}</Panel>{savePanel}<Btn onClick={reset}>Reset Calculator</Btn></div></div></>}

function PaceRating({records}) {
 const eligible=bestRecords(records).filter(eligibleForRating)
 const {label,count}=overallRating(eligible,benchmarks)
 return <section className="v5-inset performance-block">
   <h3>Pace Rating</h3>
   <div className="pace-summary">
     <span aria-hidden="true" className={'pace-shield rank-'+label.toLowerCase()}>{count ? label[0] : '—'}</span>
     <div>
       <strong className={'pace-title rank-'+label.toLowerCase()}>{label.toUpperCase()}</strong>
       <p>{count} of {eligible.length} eligible personal bests rated</p>
       {!eligible.length ? <small>Save an ACC personal best in Driver Records to get started.</small>
         : count < eligible.length && <small>Waiting for approved benchmarks for {eligible.length-count} personal {eligible.length-count===1?'best':'bests'}.</small>}
     </div>
   </div>
   <details className="pace-method">
     <summary>How is my rating calculated?</summary>
     <p>We use the fastest valid ACC personal best for each class, circuit and condition. Practice, qualifying, race and hotlap sessions can all count. Journal-only laps are excluded.</p>
     <p>Each lap time is divided by the approved ExOPITWALL benchmark for its simulator, class, circuit and condition. The average of those ratios determines your rating. Each rated personal best counts equally.</p>
     <p>ALIEN is up to 0.75% slower than the benchmark. PLATINUM is over 0.75% to 1.50%, GOLD over 1.50% to 3.00%, SILVER over 3.00% to 5.00%, and BRONZE over 5.00% slower.</p>
     <p>PRO members can open the full Benchmarks directory for reference times and the cars that set them. These historical console times are provisional dry references. Pending entries carry no weight. Leaderboard positions and verification limits do not affect your rating.</p>
   </details>
 </section>
}
function BenchmarkDirectory(){
 const [directoryClass,DC]=useState('GT3'),[query,Q]=useState(''),[classification,CL]=useState('All classifications'),[sort,SO]=useState('Circuit name');
 const time=t=>benchmarkTime(benchmarks,directoryClass,t);
 const cars=t=>benchmarkCars[directoryClass]?.[t]?.cars;
 const columns=RANKS.map((r,i)=>[r,RANK_LIMITS[i]]).filter(([r])=>classification==='All classifications'||classification===r);
 const tracks=[...accTracks].filter(t=>(accTracks.includes(query)?t===query:t.toLowerCase().includes(query.toLowerCase()))).sort((a,b)=>sort==='Fastest time'?((time(a)||Infinity)-(time(b)||Infinity)||a.localeCompare(b)):a.localeCompare(b));
 return <Panel title="Benchmark Directory"><p>Assetto Corsa Competizione · Provisional dry reference · ExOPITWALL Community Benchmarks</p><Tabs items={Object.keys(benchmarks)} value={directoryClass} onChange={DC}/><div className="v5-grid"><CircuitSearch value={query} onChange={Q}/><Field label="Classification" value={classification} options={['All classifications',...RANKS]} onChange={CL}/><Field label="Sort by" value={sort} options={['Circuit name','Fastest time']} onChange={SO}/></div><div className="benchmark-scroll"><table className="benchmark-table"><thead><tr><th>Circuit / car</th><th>Benchmark</th>{columns.map(([r])=><th key={r} className={'rank-'+r.toLowerCase()}>{r}</th>)}</tr></thead><tbody>{tracks.map(t=><tr key={t}><th scope="row">{t}{cars(t)?.length>0&&<small className="benchmark-source">{cars(t).join(", ")}</small>}</th><td data-label="Benchmark">{time(t)?formatLap(time(t)):'Pending'}</td>{columns.map(([r,m])=><td data-label={r} key={r} className={time(t)?'rank-'+r.toLowerCase():'benchmark-pending'}>{time(t)?r==='BRONZE'?'> '+formatLap(cutoffTime(time(t),RANK_LIMITS[3])):formatLap(cutoffTime(time(t),m)):'Pending'}</td>)}</tr>)}</tbody></table>{!tracks.length&&<p>No matching circuits.</p>}</div><p className="benchmark-note">ExOPITWALL classifications use approved class and circuit times. Pending means no corresponding community benchmark is available. </p></Panel>
}
function BasicPerformance({records,pro,onAnalysis}){
 const valid=bestRecords(records)
 const eligible=valid.filter(eligibleForRating)
 return <Panel title="Overview"><Stats items={[["Personal Bests",valid.length],["Eligible Personal Bests",eligible.length]]}/>
  <PaceRating records={valid}/>
  <div className="v5-inset performance-block"><h3>Circuit analysis · PRO</h3><p>Individual ratings, exact targets, benchmark times and circuit strengths use eligible Personal Bests and require an individual PRO membership.</p><button type="button" className="secondary-button" onClick={pro?onAnalysis:openMembership}>{pro?"Open circuit analysis":"View membership"}</button></div>
 </Panel>
}
function CircuitAnalysis({records,onCoach}){
 const analysis=performanceProAnalysis(records,benchmarks)
 const coach=track=>onCoach(`How do I improve consistency at ${track}?`)
 return <Panel title="PRO Circuit Analysis"><p>Rated personal bests use the existing benchmark and rating cutoffs. Pending and ineligible laps are listed separately.</p>
  <div className="v5-inset performance-block"><h3>Rating distribution</h3><div className="v5-stats">{RANKS.map(r=><div key={r}><small>{r}</small><strong className={'rank-'+r.toLowerCase()}>{analysis.distribution[r]}</strong></div>)}</div></div>
  <div className="v5-inset performance-block"><h3>Circuit strengths</h3>{analysis.strongest?<><p><strong>Strongest:</strong> {analysis.strongest.track} · <strong>Weakest:</strong> {analysis.weakest.track}</p><small>Based on the average lap-to-benchmark ratio for rated personal bests at each circuit. Lower is stronger.</small><div className="race-coach-actions"><button type="button" className="secondary-button" onClick={()=>coach(analysis.weakest.track)}>Ask Race Coach about {analysis.weakest.track}</button></div></>:<p>No rated circuits yet.</p>}</div>
  <div className="v5-inset performance-block"><h3>Rated circuits ({analysis.rated.length})</h3>{!analysis.rated.length&&<p>No personal bests have a matching benchmark yet.</p>}<div className="pro-circuit-list">{analysis.rated.map(({record,reference,rating,target})=><article className="v5-item" key={record.id}><div><strong>{record.track}</strong><small>{record.carClass} · {record.conditions} · {record.car}</small></div><strong className={'rank-'+rating.toLowerCase()}>{rating}</strong><div className="pro-circuit-meta"><span>Best {formatLap(record.milliseconds)}</span><span>Benchmark {formatLap(reference)}</span>{target?<span>Next: {target.rating} at {formatLap(target.cutoff)} · improve {formatLap(target.improvement)}</span>:<span>Top rating reached</span>}</div><button type="button" className="secondary-button" onClick={()=>coach(record.track)}>Ask Race Coach</button></article>)}</div></div>
  <div className="v5-inset performance-block"><h3>Pending benchmarks ({analysis.pending.length})</h3>{analysis.pending.length?<p>{analysis.pending.map(r=>`${r.track} (${r.carClass}, ${r.conditions})`).join(' · ')}</p>:<p>None.</p>}</div>
  <div className="v5-inset performance-block"><h3>Other unrated personal bests ({analysis.unrated.length})</h3>{analysis.unrated.length?<p>{analysis.unrated.map(r=>`${r.track} (${r.game})`).join(' · ')}</p>:<p>None.</p>}</div>
 </Panel>
}
export function Performance({records,onCoach}){
 const [tab,T]=useState('Overview');
 const {id}=useCloud(),access=useDriverPro(id)
 const proTab=tab==='Circuit Analysis'||tab==='Benchmarks'
 return <><div style={{maxWidth:1100}}><ProTabs items={[{name:'Overview'},{name:'Circuit Analysis',pro:true},{name:'Benchmarks',pro:true}]} active={tab} onChange={T} access={access} label="Performance views"/></div>
 {proTab&&!access.allowed?<ProGate feature={tab} access={access} onBack={()=>T('Overview')}/>:tab==='Overview'?<BasicPerformance records={records} pro={access.allowed} onAnalysis={()=>T('Circuit Analysis')}/>:tab==='Circuit Analysis'?<CircuitAnalysis records={records} onCoach={onCoach}/>:<BenchmarkDirectory/>}
 </>
}

const brands=['Fanatec','MOZA Racing','Simagic','Simucube','Logitech','Thrustmaster','Asetek SimSports','VRS','Cube Controls','Cammus','PXN','Conspit','Leo Bodnar','AccuForce','Other'];
const controllerSettings=['Vibration Intensity','Deadzone','Speed Sensitivity','Speed Filter','Steer Speed','Steer Gamma','Steer Assist','Control Bindings'];
const clubSportDdPlusSettings=['SEN','FF','FUL','NDP','NFR','NIN','INT','FEI','FOR','SPR','DPR'];
const legacyFanatecSettings=['SEN','FF','FFS','NDP','NFR','NIN','INT','FEI','FOR','SPR','DPR'];
const fanatecAccessories=['BLI','SHO','MPS','AP','BRF'];
export function Hardware(){
 const [rows,save]=useCloudRecords('exo-hardware-v1');
 const formRef=useRef(null),[hardwareNotice,HN]=useState(''),[editingHardware,EH]=useState(false)
 const [f,S]=useState({name:'',type:'Wheelbase',brand:'Fanatec',model:'ClubSport DD+',game:ACC,platform:'PS5',pedals:'',rim:'',settings:{},notes:''});
 const [extra,X]=useState('');
 const [customModel,CUSTOM]=useState(false);
 const [customController,CONTROLLER_CUSTOM]=useState(false);
 const [customRim,CR]=useState(false),[customPedals,CP]=useState(false)
 const [catalogueFilter,FILTER]=useState('PS5');
 const u=x=>S(current=>({...current,...x}));
 const original=rows.find(r=>r.id===f.id);
 const type=f.type||'Wheelbase';
 const supportedPlatforms=type==='Wheelbase'?modelPlatforms(f.brand,f.model):null;
 const settings=f.settings||{};
 const controller=type==='Controller'&&f.game===ACC?controllerSettings:[];
 const wheelbase=type==='Wheelbase'&&f.brand==='Fanatec'?['ClubSport DD+','ClubSport DD'].includes(f.model)?clubSportDdPlusSettings:['Gran Turismo DD Pro','CSL DD'].includes(f.model)?legacyFanatecSettings:[]:[];
 const accessories=wheelbase.length?fanatecAccessories:[];
 const inGame=type==='Wheelbase'&&f.game===ACC?['Gain','Minimum Force','Damper','Dynamic Damping','Road Effects','Steer Lock','Steer Linearity','Brake Gamma']:[];
 const viewSettings=f.game===ACC?['FOV','Camera height','Camera distance','Camera pitch','Camera lateral position']:[]
 const custom=Object.keys(settings).filter(k=>![...controller,...wheelbase,...accessories,...inGame,...viewSettings,...(inGame.includes('Gain')?['In-game FFB']:[])].includes(k));
 const setting=k=><Field key={k} label={k==='FF'?'FFB Strength (FF)':k} value={settings[k]??(k==='Gain'?settings['In-game FFB']:undefined)??''} onChange={v=>{const next={...settings,[k]:v};if(k==='Gain')delete next['In-game FFB'];u({settings:next})}}/>;
 return <><section ref={formRef}><Panel title={editingHardware?'Edit hardware profile':'Hardware Garage'}>
  {editingHardware&&<p role="status" className="account-note">Editing {f.name}. Changes are saved when you select Save profile.</p>}
  <div className="v5-grid">
   <Field label="Profile name" value={f.name} onChange={v=>u({name:v})}/>
   <Field label="Hardware type" value={type} options={['Wheelbase','Controller']} onChange={v=>{CUSTOM(false);CONTROLLER_CUSTOM(false);u({type:v,brand:v==='Controller'?'Controller':f.brand==='Controller'?'Fanatec':f.brand,model:''})}}/>
   <Field label="Platform" value={f.platform} options={platformOptions(original?.platform)} onChange={platform=>{const compatible=type==='Controller'?controllerChoices(platform).includes(f.model):!modelPlatforms(f.brand,f.model)||modelPlatforms(f.brand,f.model).includes(platform);CUSTOM(false);CONTROLLER_CUSTOM(false);CR(false);CP(false);u({platform,model:compatible?f.model:'',rim:wheelChoices(f.brand,platform,compatible?f.model:'').includes(f.rim)?f.rim:'',pedals:pedalChoices(f.brand,platform,f.model).includes(f.pedals)?f.pedals:''})}}/>
   <Field label="Catalogue filter" value={catalogueFilter} options={['PS5','Xbox','All Platforms']} onChange={filter=>{FILTER(filter);const compatible=filter==='All Platforms'||(type==='Controller'?controllerChoices(filter).includes(f.model):catalogueModels(f.brand,filter).includes(f.model));if(!compatible){CUSTOM(false);CONTROLLER_CUSTOM(false);u({model:'',brand:type==='Controller'?'Controller':catalogueBrands(filter).includes(f.brand)?f.brand:'Other'})}}}/>
   {type==='Wheelbase'&&<><Field label="Manufacturer" value={f.brand} options={[...new Set([...catalogueBrands(catalogueFilter),'Other',...(original?.brand==f.brand?[f.brand]:[])])]} onChange={brand=>{CUSTOM(false);CR(false);CP(false);u({brand,model:'',rim:'',pedals:''})}}/><Field label="Wheelbase model" value={customModel||modelSelection(f.brand,f.model)==='custom'?'custom':f.model} options={[{value:'',label:'Select a model'},...[...new Set([...catalogueModels(f.brand,catalogueFilter),...(original?.model===f.model?[f.model]:[])])].map(value=>({value,label:value,disabled:!!modelPlatforms(f.brand,value)&&!modelPlatforms(f.brand,value).includes(f.platform)&&original?.model!==value})),{value:'custom',label:'Other / Custom'}]} onChange={model=>{CUSTOM(model==='custom');CR(false);u({model:model==='custom'?'':model,rim:''})}}/>{customModel||modelSelection(f.brand,f.model)==='custom'?<Field label="Custom wheelbase model" value={f.model} onChange={model=>u({model})}/>:null}</>}
   {type==='Controller'&&<><Field label="Controller model" value={customController||f.model&&!controllerChoices(catalogueFilter).includes(f.model)?'custom':f.model} options={[{value:'',label:'Select a controller'},...[...new Set([...controllerChoices(catalogueFilter),...(original?.model===f.model?[f.model]:[])])].map(value=>({value,label:value,disabled:!controllerChoices(f.platform).includes(value)&&original?.model!==value})),{value:'custom',label:'Other / Custom'}]} onChange={model=>{CONTROLLER_CUSTOM(model==='custom');u({model:model==='custom'?'':model})}}/>{customController||f.model&&!controllerChoices(catalogueFilter).includes(f.model)?<Field label="Custom controller model" value={f.model} onChange={model=>u({model})}/>:null}</>}
   <Field label="Simulator" value={f.game} options={simulatorOptions(original?.game,true)} onChange={v=>u({game:v})}/>
   {type==='Wheelbase'&&<><Field label="Steering wheel" value={customRim||f.rim&&!wheelChoices(f.brand,f.platform,f.model).includes(f.rim)?'custom':f.rim||''} options={[{value:'',label:'Not recorded'},...wheelChoices(f.brand,f.platform,f.model).map(value=>({value,label:value})),{value:'custom',label:'Other / Custom'}]} onChange={rim=>{CR(rim==='custom');u({rim:rim==='custom'?'':rim})}}/>{customRim||f.rim&&!wheelChoices(f.brand,f.platform,f.model).includes(f.rim)?<Field label="Custom steering wheel" value={f.rim||''} onChange={rim=>u({rim})}/>:null}<Field label="Pedals" value={customPedals||f.pedals&&!pedalChoices(f.brand,f.platform,f.model).includes(f.pedals)?'custom':f.pedals||''} options={[{value:'',label:'Not recorded'},...pedalChoices(f.brand,f.platform,f.model).map(value=>({value,label:value})),{value:'custom',label:'Other / Custom'}]} onChange={pedals=>{CP(pedals==='custom');u({pedals:pedals==='custom'?'':pedals})}}/>{customPedals||f.pedals&&!pedalChoices(f.brand,f.platform,f.model).includes(f.pedals)?<Field label="Custom pedals" value={f.pedals||''} onChange={pedals=>u({pedals})}/>:null}</>}
  </div>
  {type==='Wheelbase'&&hardwareSources[f.brand]&&<p className="benchmark-note">Listed model compatibility follows the manufacturer guide. Xbox support may require a licensed steering wheel; verify your complete setup. <a href={hardwareSources[f.brand]} target="_blank" rel="noopener noreferrer">View manufacturer guidance</a></p>}
  {catalogueFilter==='All Platforms'&&<p className="benchmark-note">All Platforms includes PC hardware for reference. PC-only models cannot be saved as PS5 or Xbox hardware. Platform support can also depend on a licensed wheel rim, firmware and the full hardware connection.</p>}
  {controller.length>0&&<details className="hardware-settings"><summary>ACC controller settings</summary><div className="v5-grid">{controller.map(setting)}</div><p>Record the values shown in ACC on your selected console. No values are prefilled.</p></details>}
  {wheelbase.length>0&&<details className="hardware-settings"><summary>Fanatec tuning menu</summary><div className="v5-grid">{wheelbase.map(setting)}</div><p>Record only parameters shown by your selected model and firmware.{f.platform==='Xbox'&&' Xbox use also requires a compatible Fanatec steering wheel.'}</p></details>}
  {accessories.length>0&&<details className="hardware-settings"><summary>Fanatec wheel and pedal options (if equipped)</summary><div className="v5-grid">{accessories.map(setting)}</div><p>These controls depend on the connected wheel or pedals. Leave unavailable options blank.</p></details>}
  {inGame.length>0&&<details className="hardware-settings"><summary>ACC in-game controls</summary><div className="v5-grid">{inGame.map(setting)}</div><p className="benchmark-note">Record values as shown by ACC on your console. Availability and units vary by control and game version; unsupported controls may be left blank.</p></details>}
  {viewSettings.length>0&&<details className="hardware-settings"><summary>ACC View Settings</summary><div className="v5-grid">{viewSettings.map(setting)}</div><p className="benchmark-note">Camera adjustments can depend on the selected view and car. Record only options available in your console version.</p></details>}
  <details className="hardware-settings"><summary>Custom and saved settings{custom.length?' ('+custom.length+')':''}</summary><div className="hardware-custom-list">{custom.map(k=><CustomHardwareSetting key={k} name={k} value={settings[k]??''} onValue={v=>u({settings:{...settings,[k]:v}})} onRename={name=>{if(Object.hasOwn(settings,name)||[...controller,...wheelbase,...accessories,...inGame,...viewSettings,'In-game FFB'].includes(name)){HN('A setting with that name already exists.');return}const next={...settings};next[name]=next[k];delete next[k];u({settings:next});HN('Custom setting renamed.')}} onDelete={()=>{const next={...settings};delete next[k];u({settings:next});HN('Custom setting removed. Save the profile to keep this change.')}}/>)}</div><Field label="Custom setting" value={extra} onChange={X}/><Btn onClick={()=>{const name=extra.trim();if(!name){HN('Enter a setting name.');return}if(Object.hasOwn(settings,name)||[...controller,...wheelbase,...accessories,...inGame,...viewSettings,'In-game FFB'].includes(name)){HN('That setting already exists.');return}u({settings:{...settings,[name]:''}});X('');HN('Custom setting added.')}}>Add setting</Btn></details>
  <details className="hardware-settings"><summary>Notes</summary><Field label="Notes" value={f.notes||''} onChange={v=>u({notes:v})}/></details>
  <Btn onClick={()=>{if(!validSimulatorEdit(f.game,original?.game)||!validPlatformEdit(f.platform,original?.platform)){HN('This simulator or platform is coming soon.');return}if(!f.name.trim()||!validHardwareModel({...f,type},original)||!validAccessories(f,original)){HN('Enter a profile name and compatible hardware models.');return}if(save([...rows.filter(r=>r.id!==f.id),{...f,type,id:f.id||uid()}])){HN('Hardware profile saved.');EH(false)}else HN('Could not save this profile. Check sync status.')}}>Save profile</Btn>
  {hardwareNotice&&<p role="status" className="account-note">{hardwareNotice}</p>}
 </Panel></section><Panel title="Saved profiles">{rows.map(r=><article className="v5-item" key={r.id}>{r.name} · {r.type||'Wheelbase'} · {r.brand} {r.model} <Btn onClick={()=>{CUSTOM((r.type||'Wheelbase')==='Wheelbase'&&modelSelection(r.brand,r.model)==='custom');CONTROLLER_CUSTOM(r.type==='Controller'&&!!r.model&&!controllerChoices(r.platform).includes(r.model));CR(!!r.rim&&!wheelChoices(r.brand,r.platform,r.model).includes(r.rim));CP(!!r.pedals&&!pedalChoices(r.brand,r.platform,r.model).includes(r.pedals));S(r);EH(true);HN('Editing '+r.name+'.');requestAnimationFrame(()=>formRef.current?.scrollIntoView({behavior:'smooth',block:'start'}))}}>Edit</Btn> <Btn onClick={()=>{if(!confirm('Delete profile?'))return;HN(save(rows.filter(x=>x.id!==r.id))?'Hardware profile deleted.':'Could not delete profile. Check sync status.')}}>Delete</Btn></article>)}<Btn onClick={()=>download('hardware.json',rows)}>Create Backup</Btn><p>Download your hardware profiles as a JSON file.</p></Panel></>
}
export function Team(){const [rows,save]=useLocal('exo-teams-v1');const [name,N]=useState('');const [tag,T]=useState('');return <Panel title="Team Hub — local draft"><p>Online teams, invitations and permissions require the shared database. These drafts are private to this browser.</p><Field label="Team name" value={name} onChange={N}/><Field label="Abbreviation" value={tag} onChange={T}/><Btn onClick={()=>{if(hasPromotion(name)||hasPromotion(tag)){alert(PROMOTION_MESSAGE);return}if(name.trim()&&tag.trim())save([...rows,{id:uid(),name,tag}])}}>Create local team draft</Btn>{rows.map(r=><article className="v5-item" key={r.id}>{hasPromotion(r.name)||hasPromotion(r.tag)?'Draft contains prohibited text':r.name+' ('+r.tag+')'} <Btn onClick={()=>confirm('Delete draft?')&&save(rows.filter(x=>x.id!==r.id))}>Delete</Btn></article>)}</Panel>}
export function Feedback(){
  const [category,C]=useState('Bug Report'),[name,N]=useState(''),[message,M]=useState(''),[status,S]=useState(''),[busy,B]=useState(false)
  async function submit(){
    if(busy)return
    if(hasPromotion(name)||hasPromotion(message)){S(PROMOTION_MESSAGE);return}
    if(message.trim().length<10){S('Enter at least 10 characters so staff can understand your feedback.');return}
    B(true);S('Sending feedback…')
    try{
      const {data:{session}}=await supabase.auth.getSession()
      if(!session?.access_token){S('Sign in to send feedback.');return}
      const response=await fetch('/api/feedback',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+session.access_token},body:JSON.stringify({category,name,message})})
      const result=await response.json().catch(()=>null)
      if(!response.ok||result?.sent!==true){S(result?.message||'Feedback could not be delivered. Please try again.');return}
      S('Feedback delivered. Thank you.');M('')
    }catch{S('Feedback could not be delivered. Please try again.')}
    finally{B(false)}
  }
  return <Panel title="Send Feedback"><Field label="Category" value={category} options={['Bug Report','Feature Request','Setup Conversion Error','General Feedback','Other']} onChange={C}/><Field label="Username (optional)" value={name} onChange={N}/><textarea maxLength={1500} value={message} onChange={e=>M(e.target.value)}/><Btn disabled={!message.trim()||busy} onClick={submit}>{busy?'Sending…':'Submit'}</Btn><p role="status">{status}</p></Panel>
}
