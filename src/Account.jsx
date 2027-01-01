import {readDiscordResult} from './discordReturn'
import {notify} from './Notifications'
import {validateBackup} from './Backup'
import {useCloud} from './Cloud'
import { useEffect, useRef, useState } from 'react'
import { supabase, hasInviteSession, restoreInviteSession } from './supabase'
import useBodyScrollLock from './useBodyScrollLock'
import './Account.css'
import './MemberProfiles.css'
import MemberProfilePrivacy from './MemberProfilePrivacy'
import DriverProfile from './DriverProfile'
import MemberWarnings from './MemberWarnings'

export default function Account() {
  const cloud=useCloud()
  const backupInput=useRef(null)
  const restoreSection=useRef(null)
  const [page,setPage]=useState('home')
  const [restoreName,setRestoreName]=useState('')
  const [session,setSession]=useState(null)
  const inviteUserId=useRef(null)
  const [inviteStatus,setInviteStatus]=useState('none')
  const [ready,setReady]=useState(false)
  const [open,setOpen]=useState(cloud.recovery)
  const [mode,setMode]=useState(cloud.recovery?'update':'login')
  const [email,setEmail]=useState('')
  const [password,setPassword]=useState('')
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [restoreFile,setRestoreFile]=useState(null)
  const [deleting,setDeleting]=useState(false)
  const [confirmation,setConfirmation]=useState('')
  const [deletePassword,setDeletePassword]=useState('')
  useBodyScrollLock(open)
  function clearInviteUrl(){
    const url=new URL(window.location.href)
    if(!url.searchParams.has('beta-invite'))return
    url.searchParams.delete('beta-invite')
    if(/(?:access_token|refresh_token|error|type)=/.test(url.hash))url.hash=''
    window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash)
  }
  function closeAccount(){
    if(busy)return
    if(mode==='update')clearInviteUrl()
    inviteUserId.current=null;setInviteStatus('none');setPassword('');setError('');setMode('login');setOpen(false)
  }
  async function deleteAccount(e){
    e.preventDefault();if(busy||cloud.pending||cloud.failed||confirmation!=='DELETE'||!deletePassword||session?.user.id!==cloud.id)return;
    setBusy(true);setError('');setMessage('');
    try{
      const {data,error}=await supabase.functions.invoke('delete-account',{body:{confirmation,password:deletePassword}});
      if(error){let detail;try{detail=await error.context.json()}catch{};throw Error(detail?.message||'Unable to delete account. Please try again.')}
      if(data?.message!=='Account deleted successfully.')throw Error('Deletion could not be confirmed.');
      for(const k of Object.keys(localStorage)){if(k.startsWith(`exo-cloud:${session.user.id}:`))localStorage.removeItem(k)}
      await supabase.auth.signOut({scope:'local'});setDeleting(false);setOpen(false);
    }catch(err){setError(err.message)}finally{setDeletePassword('');setConfirmation('');setBusy(false)}
  }
  useEffect(()=>{
    let active=true
    const {data:{subscription}}=supabase.auth.onAuthStateChange((event,next)=>{
      if(!active)return
      setSession(next);setReady(true)
      if(new URLSearchParams(window.location.search).has('beta-invite')){
        const valid=hasInviteSession(next)||(inviteUserId.current&&next?.user?.id===inviteUserId.current&&next?.access_token)
        if(hasInviteSession(next))inviteUserId.current=next.user.id
        setInviteStatus(valid?'ready':inviteUserId.current?'invalid':'checking');setMode('update');setOpen(true)
      }else if(event==='PASSWORD_RECOVERY'&&next?.user){setMode('update');setOpen(true);setPassword('')}
    })
    return ()=>{active=false;subscription.unsubscribe()}
  },[])
  useEffect(()=>{
    if(!new URLSearchParams(window.location.search).has('beta-invite'))return
    let active=true
    const establish=async()=>{
      try{
        const {data:{session:current}}=await supabase.auth.getSession()
        const invited=hasInviteSession(current)?current:await restoreInviteSession()
        if(!active)return
        if(invited?.user?.id){inviteUserId.current=invited.user.id;setInviteStatus('ready')}
        else setInviteStatus('invalid')
      }catch{if(active)setInviteStatus('invalid')}
    }
    establish()
    return()=>{active=false}
  },[])
  useEffect(()=>{
    if(!open)return
    const onKey=e=>{if(e.key==='Escape'&&!busy)closeAccount()}
    window.addEventListener('keydown',onKey)
    return()=>window.removeEventListener('keydown',onKey)
  },[open,busy,mode])
  useEffect(()=>{
    if(!session?.user.id||mode==='update')return
    const result=readDiscordResult(session.user.id)
    if(!result)return
    setPage('profile');setOpen(true)
    notify(result.message,result.type)
  },[session?.user.id,mode])
  useEffect(()=>{
    const openWarnings=()=>{if(session?.user.id&&mode!=='update'&&!busy){setPage('warnings');setError('');setMessage('');setOpen(true)}}
    window.addEventListener('exo-open-warnings',openWarnings)
    return()=>window.removeEventListener('exo-open-warnings',openWarnings)
  },[session?.user.id,mode,busy])
  useEffect(()=>{
    const openMemberAccount=e=>{
      if(!ready||busy||mode==='update')return
      const target=e.detail?.mode
      if(session?.user.id){if(target!=='profile')return;setMode('login');setPage('profile')}
      else {if(!['login','register'].includes(target))return;setMode(target);setPage('home');setPassword('')}
      setError('');setMessage('');setDeleting(false);setDeletePassword('');setConfirmation('');setRestoreFile(null);setOpen(true)
    }
    window.addEventListener('exo-open-member-account',openMemberAccount)
    return()=>window.removeEventListener('exo-open-member-account',openMemberAccount)
  },[session?.user.id,ready,busy,mode])
  useEffect(()=>{if(restoreFile)restoreSection.current?.scrollIntoView({behavior:'smooth',block:'end'})},[restoreFile])
  useEffect(()=>{if(error)notify(error,'error')},[error])
  useEffect(()=>{if(message&&message!=='Backup restored.')notify(message);else if(message==='Backup restored.'&&!cloud.pending&&!cloud.failed)notify('Backup restored successfully.')},[message,cloud.pending,cloud.failed])
  function changeMode(next){setMode(next);setMessage('');setError('');setPassword('')}
  async function submit(e){
    e.preventDefault();setBusy(true);setError('');setMessage('')
    try{
      let result
      const redirectTo=window.location.origin+'/'
      if(mode==='register')throw Error('Friends beta registration is by invitation only.')
      else if(mode==='reset')result=await supabase.auth.resetPasswordForEmail(email,{redirectTo})
      else if(mode==='update'){
        let {data:{session:current}}=await supabase.auth.getSession()
        const invited=new URLSearchParams(window.location.search).has('beta-invite')
        if(invited&&(!current?.user||current.user.id!==inviteUserId.current))current=await restoreInviteSession()
        if(!current?.user||invited&&(inviteStatus!=='ready'||current.user.id!==inviteUserId.current)){
          setInviteStatus('invalid')
          throw Error('Invitation session unavailable. Open a fresh invitation link in your browser or reset your password.')
        }
        result=await supabase.auth.updateUser({password})
        if(invited&&result.error?.name==='AuthSessionMissingError'){
          const restored=await restoreInviteSession()
          if(restored?.user?.id===inviteUserId.current)result=await supabase.auth.updateUser({password})
        }
      }
      else result=await supabase.auth.signInWithPassword({email,password})
      if(result.error)throw result.error
      setPassword('')
      if(mode==='reset')setMessage('If the account exists, a recovery email will be sent.')
      else {if(mode==='update')clearInviteUrl();inviteUserId.current=null;setInviteStatus('none');setMode('login');setOpen(false)}
    }catch(err){setError(err.message||'Account request failed. Please try again.')}
    finally{setBusy(false)}
  }
  async function restore(e){
    const file=e.target.files?.[0];e.target.value='';if(!file)return;
    setError('');setMessage('');setRestoreFile(null);setBusy(true);
    try{if(file.size>10*1024*1024)throw Error();const raw=JSON.parse(await file.text());validateBackup(raw);setRestoreName(file.name);setRestoreFile(raw)}catch{setError('Invalid backup file. Please select a valid ExOPITWALL backup. Your saved records have not been changed.')}finally{setBusy(false)}
  }
  function confirmRestore(){setError('');setMessage('');try{if(cloud.restoreBackup(restoreFile))setMessage('Backup restored.');}catch(err){setError(err.message)}finally{setRestoreFile(null)}}
  async function logout(){setBusy(true);setError('');try{const {error}=await supabase.auth.signOut();if(error)throw error;changeMode('login');setOpen(false)}catch(err){setError(err.message)}finally{setBusy(false)}}
  return <div className="account-status">
    <button className="profile account-trigger" disabled={!ready||busy} onClick={()=>{setOpen(true);setPage('home');setError('');setMessage('');setDeleting(false);setRestoreFile(null);setDeletePassword('');setConfirmation('')}}>{!ready?'CONNECTING…':session?'MY ACCOUNT':'SIGN IN'}</button>
    <div role="status" className={cloud.failed?'sync-error':'sync-caption'}>{cloud.id&&!cloud.failed&&!cloud.pending&&['Online records loaded','Saved online'].includes(cloud.syncStatus)&&<span className="sync-tick" aria-hidden="true">✓ </span>}{cloud.syncStatus}{cloud.pending>0?` (${cloud.pending} pending)`:''}</div>
    {open&&<div className="account-overlay" onClick={e=>{if(e.target===e.currentTarget)closeAccount()}}>
      <section className="account-dialog" role="dialog" aria-modal="true" aria-labelledby="account-heading">
        <div className="account-top"><span className="eyebrow">ExOPITWALL ACCOUNT</span><button type="button" aria-label="Close account" disabled={busy} onClick={closeAccount}>×</button></div>
        <h2 id="account-heading">{mode==='update'?(inviteStatus==='invalid'?'Invitation link unavailable':inviteStatus==='checking'?'Checking invitation':'Choose a new password'):session?({home:'My Account',profile:'Driver Profile',warnings:'Warnings & Restrictions',backup:'Backup & Restore'}[page]):mode==='register'?'Invitation required':mode==='reset'?'Reset your password':'Sign in'}</h2>
        {mode==='update'&&inviteStatus==='invalid'?<p className="account-note" role="alert">This invitation did not establish a valid account session. Open a fresh invitation link in your browser, or use password reset for the invited email address.</p>:<p className="account-note">{session?'Your records are automatically saved online.':'Sign in to save your records online. Guest records stay on this device.'}</p>}
        {!session&&mode==='login'&&<p className="mp-registration-note"><strong>Friends beta is invite-only.</strong> Existing members can sign in as usual. Invited testers receive an email link.</p>}
        {!session&&mode==='register'&&<div className="mp-policy mp-register-policy"><strong>Invitation required</strong><p>Friends beta registration is currently by invitation only. Use the link in your invitation email, or sign in if you already have an account.</p><MemberProfilePrivacy/></div>}
        {session&&mode!=='update'&&mode!=='reset'?<>{page!=='home'&&<button className="account-back" disabled={busy} onClick={()=>{setPage('home');setError('');setMessage('');setRestoreFile(null);setDeleting(false);setDeletePassword('');setConfirmation('')}}>← My Account</button>}{page==='home'&&<><p className="account-email">{session.user.email}</p><div className="account-menu">{[['profile','Driver Profile'],['warnings','Warnings & Restrictions'],['backup','Backup & Restore']].map(([key,label])=><button key={key} className="account-secondary" onClick={()=>setPage(key)}>{label}<span aria-hidden="true">›</span></button>)}</div><button className="account-primary" disabled={busy||cloud.pending>0} onClick={logout}>Sign Out</button><button className="account-danger account-delete-entry" disabled={busy||cloud.pending>0||cloud.failed} onClick={()=>{setDeleting(true);setError('');setMessage('')}}>Delete Account</button></>}{page==='profile'&&<DriverProfile userId={session.user.id} onBusy={setBusy}/>}{page==='warnings'&&<MemberWarnings restrictions={cloud.restrictions||[]}/>}</>:mode==='update'&&inviteStatus==='invalid'?<button type="button" className="account-secondary" onClick={()=>{clearInviteUrl();setInviteStatus('none');setMode('reset');setError('')}}>Reset password</button>:mode==='update'&&inviteStatus==='checking'?<p className="account-note" role="status">Checking your invitation link…</p>:mode==='register'?null:<form onSubmit={submit}>
          {mode!=='update'&&<label>Email address<input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label>}
          {mode!=='reset'&&<label>Password<input type="password" autoComplete={mode==='login'?'current-password':'new-password'} required minLength={mode==='login'?undefined:8} value={password} onChange={e=>setPassword(e.target.value)}/></label>}
          <button className="account-primary" disabled={busy}>{busy?'Please wait…':mode==='reset'?'Send recovery email':mode==='update'?'Save new password':'Sign in'}</button>
        </form>}
        {mode!=='update'&&(!session||page==='backup')&&<section className="account-backup"><h3>Backup &amp; Restore</h3><p className="account-note">Create Backup downloads your personal bests, driver journal and hardware profiles as one JSON file. Upload Backup checks a full backup and asks before merging it. {!session&&'Guest records remain on this device. Sign in to save and synchronise your records online.'}</p><button type="button" className="account-primary" disabled={busy} onClick={cloud.exportData}>Create Backup</button><button type="button" className="account-secondary" disabled={busy||cloud.failed||cloud.pending>0} onClick={()=>backupInput.current?.click()}>Upload Backup</button><input ref={backupInput} type="file" hidden accept=".json,application/json" disabled={busy||cloud.failed||cloud.pending>0} onChange={restore}/><p className="account-note account-backup-hint">Restoring a backup keeps your fastest lap times and prevents duplicate records. Keep backups private.</p></section>}
        {restoreFile&&<section ref={restoreSection} className="account-confirm"><h3>Restore Backup?</h3><p className="account-note account-filename">Selected file: {restoreName}</p><p className="account-note">Missing records will be restored. Your fastest lap times will be kept.</p><button className="account-primary" disabled={busy||cloud.pending>0||cloud.failed} onClick={confirmRestore}>Restore Backup</button><button className="account-secondary" onClick={()=>setRestoreFile(null)}>Cancel</button></section>}
        {session&&mode!=='update'&&page==='home'&&deleting&&<section className="account-backup"><form className="account-confirm" onSubmit={deleteAccount}><h3>Delete your account?</h3><p className="account-note">This permanently deletes your account and online driver records. Download a backup first if you want to keep them.</p><label>Current password<input type="password" required autoComplete="current-password" value={deletePassword} onChange={e=>setDeletePassword(e.target.value)}/></label><label>Type DELETE to confirm<input required autoComplete="off" value={confirmation} onChange={e=>setConfirmation(e.target.value)}/></label><button className="account-danger" disabled={busy||cloud.pending>0||cloud.failed||confirmation!=='DELETE'||!deletePassword}>{busy?'Please wait…':'Permanently Delete Account'}</button><button type="button" className="account-secondary" disabled={busy} onClick={()=>{setDeleting(false);setDeletePassword('');setConfirmation('');setError('')}}>Cancel</button></form></section>}
        {error&&<p role="alert" className="account-error">{error}</p>}{message&&<p role="status" className="account-success">{message==='Backup restored.'?(cloud.failed?'Restore needs attention. Check the save status.':cloud.pending?'Saving restored records…':'Backup restored successfully.'):message}</p>}
        {!session&&mode!=='update'&&<div className="account-links">{mode!=='login'&&<button disabled={busy} onClick={()=>changeMode('login')}>Back to sign in</button>}{mode==='login'&&<><button disabled={busy} onClick={()=>changeMode('register')}>Invitation required</button><button disabled={busy} onClick={()=>changeMode('reset')}>Forgot password?</button></>}</div>}
      </section>
    </div>}
  </div>
}
