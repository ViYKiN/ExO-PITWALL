import {useState} from 'react'
import './MemberAccess.css'
import {hasPromotion,PROMOTION_MESSAGE} from './contentPolicy.js'

// Online team membership is not implemented yet. Keep the existing draft
// behaviour, but isolate the local list to the currently signed-in account.
const readDrafts=key=>{
 try{const rows=JSON.parse(localStorage.getItem(key)||'[]');return Array.isArray(rows)?rows.filter(r=>typeof r?.id==='string'&&typeof r?.name==='string'&&typeof r?.tag==='string'):[]}
 catch{return []}
}
export default function LocalTeamDrafts({userId}){
 if(!userId)return null
 return <TeamDrafts key={userId} userId={userId}/>
}
function TeamDrafts({userId}){
 const key='exo-teams-v1:member:'+userId
 const [rows,setRows]=useState(()=>readDrafts(key))
 const [name,setName]=useState(''),[tag,setTag]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('')
 const [hasLegacy,setHasLegacy]=useState(()=>readDrafts('exo-teams-v1').length>0)
 function save(next){
  try{localStorage.setItem(key,JSON.stringify(next));setRows(next);setError('');return true}
  catch{setError('Could not save your team draft on this device.');return false}
 }
 function create(e){
  e.preventDefault()
  if(!name.trim()||!tag.trim())return
  if(hasPromotion(name)||hasPromotion(tag)){setError(PROMOTION_MESSAGE);return}
  if(save([...rows,{id:crypto.randomUUID(),name:name.trim().slice(0,80),tag:tag.trim().slice(0,16)}])){setName('');setTag('');setNotice('Team draft saved.')}
 }
 function importLegacy(){
  if(!window.confirm('Copy the older team drafts saved on this browser into your signed-in account? Only continue if these drafts belong to you. The original browser drafts will not be deleted.'))return
  const legacy=readDrafts('exo-teams-v1'),ids=new Set(rows.map(r=>r.id))
  if(save([...rows,...legacy.filter(r=>!ids.has(r.id)&&!hasPromotion(r.name)&&!hasPromotion(r.tag))])){setHasLegacy(false);setNotice('Eligible older local drafts copied. Drafts containing prohibited text were skipped.')}
 }
 return <section className="panel">
  <div className="panel-heading"><div><h2>Local team drafts</h2><p className="ma-team-note">These drafts are private to this browser. Create an online team separately to share it with members.</p></div></div>
  {hasLegacy&&<div className="mp-policy"><p>Older local team drafts are still saved on this browser. Copy them into your account only if they belong to you.</p><button className="secondary-button" type="button" onClick={importLegacy}>Copy previous local drafts</button></div>}
  <form className="ma-team-form" onSubmit={create}>
   <label className="v5-field"><span>Team name</span><input required maxLength={80} value={name} onChange={e=>setName(e.target.value)}/></label>
   <label className="v5-field"><span>Abbreviation</span><input required maxLength={16} value={tag} onChange={e=>setTag(e.target.value)}/></label>
   <div className="ma-team-actions"><button className="primary-button" type="submit" disabled={!name.trim()||!tag.trim()}>Create local team draft</button></div>
  </form>
  {rows.map(row=><article className="v5-item" key={row.id}><span>{hasPromotion(row.name)||hasPromotion(row.tag)?'Draft contains prohibited text':row.name+' ('+row.tag+')'}</span><button className="delete-button" type="button" onClick={()=>{if(window.confirm('Delete this team draft?')){if(save(rows.filter(r=>r.id!==row.id)))setNotice('Team draft removed.')}}}>Delete</button></article>)}
  {error&&<p className="account-error" role="alert">{error}</p>}
  {notice&&<p className="account-success" role="status">{notice}</p>}
 </section>
}
