import {useCallback,useEffect,useRef,useState} from 'react'
import {supabase} from './supabase'
import {WarningCount} from './MemberWarnings'
import {warningCategories,warningRule} from './WarningLabels'
import './Warnings.css'
const format=value=>value?new Date(value).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'}):'—'
async function invoke(body){
  const {data,error}=await supabase.functions.invoke('admin-drivers',{body})
  if(error){let detail;try{detail=await error.context?.json()}catch{};throw Error(detail?.message||'Could not complete the warning request. Try again.')}
  if(!data||!Object.hasOwn(data,'result'))throw Error('Could not confirm the warning request.')
  return data.result
}
function WarningModal({driver,mode,warning,onClose,onSaved}){
  const [category,setCategory]=useState('lap_integrity'),[reference,setReference]=useState(''),[reason,setReason]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const lock=useRef(false),form=useRef(null)
  const issue=mode==='issue'
  useEffect(()=>{const prev=document.activeElement;form.current?.focus();return()=>{if(prev?.isConnected)prev.focus()}},[])
  async function save(e){
    e.preventDefault()
    if(lock.current||!reason.trim()||(issue&&(!confirmed||reference.trim().length<3)))return
    lock.current=true;setBusy(true);setError('')
    try{
      const result=await invoke(issue?{action:'issue_warning',userId:driver.user_id,category,reference:reference.trim(),reason:reason.trim(),confirmed:true}:{action:'overturn_warning',userId:driver.user_id,warningId:warning.id,reason:reason.trim()})
      if(issue&&!Number.isSafeInteger(result?.count))throw Error('Could not confirm warning.')
      if(!issue&&result!==true)throw Error('That warning was already overturned. Refresh and try again.')
      onSaved(issue?result.suspension_added?'Warning issued. Indefinite account suspension applied.':'Warning issued.': 'Warning overturned. Any existing restrictions must be reviewed separately.')
    }catch(e){setError(e.message)}
    finally{lock.current=false;setBusy(false)}
  }
  function keys(e){
    if(e.key==='Escape'&&!busy){e.preventDefault();onClose()}
    if(e.key==='Tab'){
      const c=[...form.current.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled])')]
      if(e.shiftKey&&document.activeElement===c[0]){e.preventDefault();c.at(-1)?.focus()}
      else if(!e.shiftKey&&document.activeElement===c.at(-1)){e.preventDefault();c[0]?.focus()}
    }
  }
  return <div className="dm-modal-overlay" onClick={e=>{if(e.target===e.currentTarget&&!busy)onClose()}}><form className="dm-modal" ref={form} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="warn-modal-title" onKeyDown={keys} onSubmit={save}>
    <div className="dm-panel-heading"><div><h2 id="warn-modal-title">{issue?'Issue warning strike':'Overturn warning'}</h2><p>{driver.driver_name}</p></div><button type="button" className="secondary-button" disabled={busy} onClick={onClose}>×</button></div>
    {issue?<><label className="dm-field">Offence category<select value={category} onChange={e=>setCategory(e.target.value)} disabled={busy}>{Object.entries(warningCategories).map(([key,label])=><option key={key} value={key} disabled={key==='profile_pictures'}>{label}{key==='profile_pictures'?' — picture reporting workflow':''}</option>)}</select></label>
      <label className="dm-field">Incident reference<input value={reference} onChange={e=>setReference(e.target.value)} maxLength={200} minLength={3} required disabled={busy} placeholder="Verification reference, support case or Discord message ID"/></label>
      <p className="warn-muted">Use the same reference for the same incident. Duplicate strikes are blocked.</p>
      <p className="dm-callout">This adds one strike and resets this category's rolling 12-week period. The third active strike automatically suspends the website account indefinitely. Other restrictions are managed separately in Moderation.</p>
      <label className="warn-confirm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={busy}/><span>I have reviewed the evidence and confirmed deliberate or actual rule-breaking. This is not simply an allegation or a rejected lap.</span></label>
    </>:<p className="dm-callout">Overturn the {warningCategories[warning.category]} warning for this incident. Active warning counts and the category timer will be recalculated. Any restrictions or suspension must be reviewed separately.</p>}
    <label className="dm-field">Reason<textarea required maxLength={500} rows={3} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy} placeholder={issue?'Explain the confirmed violation. The driver will see this reason.':'Explain why this warning should be overturned.'}/></label>
    {error&&<p className="warn-error" role="alert">{error}</p>}
    <div className="dm-actions dm-modal-actions"><button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Cancel</button><button type="submit" className="dm-danger" disabled={busy||!reason.trim()||(issue&&(!confirmed||reference.trim().length<3))}>{busy?'Saving…':issue?'Issue warning strike':'Overturn warning'}</button></div>
  </form></div>
}
export default function WarningManagement({driver,canManage,onChanged}){
  const [data,setData]=useState(null),[page,setPage]=useState(1),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState(''),[modal,setModal]=useState(null)
  const seq=useRef(0)
  const refresh=useCallback(async()=>{
    const current=++seq.current
    setLoading(true);setError('')
    try{
      const result=await invoke({action:'warnings',userId:driver.user_id,page})
      if(!Array.isArray(result?.categories)||!Array.isArray(result?.rows))throw Error('Could not load warning history.')
      if(current===seq.current)setData(result)
    }catch(e){if(current===seq.current){setError(e.message);setData(null)}}
    finally{if(current===seq.current)setLoading(false)}
  },[driver.user_id,page])
  useEffect(()=>{
    refresh()
    const timer=window.setInterval(refresh,60000)
    window.addEventListener('focus',refresh)
    return()=>{seq.current++;window.clearInterval(timer);window.removeEventListener('focus',refresh)}
  },[refresh])
  return <section className="panel dm-panel">
    <div className="dm-panel-heading"><div><h2>Warning strikes</h2><p>Separate categories · 12-week rolling periods · Staff-only expiry dates</p></div><button className="dm-danger" type="button" disabled={!canManage||loading||!!error} onClick={()=>setModal({mode:'issue'})}>Issue warning</button></div>
    <p className="warn-muted">{warningRule}</p>
    {!canManage&&<p className="warn-muted">Only Founder and Admin can issue or overturn manual warnings for drivers of lower authority.</p>}
    {notice&&<p className="dm-success" role="status">{notice}</p>}
    {error?<p className="warn-error" role="alert">{error} <button type="button" className="secondary-button" onClick={refresh}>Try again</button></p>:!data?<p className="warn-muted">Loading warning history…</p>:<>
      <div className="warn-admin-grid">{data.categories.map(c=><article className="warn-member-row" key={c.category}><div className="warn-category-head"><strong>{warningCategories[c.category]}</strong><WarningCount count={c.count}/></div><p className="warn-muted">{c.resets_at?'Staff-only reset: '+format(c.resets_at):'No active strikes'}</p></article>)}</div>
      <p className="dm-callout">Profile picture strikes will be issued through the picture report decision workflow with automatic removal and a six-week upload ban.</p>
      <div className="dm-panel-heading" style={{marginTop:20}}><div><h2>Warning history</h2><p>Includes expired and overturned strikes.</p></div><button type="button" className="secondary-button" disabled={loading} onClick={refresh}>{loading?'Checking…':'Refresh'}</button></div>
      {!data.rows.length?<p className="dm-empty">No warning strikes recorded.</p>:data.rows.map(w=><article key={w.id} className="dm-history-card"><div className="dm-history-head"><strong>{warningCategories[w.category]}</strong><span className={'dm-pill '+(w.active?'amber':'')}>{w.overturned_at?'Overturned':w.active?'Active':'Expired'}</span></div><p>{w.reason}</p><p>Incident: {w.incident_reference} · Issued {format(w.issued_at)} · {w.issued_by_name} ({w.issued_by_role})</p>{w.active&&<p>Category resets: {format(w.resets_at)}</p>}{w.overturned_at&&<p>Overturned {format(w.overturned_at)} — {w.overturn_reason}</p>}{canManage&&!w.overturned_at&&<div className="dm-actions"><button type="button" className="secondary-button" disabled={loading} onClick={()=>setModal({mode:'overturn',warning:w})}>Overturn warning</button></div>}</article>)}
      {data.total>data.pageSize&&<div className="dm-paging"><span>Page {data.page} of {Math.ceil(data.total/data.pageSize)}</span><div className="dm-actions"><button type="button" className="secondary-button" disabled={loading||data.page<=1} onClick={()=>setPage(data.page-1)}>Previous</button><button type="button" className="secondary-button" disabled={loading||data.page*data.pageSize>=data.total} onClick={()=>setPage(data.page+1)}>Next</button></div></div>}
    </>}
    {modal&&<WarningModal driver={driver} mode={modal.mode} warning={modal.warning} onClose={()=>setModal(null)} onSaved={message=>{setModal(null);setNotice(message);refresh();onChanged?.()}}/>}
  </section>
}
