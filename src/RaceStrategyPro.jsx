// SPDX-License-Identifier: GPL-3.0-only
import {useEffect,useRef,useState} from 'react'
import {supabase} from './supabase'
import {notify} from './Notifications'
import {PRESETS,advancedPlan,balancedLaps,setIndexed,snapshotError,strategyNameError,totalStanding,standingLabel} from './raceStrategy.js'
import './RaceStrategyPro.css'
const descriptions=['Evenly distribute race laps','Extend the opening stint','Pit earlier in the race','Extend the final stint','Minimise pit-stop fuel; target 1 L when required','Choose individual stint lengths']
const time=seconds=>Number.isFinite(seconds)?Math.floor(seconds/60)+'m '+String(Math.floor(seconds%60)).padStart(2,'0')+'s':'—'
const litres=n=>Number.isFinite(n)?n+' L':'—'
const safeErrors=new Set(['Driver PRO access required.','Invalid saved strategy.','Saved strategy limit reached.','Strategy changed or unavailable. Reload saved strategies.','No links, advertising or external promotion are allowed on ExOPITWALL.'])
const message=e=>e?.message==='Driver PRO access required.'?'ExOPITWALL PRO access required.':safeErrors.has(e?.message)?e.message:'Could not complete the saved strategy request. Try again.'
async function rpc(name,args){const {data,error}=await supabase.rpc(name,args);if(error)throw error;return data}

