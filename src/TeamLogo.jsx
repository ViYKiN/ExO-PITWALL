import {useEffect,useRef,useState} from 'react'
import {supabase} from './supabase'
import {encodePicture} from './DriverAvatar'
import {hasPromotion,PROMOTION_MESSAGE} from './contentPolicy'
import './DriverAvatar.css'
const RULES_VERSION=1
export function TeamLogo({tag,logo}){
 return <span className="team-badge" aria-label="Team emblem">{logo?.image?<img src={'data:image/jpeg;base64,'+logo.image} alt="Team logo"/>:tag}</span>
}
export function LogoControls({team,logo,manager,onChange}){
 const [accepted,A]=useState(false),[showRules,R]=useState(true),[loading,L]=useState(manager),[busy,B]=useState(false),[error,E]=useState(''),[notice,N]=useState(''),[supported,U]=useState(false)
 const input=useRef(null),lock=useRef(false)
 useEffect(()=>{let alive=true;if(manager){
  L(true);A(false);U(false)
  supabase.rpc('exo_get_my_team_logo_rules').then(({data,error})=>{
   if(!alive)return
   if(error||data?.version!==RULES_VERSION||typeof data.accepted!=='boolean'){E('Could not load current team picture rules. Refresh the team to try again.');return}
   U(true);A(data.accepted);R(!data.accepted)
  }).catch(()=>{if(alive)E('Could not load team picture rules.')}).finally(()=>{if(alive)L(false)})
 }return()=>{alive=false}},[team,manager])
 async function run(name,args,encode){
  if(lock.current)return;lock.current=true;B(true);E('');N('')
  try{
   const payload=encode?{...args,p_image:await encodePicture(encode)}:args
   const {data,error}=await supabase.rpc(name,payload)
   if(error||data!==true)throw Error(error?.message||'Could not complete logo request.')
   if(name==='exo_accept_team_logo_rules'){A(true);R(false)}
   else{N('Team logo updated.');onChange()}
  }catch(e){E(e.message)}finally{B(false);lock.current=false}
 }
 const uploadDisabled=busy||loading||!supported||!accepted
 return <section className="team-management-card team-logo-controls">
 {manager&&<><div className="team-section-heading"><h3>Team profile picture</h3></div>
 <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={uploadDisabled} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f&&!uploadDisabled)run('exo_team_save_logo',{p_team:team,p_acknowledged:true},f)}}/>
 <div className="ma-team-actions"><button type="button" className="primary-button" disabled={uploadDisabled} onClick={()=>input.current?.click()}>{logo?'Change logo':'Upload logo'}</button>{logo&&<button type="button" className="delete-button" disabled={busy} onClick={()=>{if(window.confirm('Remove the team logo?'))run('exo_team_save_logo',{p_team:team,p_image:null})}}>Remove logo</button>}</div>
 <p className="account-note">{loading?'Loading picture rules…':busy?'Saving…':'JPG, PNG or WebP. Cropped and saved automatically.'}</p>
 {accepted&&!showRules?<div className="driver-avatar-accepted"><span>✓ Team profile picture rules accepted</span><button type="button" className="secondary-button" onClick={()=>R(true)}>View rules</button></div>:<div className="driver-avatar-rules">
 <div className="driver-avatar-rule-head"><strong>Team profile picture rules</strong>{accepted&&<button type="button" className="secondary-button" onClick={()=>R(false)}>Hide rules</button>}</div>
 <p>Only use pictures you have permission to share. Nudity, sexual content, racism, discrimination, harassment and graphic violence are not allowed.</p>
 <p>Advertising, promotional images, QR codes, Discord invitations and external links are prohibited.</p>
 <p>If staff confirm a violation, the reported team logo may be removed. Removed images must not be uploaded again. Other signed-in members can report your published picture; evidence is retained privately for staff review.</p>
 {!accepted&&<button type="button" className="secondary-button" disabled={busy||loading||!supported} onClick={()=>run('exo_accept_team_logo_rules',{p_version:RULES_VERSION})}>Acknowledge rules</button>}
 </div>}</>}
 {notice&&<p className="account-success" role="status">{notice}</p>}
 {error&&<p className="account-error" role="alert">{error}</p>}
 </section>
}

export function LogoReportForm({team,logo,onCancel}){
 const [reason,S]=useState(''),[error,E]=useState(''),[busy,B]=useState(false),[sent,N]=useState(false)
 const lock=useRef(false)
 async function submit(e){
  e.preventDefault()
  if(lock.current||!reason.trim()||logo?.mine!==false)return
  if(hasPromotion(reason)){E(PROMOTION_MESSAGE);return}
  lock.current=true;B(true);E('')
  try{const {data,error}=await supabase.rpc('exo_team_report_logo',{p_team:team,p_revision:logo.revision,p_reason:reason.trim()});if(error||data!==true)throw Error(error?.message||'Could not submit report.');N(true)}
  catch(e){E(e.message)}finally{lock.current=false;B(false)}
 }
 return <section className="team-management-card team-report-form">
  <h3>Report team logo</h3>
  {sent?<><p className="account-success" role="status">Report submitted for staff review.</p><button type="button" className="secondary-button" onClick={onCancel}>Close</button></>:<form onSubmit={submit}><label className="v5-field"><span>Reason for report</span><textarea required value={reason} maxLength={500} onChange={e=>S(e.target.value)}/></label><div className="ma-team-actions"><button className="primary-button" disabled={busy||!reason.trim()}>Submit report</button><button type="button" className="secondary-button" disabled={busy} onClick={onCancel}>Cancel</button></div></form>}
  {error&&<p className="account-error" role="alert">{error}</p>}
 </section>
}
