import {useCloud} from './Cloud'
import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import './Account.css'

export default function Account() {
  const cloud=useCloud()
  const backupInput=useRef(null)
  const [session,setSession]=useState(null)
  const [ready,setReady]=useState(false)
  const [open,setOpen]=useState(cloud.recovery)
  const [mode,setMode]=useState(cloud.recovery?'update':'login')
  const [email,setEmail]=useState('')
  const [password,setPassword]=useState('')
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  useEffect(()=>{
    let active=true
    const {data:{subscription}}=supabase.auth.onAuthStateChange((event,next)=>{
      if(!active)return
      setSession(next);setReady(true)
      if(event==='PASSWORD_RECOVERY'){setMode('update');setOpen(true);setPassword('')}
    })
    return ()=>{active=false;subscription.unsubscribe()}
  },[])
  function changeMode(next){setMode(next);setMessage('');setError('');setPassword('')}
  async function submit(e){
    e.preventDefault();setBusy(true);setError('');setMessage('')
    try{
      let result
      const redirectTo=window.location.origin+'/'
      if(mode==='register')result=await supabase.auth.signUp({email,password,options:{emailRedirectTo:redirectTo}})
      else if(mode==='reset')result=await supabase.auth.resetPasswordForEmail(email,{redirectTo})
      else if(mode==='update')result=await supabase.auth.updateUser({password})
      else result=await supabase.auth.signInWithPassword({email,password})
      if(result.error)throw result.error
      setPassword('')
      if(mode==='reset')setMessage('If the account exists, a recovery email will be sent.')
      else if(mode==='register'&&!result.data.session)setMessage('Check your email to confirm your registration.')
      else {setMode('login');setOpen(false)}
    }catch(err){setError(err.message||'Account request failed. Please try again.')}
    finally{setBusy(false)}
  }
  async function restore(e){
    const file=e.target.files?.[0];e.target.value='';if(!file)return;
    setError('');setMessage('');setBusy(true);
    try{if(file.size>10*1024*1024)throw Error('Backup exceeds 10 MB.');const raw=JSON.parse(await file.text());if(cloud.restoreBackup(raw))setMessage('Backup merged. Check the save status before closing the app.');}catch(err){setError(err.message||'Invalid backup.');}finally{setBusy(false)}
  }
  async function logout(){setBusy(true);setError('');try{const {error}=await supabase.auth.signOut();if(error)throw error;changeMode('login');setOpen(false)}catch(err){setError(err.message)}finally{setBusy(false)}}
  return <div className="account-status">
    <button className="profile account-trigger" disabled={!ready} onClick={()=>{setOpen(true);setError('');setMessage('')}}>{!ready?'CONNECTING…':session?'MY ACCOUNT':'SIGN IN / REGISTER'}</button>
    <div role="status" className={cloud.failed?'sync-error':'sync-caption'}>{cloud.id&&!cloud.failed&&!cloud.pending&&['Online records loaded','Saved online'].includes(cloud.syncStatus)&&<span className="sync-tick" aria-hidden="true">✓ </span>}{cloud.syncStatus}{cloud.pending>0?` (${cloud.pending} pending)`:''}</div>
    {open&&<div className="account-overlay" onClick={e=>{if(e.target===e.currentTarget&&!busy&&mode!=='update')setOpen(false)}}>
      <section className="account-dialog" role="dialog" aria-modal="true" aria-labelledby="account-heading">
        <div className="account-top"><span className="eyebrow">ExOPITWALL ACCOUNT</span><button type="button" aria-label="Close account" disabled={busy||mode==='update'} onClick={()=>setOpen(false)}>×</button></div>
        <h2 id="account-heading">{mode==='update'?'Choose a new password':session?'My Account':mode==='register'?'Create your account':mode==='reset'?'Reset your password':'Sign in'}</h2>
        <p className="account-note">{session?'Your records are automatically saved online.':'Sign in to save your records online. Guest records stay on this device.'}</p>
        {session&&mode!=='update'?<><p className="account-email">{session.user.email}</p><button className="account-primary" disabled={busy||cloud.pending>0} onClick={logout}>Sign Out</button></>:<form onSubmit={submit}>
          {mode!=='update'&&<label>Email address<input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label>}
          {mode!=='reset'&&<label>Password<input type="password" autoComplete={mode==='login'?'current-password':'new-password'} required minLength={mode==='login'?undefined:8} value={password} onChange={e=>setPassword(e.target.value)}/></label>}
          <button className="account-primary" disabled={busy}>{busy?'Please wait…':mode==='register'?'Create account':mode==='reset'?'Send recovery email':mode==='update'?'Save new password':'Sign in'}</button>
        </form>}
        {mode!=='update'&&<section className="account-backup"><h3>Backup &amp; Restore</h3><p className="account-note">Download a backup of your saved records or restore an existing backup.</p><button type="button" className="account-primary" disabled={busy} onClick={cloud.exportData}>Download Backup</button><button type="button" className="account-secondary" disabled={busy||cloud.failed||cloud.pending>0} onClick={()=>backupInput.current?.click()}>Restore Backup</button><input ref={backupInput} type="file" hidden accept=".json,application/json" disabled={busy||cloud.failed||cloud.pending>0} onChange={restore}/><p className="account-note account-backup-hint">Restoring a backup keeps your fastest lap times and prevents duplicate records. Keep backups private.</p></section>}
        {error&&<p role="alert" className="account-error">{error}</p>}{message&&<p role="status">{message}</p>}
        {!session&&mode!=='update'&&<div className="account-links">{mode!=='login'&&<button disabled={busy} onClick={()=>changeMode('login')}>Back to sign in</button>}{mode==='login'&&<><button disabled={busy} onClick={()=>changeMode('register')}>Create an account</button><button disabled={busy} onClick={()=>changeMode('reset')}>Forgot password?</button></>}</div>}
      </section>
    </div>}
  </div>
}
