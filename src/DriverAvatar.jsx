import {useEffect,useRef,useState} from 'react'
import {supabase} from './supabase'
import {notify} from './Notifications'
import {useCloud} from './Cloud'
import './DriverAvatar.css'
import './ProfilePictureReports.css'

const SUPPORTED_RULES_VERSIONS=[1,2]
const kinds=['image/jpeg','image/png','image/webp']
export async function encodePicture(file) {
 if(!kinds.includes(file.type)||!file.size||file.size>10*1024*1024)throw Error('Choose a JPG, PNG or WebP image smaller than 10 MB.')
 const url=URL.createObjectURL(file)
 try{
  const img=new Image();img.src=url;await img.decode()
  const {naturalWidth:w,naturalHeight:h}=img
  if(!w||!h||w*h>32000000)throw Error('Choose a smaller image.')
  const canvas=document.createElement('canvas');canvas.width=canvas.height=384
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Could not resize this image.')
  const size=Math.min(w,h);ctx.fillStyle='#1a1e25';ctx.fillRect(0,0,384,384);ctx.drawImage(img,(w-size)/2,(h-size)/2,size,size,0,0,384,384)
  for(const quality of [.85,.7,.55,.4,.25,.1]){
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality))
   if(blob?.type==='image/jpeg'&&blob.size<=65536){
    const bytes=new Uint8Array(await blob.arrayBuffer());let binary=''
    for(let i=0;i<bytes.length;i++)binary+=String.fromCharCode(bytes[i])
    return btoa(binary)
   }
  }
  throw Error('Could not compress this picture. Choose another image.')
 }finally{URL.revokeObjectURL(url)}
}
const allowedErrors=new Set(['Profile picture uploads are restricted.','This picture was previously removed by staff.','Wait a few seconds before changing your picture again.','Accept the profile picture rules first.'])
const src=image=>image?'data:image/jpeg;base64,'+image:''
export default function DriverAvatar({userId,driverName,disabled,onBusy}){
 const restricted=useCloud()?.restrictions?.some(r=>r.feature==='avatar'||r.feature==='full')
 const [picture,setPicture]=useState(''),[legacy,setLegacy]=useState(null),[legacyUrl,setLegacyUrl]=useState(''),[loading,setLoading]=useState(true),[loadFailed,setLoadFailed]=useState(false),[accepted,setAccepted]=useState(false),[rulesVersion,setRulesVersion]=useState(1),[showRules,setShowRules]=useState(true),[operation,setOperation]=useState(''),[error,setError]=useState('')
 const input=useRef(null),locked=useRef(false),alive=useRef(false)
 useEffect(()=>{
  alive.current=true;let cancelled=false
  setLoading(true);setLoadFailed(false);setError('')
  async function load(){
   try{
    const {data,error}=await supabase.rpc('get_my_profile_picture')
    if(error||typeof data?.initialized!=='boolean')throw Error()
    if(cancelled)return
    setPicture(data.image||'');setLegacy(null)
    const rules=await supabase.rpc('get_my_profile_picture_rules')
    if(rules.error||typeof rules.data?.accepted!=='boolean')throw Error()
    if(!SUPPORTED_RULES_VERSIONS.includes(rules.data.version))throw Error('Reload the website to read the latest profile picture rules.')
    if(cancelled)return
    setRulesVersion(rules.data.version);setAccepted(rules.data.accepted===true);setShowRules(rules.data.accepted!==true)
    // Existing private pictures are NOT published automatically.
    if(!data.initialized&&!restricted){
     const storage=supabase.storage.from('driver-avatars')
     const list=await storage.list(userId,{search:'avatar.jpg',limit:100})
     if(list.error)throw list.error
     if(list.data?.some(f=>f.name==='avatar.jpg')){
      const saved=await storage.download(userId+'/avatar.jpg')
      if(saved.error||!saved.data)throw Error()
      if(!cancelled)setLegacy(saved.data)
     }
    }
   }catch(e){if(!cancelled){setLoadFailed(true);setError(e?.message==='Reload the website to read the latest profile picture rules.'?e.message:'Could not load your profile picture. Reopen your profile to retry.')}}
   finally{if(!cancelled)setLoading(false)}
  }
  load()
  return()=>{cancelled=true;alive.current=false}
 },[userId,restricted])
 useEffect(()=>{if(!legacy){setLegacyUrl('');return}const url=URL.createObjectURL(legacy);setLegacyUrl(url);return()=>URL.revokeObjectURL(url)},[legacy])
 async function perform(label,action){
  if(locked.current||disabled||loading||loadFailed)return
  locked.current=true;setOperation(label);setError('');onBusy(true)
  try{await action()}catch(e){if(alive.current){setError(e?.message||'Could not update your picture. Try again.');notify(e?.message||'Could not update your picture.','error')}}
  finally{locked.current=false;onBusy(false);if(alive.current)setOperation('')}
 }
 async function save(image){
  const {data,error}=await supabase.rpc('save_my_profile_picture',{p_image:image,p_acknowledged:!!image&&accepted})
  if(error||data!==true)throw Error(allowedErrors.has(error?.message)?error.message:'Could not save your profile picture. Please try again.')
  if(alive.current){setPicture(image||'');setLegacy(null)}
  window.dispatchEvent(new Event('exo-member-profile-saved'))
  // Legacy data was private and is no longer used. Best-effort owner deletion.
  await supabase.storage.from('driver-avatars').remove([userId+'/avatar.jpg']).catch(()=>{})
  notify(image?'Profile picture saved.':'Profile picture removed.')
 }
 async function acceptRules(){
  await perform('Saving acceptance…',async()=>{
   const {data,error}=await supabase.rpc('accept_my_profile_picture_rules',{p_version:rulesVersion})
   if(error||data!==true)throw Error('Could not accept the rules. Reload your profile and try again.')
   if(alive.current){setAccepted(true);setShowRules(false)}
  })
 }
 const disabledNow=disabled||loading||loadFailed||!!operation
 async function upload(e){
  const file=e.target.files?.[0];e.target.value=''
  if(!file||restricted||!accepted)return
  await perform('Saving picture…',async()=>save(await encodePicture(file)))
 }
 const initials=driverName.trim().split(/\s+/).filter(Boolean).slice(0,2).map(w=>Array.from(w)[0]).join('').toUpperCase()
 const image=src(picture)||legacyUrl
 return <section className="driver-avatar" aria-label="Profile picture" aria-busy={loading||!!operation}>
  <div className="driver-avatar-preview">{image?<img src={image} alt="Your profile picture"/>:<span>{initials||'EXO'}</span>}</div>
  <div className="driver-avatar-controls"><strong>Profile picture</strong>
   {legacy&&<p className="account-note">Your existing picture is still private. Accept the rules below and publish it to share it with signed-in members.</p>}
   {picture&&<p className="account-note">Visible to signed-in members when your driver profile is published.</p>}
   <input ref={input} type="file" accept={kinds.join(',')} hidden disabled={disabledNow||restricted||!accepted} onChange={upload}/>
   <div className="driver-avatar-buttons">
    <button type="button" className="driver-avatar-upload" disabled={disabledNow||restricted||!accepted} onClick={()=>input.current?.click()}>{picture||legacy?'Change picture':'Upload picture'}</button>
    {legacy&&<button type="button" className="driver-avatar-upload" disabled={disabledNow||restricted||!accepted} onClick={()=>perform('Publishing picture…',async()=>save(await encodePicture(new File([legacy],'avatar.jpg',{type:'image/jpeg'}))))}>Publish existing picture</button>}
    {(picture||legacy)&&<button type="button" className="driver-avatar-remove" disabled={disabledNow} onClick={()=>{if(window.confirm('Remove your profile picture?'))perform('Removing picture…',()=>save(null))}}>Remove</button>}
   </div>
   {restricted&&<p className="account-error">Profile picture uploads are restricted on your account.</p>}
   <p className="account-note">{loading?'Loading picture…':operation||'JPG, PNG or WebP. Cropped and saved automatically.'}</p>
  </div>
  {accepted&&!showRules?<div className="driver-avatar-accepted"><span>✓ Profile picture rules accepted</span><button type="button" className="secondary-button" onClick={()=>setShowRules(true)}>View rules</button></div>:<div className="driver-avatar-rules"><div className="driver-avatar-rule-head"><strong>Profile picture rules</strong>{accepted&&<button type="button" className="secondary-button" onClick={()=>setShowRules(false)}>Hide rules</button>}</div>
   <p>Only use pictures you have permission to share. Nudity, sexual content, racism, discrimination, harassment and graphic violence are not allowed. Advertising, promotional images, QR codes, Discord invitations and external links are prohibited.</p>
   <p>If staff confirm a violation, your picture will be removed. You will receive a six-week upload ban and one profile picture warning strike.</p>
   <p><strong>Three active profile picture strikes result in an indefinite account suspension.</strong> Strikes last 12 weeks. A new strike in this category restarts the 12-week period.</p>
   <p>Other signed-in members can view and report your published picture. Reported pictures are retained privately for staff review.</p>
   {!restricted&&!accepted&&<label className="pp-ack"><input type="checkbox" checked={false} disabled={disabledNow} onChange={e=>{if(e.target.checked)acceptRules()}}/><span>I understand and accept the profile picture rules and that signed-in members can see my picture.</span></label>}
  </div>}
  {error&&<p className="account-error driver-avatar-error" role="alert">{error}</p>}
 </section>
}