export function AdvancedControls({race,settings,onChange,result}){
 const patch=x=>onChange(o=>({...o,...x}))
 return <section className="panel v5-panel">
  <h2>Advanced strategy <span className="pro-tab-label">PRO</span></h2>
  <div className="pro-strategy-presets">{PRESETS.map((preset,i)=><button key={preset} type="button" className={'secondary-button '+(settings.preset===preset?'selected':'')} aria-pressed={settings.preset===preset} onClick={()=>{if(settings.preset!==preset)patch({preset,custom:[],manual:[]})}}><strong>{preset}</strong><small>{descriptions[i]}</small></button>)}</div>
  {settings.preset==='Custom'&&result.n>0&&<div className="v5-grid">
   {Array.from({length:result.n-1},(_,i)=><label className="v5-field" key={i}><span>Stint {i+1} (laps)</span><input type="number" min="1" max={result.laps} step="1" value={settings.custom[i]??balancedLaps(result.laps,result.n)[i]} onChange={e=>patch({custom:setIndexed(settings.custom,i,e.target.value)})}/></label>)}
   <label className="v5-field"><span>Final stint (automatic)</span><output>{Number.isFinite(result.counts?.at(-1))?result.counts.at(-1):'—'} laps</output></label>
  </div>}
  {settings.preset==='Minimum refuel'&&<p className="account-note">{race.fuelStanding==='Yes'?'Fixed 25-second refuelling is enabled; adding less fuel may not shorten the stop.':'Targets minimum mandatory refuelling and later stops, within tank capacity, reserve and estimated pit window.'}</p>}
  <h3>Fuel calculation</h3>
  <div className="v5-tabs">{['Automatic','Manual'].map(value=><button type="button" className={settings.fuelMode===value?'active':''} key={value} aria-pressed={settings.fuelMode===value} onClick={()=>{if(settings.fuelMode!==value)patch({fuelMode:value,manual:[]})}}>{value}</button>)}</div>
  <p className="account-note">{settings.fuelMode==='Automatic'?'Fuel is calculated for each stint, including remaining fuel and reserve.':'Set your starting fuel and each pit stop fuel amount below.'}</p>
  {settings.fuelMode==='Manual'&&!result.error&&<div className="pro-manual-grid">{result.plan.map((p,i)=><label className="v5-field" key={i}><span>{i?'Pit stop '+i+' — fuel added (L)':'Starting fuel (L)'}</span><input type="number" min={0} max={Math.floor(result.tank)} step={1} value={settings.manual[i]??(Number.isFinite(p.suggested)?String(p.suggested):'')} onChange={e=>patch({manual:setIndexed(settings.manual,i,e.target.value)})}/><small>Automatic: {litres(p.suggested)}</small></label>)}</div>}
 </section>
}
export function AdvancedResults({race,result}){
 const {plan,error,warnings,pitStops=[]}=result
 const [selected,select]=useState(0)
 const active=Math.min(selected,Math.max(0,plan.length-1))
 const total=plan.reduce((a,p)=>a+p.add,0)
 return <section className="panel v5-panel">
  <h2>Strategy Results</h2>
  {error?<p className="account-error" role="alert">{error}</p>:<>
   <div className="v5-stats">{[['Estimated race laps',result.laps],['Starting fuel',litres(plan[0]?.start)],['Total planned fuel',litres(total)],['Planned pit stops',plan.length-1]].map(([label,value])=><div key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
   <p>Formation allowance: {result.formation.toFixed(1)} L · Reserve: {race.reserve} laps</p>
   {warnings.length>0?<div className="v5-inset account-error" role="alert"><strong>Strategy requires adjustment</strong><ul>{warnings.map(w=><li key={w}>{w}</li>)}</ul></div>:<p className="account-success" role="status">✓ Fuel and stint checks passed</p>}
   <p>Planned standing time: {standingLabel(totalStanding(pitStops))}</p>
   <p className="account-note">Conservative race laps use qualifying pace. Pit estimates include fuel and tyre service. Repairs and pit-lane transit are excluded. Variable fuel plus tyres uses an estimated combined time; not yet verified.</p>
   <div className="v5-timeline">{plan.map((p,i)=><button type="button" key={i} style={{flex:p.count}} className={active===i?'selected':''} aria-pressed={active===i} onClick={()=>select(i)} aria-label={'Stint '+(i+1)+', '+p.count+' laps'}>Stint {i+1}</button>)}</div>
   <div className="v5-line"><small>Race start</small><small>Race finish</small></div>
   <div className="pro-stint-table-wrap"><table className="pro-stint-table"><thead><tr><th scope="col">Stint</th><th scope="col">Laps</th><th scope="col">Fuel added</th><th scope="col">Remaining</th></tr></thead><tbody>{plan.map((p,i)=><tr key={i} className={active===i?'selected':''}><th scope="row"><button type="button" className="secondary-button" aria-pressed={active===i} onClick={()=>select(i)}>Stint {i+1}</button></th><td data-label="Laps">{p.count}</td><td data-label="Fuel added">{litres(p.add)}</td><td data-label="Remaining">{litres(p.remaining)}</td></tr>)}</tbody></table></div>
   {plan.map((p,i)=>i===active&&<article className="v5-item pro-stint-detail" key={i}>
    <div className="v5-line"><h3>STINT {i+1}</h3><strong>{p.count} laps</strong></div>
    <div className="v5-line"><span>{i?'Fuel added at pit stop':'Starting fuel'}</span><strong>{litres(p.add)}</strong></div>
    <div className="v5-line"><span>Estimated driving time</span><strong>{time(p.count*result.seconds)}</strong></div>
    <div className="v5-line"><span>Lap range</span><strong>{p.done-p.count+1}–{p.done}</strong></div>
    <div className="v5-inset">
     <h4>{i===plan.length-1?'FINISH RACE':'PIT STOP '+(i+1)}</h4>
     {i<plan.length-1&&<><div className="v5-line"><span>Pit at end of lap</span><strong>{p.done}</strong></div><div className="v5-line"><span>Estimated race time</span><strong>{time(pitStops[i].arrivalSeconds)}</strong></div></>}
     <div className="v5-line"><span>Estimated fuel remaining</span><strong>{litres(p.remaining)}</strong></div>
     {i<plan.length-1&&<><div className="v5-line"><span>Fuel to add</span><strong>{litres(plan[i+1].add)}</strong></div><div className="v5-line"><span>Change tyres</span><strong>{pitStops[i].tyreSeconds?'Yes — 25 sec':'No'}</strong></div><div className="v5-line"><span>Fuel standing time</span><strong>{plan[i+1].add===0?'No refuel':standingLabel(pitStops[i].fuelSeconds)}</strong></div><div className="v5-line"><span>Total standing time</span><strong>{standingLabel(pitStops[i].standingSeconds)}</strong></div></>}
    </div>
   </article>)}
  </>}
 </section>
}
export function useSavedStrategies(allowed,refreshAccess){
 const [rows,R]=useState([]),[loading,L]=useState(false),[error,E]=useState(''),[busy,B]=useState(false)
 const seq=useRef(0),lock=useRef(false),alive=useRef(true)
 const refresh=async()=>{
  if(!allowed)return
  const i=++seq.current;L(true);E('')
  try{const data=await rpc('exo_list_my_strategies');if(!Array.isArray(data))throw Error();if(i===seq.current)R(data)}
  catch(e){if(i===seq.current){R([]);E(message(e));if(e?.code==='42501')refreshAccess()}}
  finally{if(i===seq.current)L(false)}
 }
 useEffect(()=>{
  alive.current=true
  if(allowed)refresh();else{R([]);E('');L(false)}
  return()=>{seq.current++;alive.current=false}
 },[allowed])
 const perform=async(fn)=>{
  if(!allowed||lock.current)return null
  lock.current=true;B(true);E('')
  try{const result=await fn();if(alive.current)await refresh();return result}
  catch(e){if(alive.current){E(message(e));notify(message(e),'error');if(e?.code==='42501')refreshAccess()}return null}
  finally{lock.current=false;if(alive.current)B(false)}
 }
 const save=(name,config,row=null)=>perform(async()=>{
  const invalid=strategyNameError(name)||snapshotError(config)
  if(invalid)throw Error(invalid)
  const data=await rpc('exo_save_my_strategy',{p_id:row?.id??null,p_name:name.trim(),p_config:config,p_expected_updated_at:row?.updatedAt??null})
  if(!data?.id)throw Error();notify(row?'Strategy updated.':'Strategy saved.');return data
 })
 const remove=row=>perform(async()=>{
  const data=await rpc('exo_delete_my_strategy',{p_id:row.id,p_expected_updated_at:row.updatedAt})
  if(data!==true)throw Error();notify('Strategy deleted.');return true
 })
 return {rows,loading,error,busy,refresh,save,remove}
}
export function StrategySave({snapshot,valid,store,loaded,onSaved}){
 const [name,N]=useState(loaded?.name??'')
 useEffect(()=>N(loaded?.name??''),[loaded?.id,loaded?.name])
 const error=name?strategyNameError(name):''
 async function save(row){
  if(!valid||error||!name.trim())return
  const result=await store.save(name,snapshot,row)
  if(result)onSaved(result)
 }
 return <section className="panel v5-panel">
  <h2>Save strategy <span className="pro-tab-label">PRO</span></h2>
  {!valid?<p className="account-note">Complete a valid strategy before saving it.</p>:<>
   <label className="v5-field"><span>Strategy name</span><input maxLength={80} value={name} onChange={e=>N(e.target.value)} placeholder="e.g. Silverstone — Sunday Race"/></label>
   {error&&<p className="account-error" role="alert">{error}</p>}
   <div className="pro-actions">{loaded&&<button className="primary-button" disabled={store.busy||!!error||!name.trim()} onClick={()=>save(loaded)}>Save changes</button>}<button type="button" className={loaded?'secondary-button':'primary-button'} disabled={store.busy||!!error||!name.trim()} onClick={()=>save(null)}>{loaded?'Save as new strategy':'Save strategy'}</button></div>
  </>}
  {store.error&&<p className="account-error" role="alert">{store.error}</p>}
 </section>
}
export function SavedStrategies({store,onLoad,onDelete,onRename}){
 const [editing,E]=useState(null),[name,N]=useState('')
 const invalid=editing?strategyNameError(name):''
 return <section className="panel v5-panel">
  <div className="v5-line"><h2>Saved strategies</h2><button type="button" className="secondary-button" disabled={store.loading||store.busy} onClick={store.refresh}>Refresh</button></div>
  <p className="account-note">Private to your account. Available on your signed-in devices with ExOPITWALL PRO.</p>
  {store.loading&&<p>Loading saved strategies…</p>}
  {store.error&&<p className="account-error" role="alert">{store.error}</p>}
  {!store.loading&&!store.error&&!store.rows.length&&<p>No saved strategies. Calculate a race strategy and select Save strategy.</p>}
  {store.rows.map(row=>{
   const config=row.config,r=config?.race,valid=!snapshotError(config)
   return <article className="v5-item pro-saved" key={row.id}>
    <h3>{row.name}</h3>
    {valid?<><p>{r.car} · {r.track} · {r.fuelStanding==='Yes'?'25-second fuel standing time':'Variable refuelling'}</p><div className="v5-stats">{[['Duration',r.duration+' min'],['Mandatory stops',r.stops],['Strategy',config.mode==='Standard'?'Standard':config.preset]].map(([key,value])=><div key={key}><small>{key}</small><strong>{value}</strong></div>)}</div></>:<p className="account-error">This strategy format cannot be loaded.</p>}
    {editing?.id===row.id?<><label className="v5-field"><span>Strategy name</span><input maxLength={80} value={name} onChange={e=>N(e.target.value)}/></label>{invalid&&<p className="account-error">{invalid}</p>}<div className="pro-actions"><button type="button" className="primary-button" disabled={store.busy||!!invalid||!valid} onClick={async()=>{const saved=await store.save(name,config,editing);if(saved){onRename(saved);E(null)}}}>Save name</button><button className="secondary-button" onClick={()=>E(null)}>Cancel</button></div></>:<div className="pro-actions">
     <button type="button" className="primary-button" disabled={!valid||store.busy} onClick={()=>onLoad(row)}>Load strategy</button>
     <button type="button" className="secondary-button" disabled={!valid||store.busy} onClick={()=>{E(row);N(row.name)}}>Rename</button>
     <button type="button" className="secondary-button" disabled={!valid||store.busy} onClick={()=>store.save(row.name.slice(0,73)+' (copy)',config)}>Duplicate</button>
     <button type="button" className="secondary-button pro-delete" disabled={store.busy} onClick={async()=>{if(window.confirm('Delete this saved strategy?')){if(await store.remove(row))onDelete(row)}}}>Delete</button>
    </div>}
   </article>
  })}
 </section>
}
