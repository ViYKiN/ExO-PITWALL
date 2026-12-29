import {useEffect,useRef,useState} from 'react'
import {supabase} from './supabase'
import './ProfilePictureReports.css'
const src=image=>image?'data:image/jpeg;base64,'+image:''
const when=value=>value?new Date(value).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'}):'—'
const labels={pending:'Awaiting review',upheld:'Violation confirmed',dismissed:'Dismissed'}
async function request(body){
 const {data,error}=await supabase.functions.invoke('admin-drivers',{body})
 if(error){let message;try{message=(await error.context?.json())?.message}catch{}throw Error(message||'Could not complete the request. Try again.')}
 if(!data||!Object.hasOwn(data,'result'))throw Error('Could not confirm the response.')
 return data
}
export function MemberPictureReport({driver,picture,onRefresh}){
 const [open,setOpen]=useState(false),[reason,setReason]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[done,setDone]=useState(false)
 const lock=useRef(false)
 if(!picture?.revision||driver.mine)return null
 async function submit(e){
  e.preventDefault();if(lock.current||reason.trim().length<3)return
  lock.current=true;setBusy(true);setError('')
  try{
   const {data,error}=await supabase.rpc('report_member_picture',{p_public_id:driver.public_id,p_revision:picture.revision,p_reason:reason.trim()})
   if(error||data?.accepted!==true)throw Error(['This picture has changed. Reopen the profile.','Too many reports. Please try again later.','This profile is not available.'].includes(error?.message)?error.message:'Could not submit your report. Try again.')
   setOpen(false);setDone(true)
  }catch(e){setError(e.message)}finally{setBusy(false);lock.current=false}
 }
 return <div className="pp-report-action">
  {done?<p role="status" className="dm-success">Your report has been received. Staff will review it.</p>:<button type="button" className="pp-report-button" onClick={()=>{setOpen(true);setReason('');setError('')}}>Report profile picture</button>}
  {open&&<div className="dm-modal-overlay"><form className="dm-modal pp-modal" onSubmit={submit} role="dialog" aria-modal="true" aria-label="Report profile picture">
   <h2>Report profile picture</h2><div className="pp-report-driver"><img src={src(picture.image)} alt="Picture being reported"/><strong>{driver.display_name}</strong></div>
   <p>Explain what breaks the profile picture rules. Staff will review the image. Reports do not automatically issue a warning.</p>
   <label className="dm-field">Reason for reporting<textarea autoFocus required minLength={3} maxLength={500} rows={4} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy} placeholder="Explain the issue…"/></label>
   <p className="mp-muted">Your report is private to staff. False or malicious reports may result in a warning.</p>
   {error&&<p className="dm-error" role="alert">{error}</p>}
   <div className="dm-actions dm-modal-actions"><button type="button" className="secondary-button" disabled={busy} onClick={()=>setOpen(false)}>Cancel</button><button className="mp-primary" type="submit" disabled={busy||reason.trim().length<3}>{busy?'Submitting…':'Submit report'}</button></div>
  </form></div>}
 </div>
}
export default function ProfilePictureReports(){
 const [status,setStatus]=useState('pending'),[page,setPage]=useState(1),[list,setList]=useState(null),[selected,setSelected]=useState(null),[detail,setDetail]=useState(null),[allowed,setAllowed]=useState(false),[decision,setDecision]=useState(null),[reason,setReason]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[refresh,setRefresh]=useState(0)
 const seq=useRef(0),lock=useRef(false)
 useEffect(()=>{
  if(selected)return
  const id=++seq.current;setError('');setList(null)
  request({action:'picture_reports',status,page}).then(r=>{if(id===seq.current){setList(r.result);if(r.result.page!==page)setPage(r.result.page)}}).catch(e=>{if(id===seq.current)setError(e.message)})
  return()=>{seq.current++}
 },[status,page,selected,refresh])
 useEffect(()=>{
  if(!selected)return
  const id=++seq.current;setError('');setDetail(null);setAllowed(false)
  request({action:'picture_report_detail',reportId:selected}).then(r=>{if(id===seq.current){setDetail(r.result);setAllowed(!!r.canManageTarget)}}).catch(e=>{if(id===seq.current)setError(e.message)})
  return()=>{seq.current++}
 },[selected,refresh])
 async function decide(e){
  e.preventDefault();if(lock.current||!allowed||!confirmed||!reason.trim()||!detail)return
  lock.current=true;setBusy(true);setError('')
  try{const r=await request({action:'picture_report_decide',reportId:detail.id,uphold:decision==='uphold',reason:reason.trim(),confirmed:true})
   if(r.result?.ok!==true)throw Error('Could not confirm the decision.')
   setNotice(decision==='uphold'?(r.result.suspension_added?'Violation confirmed. Picture removed, six-week upload ban applied, account suspended.':'Violation confirmed. Picture removed, warning and six-week upload ban applied.'):'Report dismissed. No punishment applied.')
   setDecision(null);setRefresh(n=>n+1)
  }catch(e){setError(e.message)}finally{setBusy(false);lock.current=false}
 }
 const start=value=>{setDecision(value);setReason('');setConfirmed(false);setError('')}
 const select=id=>{setSelected(id);setNotice('');setDecision(null);setError('')}
 return <section className="panel dm-panel pp-workspace">
  <div className="dm-panel-heading"><div><h2>Profile Picture Reports</h2><p>Review reported pictures and resolve confirmed breaches of the profile picture rules.</p></div><button type="button" className="secondary-button" onClick={()=>setRefresh(n=>n+1)} disabled={busy}>Refresh</button></div>
  {notice&&<p className="dm-success" role="status">{notice}</p>}
  {error&&!decision&&<p role="alert" className="dm-error">{error}</p>}
  {selected?<><button type="button" className="secondary-button pp-back" onClick={()=>select(null)} disabled={busy}>← Back to reports</button>
   {!detail?<p className="dm-muted">{error?'Could not load the report.':'Loading report…'}</p>:<>
    <div className="pp-detail-grid"><div className="pp-evidence"><h3>Reported picture</h3>{detail.evidence?<img src={src(detail.evidence)} alt="Preserved reported profile picture"/>:<p className="dm-muted">Evidence retention period has ended.</p>}<p className="dm-muted">This is the original picture reported, not the driver's current picture.</p></div>
     <div className="pp-report-details"><span className={'pp-status '+detail.status}>{labels[detail.status]}</span><h3>{detail.display_name}</h3><p className="dm-muted">Reported {when(detail.created_at)}</p>
     <div className="pp-strikes"><strong>{detail.active_strikes} / 3</strong><span>Active profile picture strikes</span></div>
     <h3>Report reasons</h3>{detail.submissions?.map((s,i)=><article className="pp-reason" key={i}><small>{when(s.created_at)}</small><p>{s.reason}</p></article>)}
     {detail.status!=='pending'&&<div className="pp-reason"><strong>Decision by {detail.decided_by}</strong><small>{when(detail.decided_at)}</small><p>{detail.decision_reason}</p></div>}
    </div></div>
    {detail.status==='pending'&&<div className="pp-decision-area">{allowed?<><div><strong>Review decision</strong><p>Confirm a violation only after reviewing the picture. This automatically removes the current picture and issues the six-week upload ban and one strike. The third active strike suspends the account indefinitely.</p></div><div className="dm-actions"><button type="button" className="secondary-button" disabled={busy} onClick={()=>start('dismiss')}>Dismiss report</button><button type="button" className="dm-danger" disabled={busy} onClick={()=>start('uphold')}>Confirm violation</button></div></>:<p className="dm-muted">You can review this report. Only an authorised Founder or Admin can make the decision.</p>}</div>}
   </>}
  </>:<>
   <div className="pp-filters">{[['pending','Awaiting review'],['upheld','Confirmed'],['dismissed','Dismissed'],['all','All reports']].map(([id,label])=><button key={id} type="button" aria-pressed={status===id} onClick={()=>{setPage(1);setStatus(id)}}>{label}</button>)}</div>
   {!list?<p className="dm-muted">{error?'Could not load reports.':'Loading reports…'}</p>:!list.rows.length?<div className="pp-empty"><h3>No {status==='pending'?'reports awaiting review':'matching reports'}</h3><p className="dm-muted">New reports will appear here.</p></div>:<div className="dm-table-wrap"><table className="dm-table"><thead><tr><th>Driver</th><th>Reported</th><th>Reports</th><th>Status</th><th></th></tr></thead><tbody>{list.rows.map(r=><tr key={r.id}><td data-label="Driver"><strong>{r.display_name}</strong></td><td data-label="Reported">{when(r.created_at)}</td><td data-label="Reports">{r.reports}</td><td data-label="Status"><span className={'pp-status '+r.status}>{labels[r.status]}</span></td><td><button type="button" className="secondary-button" onClick={()=>select(r.id)}>Review report</button></td></tr>)}</tbody></table></div>}
   {list&&list.total>list.pageSize&&<div className="dm-paging"><span>Page {page} of {Math.ceil(list.total/list.pageSize)}</span><div className="dm-actions"><button type="button" className="secondary-button" disabled={page<=1} onClick={()=>setPage(page-1)}>Previous</button><button type="button" className="secondary-button" disabled={page>=Math.ceil(list.total/list.pageSize)} onClick={()=>setPage(page+1)}>Next</button></div></div>}
  </>}
  {decision&&<div className="dm-modal-overlay"><form className="dm-modal pp-modal" role="dialog" aria-modal="true" aria-label="Report decision" onSubmit={decide}>
   <h2>{decision==='uphold'?'Confirm profile picture violation':'Dismiss report'}</h2><p>{decision==='uphold'?'This removes the driver’s current picture, blocks uploads for six weeks and issues one profile picture strike. A third active strike suspends the account indefinitely.':'No warning or restriction will be applied.'}</p>
   <label className="dm-field">Reason for decision<textarea autoFocus value={reason} required maxLength={500} rows={4} disabled={busy} onChange={e=>setReason(e.target.value)}/></label>
   <label className="pp-ack"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={busy}/><span>I have reviewed the evidence and confirm this decision.</span></label>
   {error&&<p className="dm-error" role="alert">{error}</p>}
   <div className="dm-actions dm-modal-actions"><button type="button" className="secondary-button" disabled={busy} onClick={()=>{setDecision(null);setError('')}}>Cancel</button><button type="submit" className={decision==='uphold'?'dm-danger':'mp-primary'} disabled={busy||!confirmed||!reason.trim()}>{busy?'Saving…':decision==='uphold'?'Apply punishment':'Dismiss report'}</button></div>
  </form></div>}
 </section>
}
