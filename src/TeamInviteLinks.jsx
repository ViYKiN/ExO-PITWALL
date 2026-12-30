import {useEffect,useRef,useState} from 'react'
import {supabase} from './supabase'
import {teamInviteUrl} from './teamNavigation'
import {teamCapacityView} from './teamCapacity.js'
const allowed=new Set(['Team management permission required.','Registered member access required.','Recruitment is closed.','Invite link limit reached.','Invite link no longer available.','Save your member driver profile first.','Leave your current team before joining another.','This team requires at least one publicly shared eligible lap.','Team driver limit reached.'])
const errorText=e=>allowed.has(e?.message)?e.message:'Could not complete the invitation request. Refresh and try again.'
async function rpc(name,args){const {data,error}=await supabase.rpc(name,args);if(error)throw error;return data}
const date=value=>new Date(value).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})
export function TeamInviteLinks({teamId,closed,full=false}){
 const [links,L]=useState(null),[created,C]=useState(null),[error,E]=useState(''),[busy,B]=useState(false),[notice,N]=useState(''),[revision,R]=useState(0)
 const [copyStatus,CS]=useState('')
 const [capacityNotice,CN]=useState(0)
 useEffect(()=>{if(!capacityNotice)return;const timer=setTimeout(()=>CN(0),5000);return()=>clearTimeout(timer)},[capacityNotice])
 useEffect(()=>{
  if(!copyStatus)return
  const timer=setTimeout(()=>CS(''),3000)
  return()=>clearTimeout(timer)
 },[copyStatus,created?.id])
 const lock=useRef(false)
 useEffect(()=>{let alive=true;rpc('exo_team_list_invite_links',{p_team:teamId}).then(v=>{if(alive)L(v)}).catch(e=>{if(alive)E(errorText(e))});return()=>{alive=false}},[teamId,revision])
 async function perform(action,id){
  if(lock.current)return;lock.current=true;B(true);E('');N('')
  try{
   if(action==='create'){
    const result=await rpc('exo_team_create_invite_link',{p_team:teamId})
    C({...result,url:teamInviteUrl(window.location,result.token)})
   }else{
    await rpc('exo_team_revoke_invite_link',{p_link:id})
    if(created?.id===id)C(null)
    N('Invitation cancelled.')
   }
   R(v=>v+1)
  }catch(e){E(errorText(e))}finally{B(false);lock.current=false}
 }
 return <section className="team-management-card team-invite">
  <h3>Shareable team invitations</h3>
  <p>Send a private ExOPITWALL invitation to one driver. Each link works once and expires after seven days. Your current recruitment requirements apply.</p>
  {closed&&<p>Recruitment is closed. Reopen recruitment to create links.</p>}
  {full&&<p>Team full. Existing links can still be cancelled.</p>}
  <button type="button" className="primary-button" disabled={busy||closed||!links} onClick={()=>full?CN(Date.now()):perform('create')}>Create invite link</button>{capacityNotice>0&&full&&<p className="account-error" role="alert"><strong>Team capacity reached.</strong> Free up a space before inviting another driver.</p>}
  {['localhost','127.0.0.1','[::1]'].includes(window.location.hostname)&&<p className="account-note">This is a localhost test link. Other people need an invitation generated on the live website.</p>}
  {created&&<div className="v5-inset">
   <label className="v5-field"><span>Private invite link</span><input readOnly value={created.url} onFocus={e=>e.target.select()}/></label>
   <p>Copy it now; the secret cannot be retrieved again. Expires {date(created.expiresAt)}.</p>
   <button type="button" className="secondary-button" onClick={async()=>{CS('');try{await navigator.clipboard.writeText(created.url);CS('copied')}catch{CS('failed')}}}>{copyStatus==='copied'?'✓ Copied!':'Copy invite link'}</button>
   {copyStatus==='copied'&&<span className="account-success" role="status" style={{marginLeft:12}}>Invitation link copied.</span>}
   {copyStatus==='failed'&&<p className="account-error" role="alert">Copy failed. Select the link and press Ctrl+C.</p>}
  </div>}
  {links?.some(l=>l.status==="Active")&&<><h4>Active invite links</h4>{links.filter(l=>l.status==="Active").map(l=><div key={l.id} className="team-row v5-item"><div><strong>{l.status}</strong><p>Created {date(l.createdAt)} · Expires {date(l.expiresAt)}</p></div>{['Active','Unavailable'].includes(l.status)&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>{if(window.confirm('Cancel this invitation link?'))perform('revoke',l.id)}}>Cancel invitation</button>}</div>)}</>}
  {links&&!links.some(l=>l.status==="Active")&&<p>No active invitation links.</p>}
  {notice&&<p className="account-success" role="status">{notice}</p>}{error&&<p className="account-error" role="alert">{error}</p>}
 </section>
}
export function PendingTeamInvite({token,state,onDismiss,onJoined,openProfile,revision}){
 const [detail,D]=useState(null),[loading,L]=useState(true),[error,E]=useState(''),[busy,B]=useState(false)
 const lock=useRef(false)
 useEffect(()=>{let alive=true;L(true);E('');D(null);rpc('exo_team_preview_invite_link',{p_token:token}).then(v=>{if(alive)D(v)}).catch(e=>{if(alive)E(errorText(e))}).finally(()=>{if(alive)L(false)});return()=>{alive=false}},[token,revision])
 async function accept(){
  if(lock.current)return;lock.current=true;B(true);E('')
  try{const result=await rpc('exo_team_accept_invite_link',{p_token:token});if(!result?.ok)throw Error();onJoined()}
  catch(e){E(errorText(e))}finally{B(false);lock.current=false}
 }
 const full=teamCapacityView(detail?.capacity)?.full===true
 const memberships=state?.memberships||[state?.membership].filter(Boolean)
 const eligible=!full&&state?.published&&memberships.length<(state?.memberLimit||1)&&detail?.capacity?.status!=='grace'&&detail?.capacity?.status!=='suspended'&&(!detail?.requirePublicLaps||state.hasPublicLaps)
 return <section className="panel v5-panel team-panel"><h2>Team invitation</h2>
  {loading?<p>Checking invitation…</p>:detail?<><h3>{detail.name} ({detail.tag})</h3>{detail.about&&<p className="team-about">{detail.about}</p>}<p>Expires {date(detail.expiresAt)}. Accepting joins this team as a driver.</p>
   {memberships.some(m=>m.teamId===detail.teamId)?<p>You are already a member of this team.</p>:memberships.length>=(state?.memberLimit||1)?<p>Your team membership limit is reached.</p>:!state?.published?<><p>Save your member driver profile first.</p><button className="secondary-button" onClick={openProfile}>Open driver profile</button></>:detail.requirePublicLaps&&!state.hasPublicLaps?<p>This team requires at least one publicly shared eligible lap. Enable lap sharing and publish an eligible lap, then return here.</p>:null}
   {full&&<p>Team full. You can accept once a space becomes available.</p>}
   <button className="primary-button" disabled={busy||!eligible} onClick={accept}>Accept invitation</button>
  </>:<p>{error?'Invitation could not be checked.':'This invitation is expired, cancelled, used or unavailable.'}</p>}
  <button className="secondary-button" disabled={busy} onClick={onDismiss}>Dismiss invitation</button>
  {error&&<p className="account-error" role="alert">{error}</p>}
 </section>
}
