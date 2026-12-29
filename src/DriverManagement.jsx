import {useCallback,useEffect,useRef,useState} from 'react'
import {supabase} from './supabase'
import {useCloud} from './Cloud'
import {restrictionLabels,restrictionExpiry} from './AccountRestrictions'
import WarningManagement from './WarningManagement'
import {warningCategories} from './WarningLabels'
import './DriverManagement.css'

const emptyFilters={search:'',link:'all',verification:'all',account:'all'}
const options={
  link:[['all','All accounts'],['linked','Linked'],['unlinked','Not linked']],
  verification:[['all','All statuses'],['Verified','Verified'],['Under review','Under review'],['Not verified','Not verified']],
  account:[['all','All statuses'],['active','Active'],['restricted','Restricted'],['suspended','Suspended']],
}
const durations=[['1440','24 hours'],['4320','3 days'],['10080','7 days'],['20160','14 days'],['43200','30 days'],['custom','Custom duration'],['indefinite','Indefinite']]
const featureDescriptions={leaderboards:'Hide public leaderboard entries without deleting laps.',verification:'Block new verification requests; existing tickets can still be reviewed.',avatar:'Block new profile picture uploads; allow removal of the current picture.',full:'Block online website account access and all the individual features.'}
const labelStatus={awaiting_proof:'Awaiting evidence',pending_review:'Under review',approved:'Approved',rejected:'Rejected',revoked:'Revoked',cancelled:'Cancelled'}
const initials=name=>String(name||'').trim().split(/\s+/).slice(0,2).map(word=>word[0]?.toUpperCase()).join('')||'D'
const date=value=>value?new Date(value).toLocaleDateString('en-GB').replace(/\//g,'.'):'—'
const dateTime=value=>value?new Date(value).toLocaleString('en-GB',{dateStyle:'short',timeStyle:'short'}):'—'
const tagList=d=>Object.entries(d?.gamertags||{}).filter(([,tag])=>typeof tag==='string'&&tag.trim())
const platforms=d=>Array.isArray(d?.platforms)?d.platforms:[]
const status=d=>d.suspended?'Suspended':d.restricted?'Restricted':'Active'
const verificationColour=v=>v==='Verified'||v==='Approved'?'green':v==='Under review'||v==='Awaiting evidence'?'amber':v==='Rejected'||v==='Revoked'?'red':''
function Pill({children,colour=''}){return <span className={'dm-pill '+colour}>{children}</span>}
function AccountStatus({driver}){return <Pill colour={driver.suspended||driver.restricted?'red':'green'}>{status(driver)}</Pill>}
function Linked({driver}){return <Pill colour={driver.linked?'cyan':''}>{driver.linked?'Linked':'Not linked'}</Pill>}
function Verification({value}){return <Pill colour={verificationColour(value)}>{value}</Pill>}
function DriverLabel({driver}){return <div className="dm-driver-label"><span className="dm-avatar" aria-hidden="true">{initials(driver.driver_name)}</span><div><strong>{driver.driver_name}</strong><small>{tagList(driver)[0]?.[1]||driver.user_id.slice(0,8)}</small></div></div>}
function Paging({page,total,pageSize,onPage,loading=false}){
  const pages=Math.max(1,Math.ceil(total/pageSize))
  if(pages<=1)return null
  return <div className="dm-paging"><span>Page {page} of {pages}</span><div className="dm-actions"><button type="button" className="secondary-button" disabled={loading||page<=1} onClick={()=>onPage(page-1)}>Previous</button><button type="button" className="secondary-button" disabled={loading||page>=pages} onClick={()=>onPage(page+1)}>Next</button></div></div>
}
async function request(body){
  const {data,error}=await supabase.functions.invoke('admin-drivers',{body})
  if(error){
    let details
    try{details=await error.context?.json()}catch{}
    const failure=Error(details?.message||'Could not load Driver Management. Please try again.')
    failure.denied=[401,403].includes(error.context?.status)
    throw failure
  }
  if(!data||!Object.hasOwn(data,'result'))throw Error('Could not confirm the response. Try again.')
  return data
}
function RestrictionsModal({driver,mode,restriction,onClose,onSaved,activeFeatures}){
  const [chosen,setChosen]=useState([])
  const [duration,setDuration]=useState('1440')
  const [custom,setCustom]=useState('')
  const [unit,setUnit]=useState('days')
  const [reason,setReason]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const lock=useRef(false), modalRef=useRef(null)
  useEffect(()=>{
    const prev=document.activeElement
    modalRef.current?.focus()
    return()=>prev?.isConnected&&prev.focus()
  },[])
  const minutes=duration==='indefinite'?null:duration==='custom'?Number(custom)*({minutes:1,hours:60,days:1440}[unit]):Number(duration)
  const validDuration=minutes===null||(Number.isInteger(minutes)&&minutes>=1&&minutes<=525600&&(duration!=='custom'||Number.isInteger(Number(custom))))
  function toggle(feature){setChosen(values=>values.includes(feature)?values.filter(v=>v!==feature):[...values,feature])}
  async function save(event){
    event.preventDefault()
    if(lock.current||!reason.trim()||(mode==='add'&&(!chosen.length||!validDuration)))return
    lock.current=true;setBusy(true);setError('')
    try{
      const body=mode==='add'?{action:'restrict',userId:driver.user_id,features:chosen,minutes,reason:reason.trim()}:{action:'lift',userId:driver.user_id,restrictionId:restriction.id,reason:reason.trim()}
      const response=await request(body)
      if(mode==='add'&&response.result!==chosen.length)throw Error('Could not confirm the restrictions.')
      if(mode==='lift'&&response.result!==true)throw Error('This restriction has already expired or been removed. Refresh the driver.')
      onSaved(mode==='add'?'Restrictions applied.':'Restriction removed.')
    }catch(e){setError(e.message)}
    finally{lock.current=false;setBusy(false)}
  }
  function keys(e){
    if(e.key==='Escape'&&!busy){e.preventDefault();onClose()}
    if(e.key==='Tab'){
      const controls=[...modalRef.current.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled])')]
      if(e.shiftKey&&document.activeElement===controls[0]){e.preventDefault();controls.at(-1)?.focus()}
      else if(!e.shiftKey&&document.activeElement===controls.at(-1)){e.preventDefault();controls[0]?.focus()}
    }
  }
  return <div className="dm-modal-overlay" onClick={e=>{if(e.target===e.currentTarget&&!busy)onClose()}}>
    <form ref={modalRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="dm-modal-title" className="dm-modal" onSubmit={save} onKeyDown={keys}>
      <div className="dm-panel-heading"><div><h2 id="dm-modal-title">{mode==='add'?'Restrict account':'Remove restriction'}</h2><p>{driver.driver_name}</p></div><button type="button" disabled={busy} className="secondary-button" onClick={onClose} aria-label="Close">×</button></div>
      {mode==='add'?<>
        <fieldset disabled={busy} className="dm-features"><legend>Select restrictions</legend>{Object.entries(restrictionLabels).map(([feature,label])=><label key={feature} className="dm-feature-option"><input type="checkbox" checked={chosen.includes(feature)} disabled={activeFeatures.includes(feature)} onChange={()=>toggle(feature)}/><span><strong>{label}{activeFeatures.includes(feature)?' (already active)':''}</strong><small>{featureDescriptions[feature]}</small></span></label>)}</fieldset>
        {chosen.includes('full')&&<p className="dm-callout">Full suspension overrides all individual restrictions until lifted or expired. Individual restrictions keep their own expiry dates.</p>}
        <label className="dm-field">Duration<select value={duration} disabled={busy} onChange={e=>setDuration(e.target.value)}>{durations.map(([key,text])=><option key={key} value={key}>{text}</option>)}</select></label>
        {duration==='custom'&&<div className="dm-custom-duration"><label className="dm-field">Amount<input type="number" min="1" step="1" value={custom} onChange={e=>setCustom(e.target.value)} required disabled={busy}/></label><label className="dm-field">Unit<select value={unit} onChange={e=>setUnit(e.target.value)} disabled={busy}><option value="minutes">Minutes</option><option value="hours">Hours</option><option value="days">Days</option></select></label></div>}
        {!validDuration&&<p className="dm-error">Choose between 1 minute and 365 days.</p>}
      </>:<p className="dm-callout">Remove <strong>{restrictionLabels[restriction.feature]}</strong> before its scheduled expiry. Any other active restrictions remain in place.</p>}
      <label className="dm-field">Reason<textarea maxLength={500} rows={3} required value={reason} onChange={e=>setReason(e.target.value)} disabled={busy} placeholder="Enter a clear reason for the driver and staff activity log."/></label>
      {error&&<p className="dm-error" role="alert">{error}</p>}
      <div className="dm-actions dm-modal-actions"><button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Cancel</button><button type="submit" className={mode==='add'?'dm-danger':'primary-button'} disabled={busy||!reason.trim()||(mode==='add'&&(!chosen.length||!validDuration))}>{busy?'Saving…':mode==='add'?'Apply restrictions':'Remove restriction'}</button></div>
    </form>
  </div>
}

function IdentityChangeModal({driver,onClose,onSaved}){
 const [name,setName]=useState(driver.driver_name||'')
 const [selected,setSelected]=useState(platforms(driver))
 const [tags,setTags]=useState(driver.gamertags||{})
 const [ticket,setTicket]=useState('')
 const [reason,setReason]=useState('')
 const [confirmed,setConfirmed]=useState(false)
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const lock=useRef(false)
 async function save(event){
  event.preventDefault()
  if(lock.current||!confirmed)return
  lock.current=true;setBusy(true);setError('')
  try{
   await request({action:'change_identity',userId:driver.user_id,name:name.trim(),
    platforms:selected,gamertags:Object.fromEntries(selected.map(p=>[p,String(tags[p]||'').trim()])),
    ticket:ticket.trim(),reason:reason.trim(),confirmed:true})
   onSaved('Driver identity changed. The private ticket and reason were recorded.')
  }catch(e){setError(e.message)}
  finally{lock.current=false;setBusy(false)}
 }
 return <div className="dm-modal-overlay">
  <form className="dm-modal" role="dialog" aria-modal="true" aria-labelledby="dm-identity-title" onSubmit={save}>
   <div className="dm-panel-heading"><h2 id="dm-identity-title">Change locked identity</h2><button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Close</button></div>
   <p className="dm-callout">Use the member’s private account support ticket. Check their request before changing the saved identity.</p>
   <label className="dm-field">Driver identity<input required maxLength={40} value={name} onChange={e=>setName(e.target.value)} placeholder="S.Phillips"/></label>
   <fieldset className="dm-features" disabled={busy}><legend>Gaming platforms</legend>
    {['PS5','Xbox','PC'].map(p=><label key={p} className="dm-feature-option"><input type="checkbox" checked={selected.includes(p)} onChange={()=>setSelected(old=>old.includes(p)?old.filter(v=>v!==p):[...old,p])}/>{p}</label>)}
   </fieldset>
   {selected.map(p=><label key={p} className="dm-field">{p} gamertag<input required maxLength={80} value={tags[p]||''} onChange={e=>setTags(old=>({...old,[p]:e.target.value}))}/></label>)}
   <label className="dm-field">Private support ticket reference<input required value={ticket} onChange={e=>setTicket(e.target.value)} placeholder="Ticket reference from the private thread"/></label>
   <label className="dm-field">Reason<textarea required minLength={5} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>
   <label className="dm-feature-option"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>I reviewed the private ticket and confirm this change.</label>
   {error&&<p role="alert" className="dm-error">{error}</p>}
   <div className="dm-actions dm-modal-actions"><button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Cancel</button><button type="submit" className="primary-button" disabled={busy||!confirmed}>{busy?'Saving…':'Save identity change'}</button></div>
  </form>
 </div>
}

export default function DriverManagement({initialTab='drivers'}){
  const {id}=useCloud()
  const [tab,setTab]=useState(initialTab),[filters,setFilters]=useState(emptyFilters),[page,setPage]=useState(1)
  const [directory,setDirectory]=useState(null),[selected,setSelected]=useState(null),[detail,setDetail]=useState(null),[detailTab,setDetailTab]=useState('overview'),[historyPage,setHistoryPage]=useState(1)
  const [activity,setActivity]=useState(null),[activityPage,setActivityPage]=useState(1)
  const [role,setRole]=useState(''),[canRestrict,setCanRestrict]=useState(false),[canManageTarget,setCanManageTarget]=useState(false)
  const [loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState(''),[modal,setModal]=useState(null)
  const [revision,setRevision]=useState(0)
  const seq=useRef(0)
  const activeQuery=JSON.stringify([tab,filters,page,selected,historyPage,activityPage,detailTab,id,revision])
  const refresh=useCallback(()=>setRevision(r=>r+1),[])
  useEffect(()=>{
    const current=++seq.current
    setLoading(true);setError('')
    const controller=window.setTimeout(async()=>{
      try{
        const body=selected?{action:'detail',userId:selected,page:historyPage}:tab==='activity'?{action:'activity',page:activityPage,userId:null}:{action:'list',...filters,page}
        const result=await request(body)
        if(current!==seq.current)return
        setCanRestrict(result.canRestrict===true);setCanManageTarget(result.canManageTarget===true);setRole(result.role||'')
        if(selected){if(!result.result?.driver)throw Error('This driver no longer exists.');setDetail(result.result)}
        else if(tab==='activity'){if(!Array.isArray(result.result?.rows))throw Error('Activity log could not be loaded.');setActivity(result.result)}
        else {if(!Array.isArray(result.result?.rows))throw Error('Driver directory could not be loaded.');setDirectory(result.result)}
      }catch(e){
        if(current!==seq.current)return
        setError(e.message);setDirectory(null);setActivity(null);setDetail(null);setCanRestrict(false);setCanManageTarget(false);setRole('')
      }finally{if(current===seq.current)setLoading(false)}
    },selected||tab==='activity'?0:filters.search?220:0)
    const focus=()=>refresh(), timer=window.setInterval(refresh,60000)
    window.addEventListener('focus',focus)
    return()=>{window.clearTimeout(controller);window.clearInterval(timer);seq.current++;window.removeEventListener('focus',focus)}
  },[activeQuery,refresh])
  useEffect(()=>{setTab(initialTab);setSelected(null);setDetail(null);setDirectory(null);setActivity(null);setPage(1);setActivityPage(1)},[initialTab])
  function changeFilters(patch){setPage(1);setFilters(f=>({...f,...patch}))}
  function selectDriver(d){setSelected(d.user_id);setDetail(null);setDetailTab('overview');setHistoryPage(1);setNotice('');window.scrollTo(0,0)}
  function switchTab(next){setTab(next);setSelected(null);setDetail(null);setNotice('');if(next==='activity')setActivityPage(1)}
  function clear(){setFilters(emptyFilters);setPage(1)}
  function stat(key){setPage(1);setFilters({...emptyFilters,...(key==='linked'?{link:'linked'}:key==='verified'?{verification:'Verified'}:key==='restricted'?{account:'restricted'}:{})})}
  const d=detail?.driver
  const active=(detail?.restrictions||[]).filter(r=>r.active)
  const manage=canRestrict&&canManageTarget&&d&&d.user_id!==id
  const visibleDirectory=directory
  const title=selected?'Driver profile':tab==='activity'?'Staff activity log':'Driver directory'
  return <div className="dm-workspace">
    <div className="dm-panel-heading dm-toolbar"><div><h2>Driver Management</h2><p>Driver accounts, lap verification history and website moderation.</p></div><div className="dm-actions">{role&&<Pill colour="cyan">{role}</Pill>}<button type="button" className="secondary-button" disabled={loading} onClick={refresh}>{loading?'Loading…':'Refresh'}</button></div></div>
    <div className="dm-tabs"><button type="button" className={!selected&&tab==='drivers'?'active':''} onClick={()=>switchTab('drivers')}>Drivers</button><button type="button" className={!selected&&tab==='activity'?'active':''} onClick={()=>switchTab('activity')}>Staff activity log</button></div>
    {notice&&<p role="status" className="dm-success">{notice}</p>}
    {error?<section className="panel dm-panel"><h2>{title}</h2><p className="dm-error" role="alert">{error}</p><button className="secondary-button" type="button" onClick={refresh}>Try again</button>{selected&&<button className="secondary-button" type="button" onClick={()=>switchTab('drivers')}>Back to drivers</button>}</section>:
    selected?(!d?<section className="panel dm-panel"><p>Loading driver profile…</p></section>:<>
      <section className="panel dm-driver-header"><div className="dm-driver-title"><span className="dm-avatar dm-avatar-large">{initials(d.driver_name)}</span><div><h2>{d.driver_name}</h2><p className="dm-muted">{tagList(d)[0]?.[1]||'No gamertag saved'} · Joined {date(d.created_at)}</p><div className="dm-actions"><AccountStatus driver={d}/><Linked driver={d}/><Verification value={d.verification}/></div></div></div><button type="button" className="secondary-button" onClick={()=>switchTab('drivers')}>Back to drivers</button></section>
      <div className="dm-tabs dm-detail-tabs">{[['overview','Overview'],['history','Lap verification history'],['warnings','Warnings'],['moderation','Moderation']].map(([key,label])=><button type="button" key={key} className={detailTab===key?'active':''} onClick={()=>setDetailTab(key)}>{label}</button>)}</div>
      {detailTab==='overview'?<div className="dm-detail-grid">
        <section className="panel dm-panel"><div className="dm-panel-heading"><h2>Driver profile</h2></div><div className="dm-info-grid"><div>Driver name<strong>{d.driver_name}</strong></div><div>Primary simulator<strong>{d.primary_simulator||'Not set'}</strong></div><div>Leaderboard sharing<strong>{d.leaderboard_opt_in?'Enabled':'Private'}</strong></div><div>Saved personal bests<strong>{detail.lapCount}</strong></div></div>{tagList(d).map(([platform,tag])=><div className="dm-platform" key={platform}><span>{platform} gamertag</span><strong>{tag}</strong></div>)}</section>
        <section className="panel dm-panel"><div className="dm-panel-heading"><h2>Discord &amp; verification</h2></div><div className="dm-info-grid"><div>Discord account<strong>{d.linked?d.discord_username:'Not linked'}</strong></div><div>Verification<Verification value={d.verification}/></div></div><div className="dm-actions"><button type="button" className="secondary-button" onClick={()=>setDetailTab('history')}>View verification history</button></div></section>
      </div>:detailTab==='history'?<section className="panel dm-panel"><div className="dm-panel-heading"><div><h2>Lap verification history</h2><p>Evidence is reviewed in Discord. Existing decisions cannot be changed here.</p></div></div>{!detail.history.length?<p className="dm-empty">No verification requests for this driver.</p>:detail.history.map(h=><article className="dm-history-card" key={h.reference}><div className="dm-history-head"><div><strong>{h.track}</strong><small>{h.game} · {h.car} · {h.conditions}</small></div><strong className="dm-lap">{h.lap_time}</strong><Verification value={labelStatus[h.status]||h.status}/></div><p>{h.reference} · {dateTime(h.created_at)}{h.reviewed_at?' · Reviewed '+dateTime(h.reviewed_at):''}</p>{h.decision_reason&&<p>{h.decision_reason}</p>}</article>)}<Paging page={detail.historyPage} pageSize={detail.historyPageSize} total={detail.historyTotal} loading={loading} onPage={setHistoryPage}/></section>:detailTab==='warnings'?<WarningManagement driver={d} canManage={manage} onChanged={refresh}/>: 
      <>
        <section className="panel dm-panel"><div className="dm-panel-heading"><div><h2>Account moderation</h2><p>Apply independent, timed restrictions without deleting driver data.</p></div><button type="button" className="dm-danger" disabled={!manage||loading||new Set(active.map(r=>r.feature)).size===4} onClick={()=>setModal({mode:'add'})}>Restrict account</button></div>
        {!manage&&<p className="dm-muted">{d.user_id===id?'You cannot moderate your own account.':canRestrict?'Restrictions are unavailable for this driver (equal or higher authority, or authority could not be confirmed).':'Only Pitwall Founder and Pitwall Admin can manage restrictions.'}</p>}
        {active.length===0?<p className="dm-empty">No active restrictions.</p>:active.map(r=><article className="dm-history-card" key={r.id}><div className="dm-history-head"><strong>{restrictionLabels[r.feature]}</strong><Pill colour="red">Active</Pill></div><p>{r.reason}</p><p>Issued {dateTime(r.issued_at)} · {r.issued_by_role} · Expires {restrictionExpiry(r.expires_at)}</p>{manage&&<div className="dm-actions"><button type="button" className="secondary-button" disabled={loading} onClick={()=>setModal({mode:'lift',restriction:r})}>Remove restriction</button></div>}</article>)}
        <p className="dm-callout">Discord roles and punishments are managed separately. Restrictions expire automatically. Existing evidence and personal bests are preserved.</p></section>
        <section className="panel dm-panel"><div className="dm-panel-heading"><div><h2>Driver identity</h2><p>Changes require a private support ticket, a reason and Founder or Admin permission.</p></div><button type="button" className="secondary-button" disabled={!manage||loading} onClick={()=>setModal({mode:"identity"})}>Change locked identity</button></div></section>
        <section className="panel dm-panel"><div className="dm-panel-heading"><h2>Identity change history</h2></div>{!manage?<p className="dm-muted">Founder or Admin access required.</p>:!detail.identityHistory?.length?<p className="dm-empty">No identity changes recorded.</p>:detail.identityHistory.map((item,i)=><article className="dm-history-card" key={i}><strong>{item.action==='staff_change'?'Staff change':'Member confirmation'}</strong><p>{dateTime(item.changed_at)} ? {item.actor}</p>{item.support_ticket&&<p>Private ticket {item.support_ticket}</p>}{item.reason&&<p>{item.reason}</p>}</article>)}</section>
        <section className="panel dm-panel"><div className="dm-panel-heading"><h2>Restriction history</h2></div>{detail.restrictions.filter(r=>!r.active).length===0?<p className="dm-empty">No previous restrictions.</p>:detail.restrictions.filter(r=>!r.active).map(r=><article className="dm-history-card" key={r.id}><div className="dm-history-head"><strong>{restrictionLabels[r.feature]}</strong><Pill>{r.lifted_at?'Removed':'Expired'}</Pill></div><p>{r.reason}</p><p>Issued {dateTime(r.issued_at)} · {r.issued_by_role} · {restrictionExpiry(r.expires_at)}</p>{r.lifted_at&&<p>Removed {dateTime(r.lifted_at)} — {r.lift_reason}</p>}</article>)}</section>
      </>}
    </>):tab==='activity'?<section className="panel dm-panel"><div className="dm-panel-heading"><div><h2>Staff activity log</h2><p>All website restriction actions, including the staff member and reason.</p></div></div>{!activity?<p className="dm-muted">Loading activity…</p>:!activity.rows.length?<p className="dm-empty">No moderation actions have been recorded.</p>:<div className="dm-table-wrap"><table className="dm-table"><thead><tr><th>Date</th><th>Staff</th><th>Action</th><th>Driver</th><th>Reason</th></tr></thead><tbody>{activity.rows.map(a=><tr key={a.id}><td data-label="Date">{dateTime(a.occurred_at)}</td><td data-label="Staff"><strong>{a.actor_name}</strong><small>{a.actor_role}</small></td><td data-label="Action"><strong>{{restriction_added:'Restriction applied',restriction_lifted:'Restriction removed',warning_issued:'Warning issued',warning_overturned:'Warning overturned',picture_report_dismissed:'Picture report dismissed'}[a.action]||a.action}</strong><small>{restrictionLabels[a.feature]||warningCategories[a.feature]||a.feature}</small></td><td data-label="Driver">{a.driver_name}</td><td data-label="Reason" className="dm-reason">{a.reason}</td></tr>)}</tbody></table></div>}{activity&&<Paging page={activity.page} total={activity.total} pageSize={activity.pageSize} onPage={setActivityPage} loading={loading}/>}</section>:
    <>
      <div className="dm-stats">{[['all','Registered drivers','total',''],['linked','Discord linked','linked','cyan'],['verified','Verified drivers','verified','green'],['restricted','Restricted accounts','restricted','red']].map(([key,label,field,color])=><button type="button" key={key} className="dm-stat" onClick={()=>stat(key)}><span>{label}</span><strong className={color}>{visibleDirectory?.[field]??'—'}</strong></button>)}</div>
      <section className="panel dm-panel"><div className="dm-panel-heading"><div><h2>Driver directory</h2><p>Search registered accounts by driver name, gamertag or Discord username.</p></div><button type="button" className="secondary-button" onClick={clear}>Clear filters</button></div>
      <div className="dm-filters"><label className="dm-field">Search<input type="search" value={filters.search} maxLength={100} placeholder="Search drivers…" onChange={e=>changeFilters({search:e.target.value})}/></label>{[['link','Discord'],['verification','Verification'],['account','Account status']].map(([key,label])=><label className="dm-field" key={key}>{label}<select value={filters[key]} onChange={e=>changeFilters({[key]:e.target.value})}>{options[key].map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>)}</div>
      {!visibleDirectory?<p className="dm-muted">Loading drivers…</p>:!visibleDirectory.rows.length?<p className="dm-empty">No drivers match these filters.</p>:<div className="dm-table-wrap"><table className="dm-table" aria-busy={loading}><thead><tr><th>Driver / gamertag</th><th>Platform</th><th>Discord</th><th>Verification</th><th>Account</th><th>Joined</th><th></th></tr></thead><tbody>{visibleDirectory.rows.map(row=><tr key={row.user_id}><td data-label="Driver / gamertag"><DriverLabel driver={row}/></td><td data-label="Platform">{platforms(row).join(' · ')||'—'}</td><td data-label="Discord"><Linked driver={row}/></td><td data-label="Verification"><Verification value={row.verification}/></td><td data-label="Account"><AccountStatus driver={row}/></td><td data-label="Joined">{date(row.created_at)}</td><td><button type="button" className="secondary-button" disabled={loading} onClick={()=>selectDriver(row)}>View driver</button></td></tr>)}</tbody></table></div>}
      {visibleDirectory&&<><p className="dm-muted dm-result-count">{visibleDirectory.matching} matching of {visibleDirectory.total} registered drivers{loading?' · Updating…':''}</p><Paging page={visibleDirectory.page} total={visibleDirectory.matching} pageSize={visibleDirectory.pageSize} onPage={setPage} loading={loading}/></>}</section>
    </>}
    {modal?.mode==='identity'&&d&&<IdentityChangeModal driver={d} onClose={()=>setModal(null)} onSaved={message=>{setModal(null);setNotice(message);refresh()}}/>}
    {modal&&modal.mode!=='identity'&&d&&<RestrictionsModal driver={d} mode={modal.mode} restriction={modal.restriction} activeFeatures={active.map(r=>r.feature)} onClose={()=>setModal(null)} onSaved={message=>{setModal(null);setNotice(message);refresh()}}/>}
  </div>
}
