import {useCallback,useEffect,useRef,useState} from 'react'
import {supabase} from './supabase'
import MemberWarnings, {WarningNotice} from './MemberWarnings'
import './DriverManagement.css'

export const restrictionLabels={leaderboards:'Leaderboard restriction',verification:'Lap verification restriction',avatar:'Profile picture upload restriction',full:'Full account suspension'}
export const restrictionExpiry=value=>value?new Date(value).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'}):'Indefinite'

export function RestrictionGate({id,children}){
  const [state,setState]=useState(null)
  const [error,setError]=useState('')
  const [signingOut,setSigningOut]=useState(false)
  const seq=useRef(0)
  const busy=useRef(false)
  const refresh=useCallback(async()=>{
    if(!id||busy.current)return
    const current=++seq.current
    busy.current=true
    try{
      const {data,error}=await supabase.rpc('get_my_driver_restrictions')
      if(error||!Array.isArray(data))throw Error()
      if(current===seq.current){setState(data);setError('')}
    }catch{
      if(current===seq.current)setError('Could not check your account status. Please try again.')
    }finally{if(current===seq.current)busy.current=false}
  },[id])
  useEffect(()=>{
    if(!id)return
    refresh()
    const timer=window.setInterval(refresh,30000)
    window.addEventListener('focus',refresh)
    return()=>{seq.current++;busy.current=false;window.clearInterval(timer);window.removeEventListener('focus',refresh)}
  },[id,refresh])
  // Re-check at the next expiry as well as when the page gains focus.
  useEffect(()=>{
    if(!state)return
    const expiries=state.map(r=>Date.parse(r.expires_at)).filter(n=>Number.isFinite(n)&&n>Date.now())
    if(!expiries.length)return
    const delay=Math.min(2147483000,Math.max(1000,Math.min(...expiries)-Date.now()+300))
    const timer=window.setTimeout(refresh,delay)
    return()=>window.clearTimeout(timer)
  },[state,refresh])

  if(!id)return children([])
  const full=state?.find(r=>r.feature==='full')
  async function signOut(){
    setSigningOut(true)
    try{const {error}=await supabase.auth.signOut();if(error)throw error}
    catch{setError('Could not sign out. Try again.');setSigningOut(false)}
  }
  if(!state||full)return <main className="dm-account-gate">
    <div className="panel dm-account-gate-card">
      <div className="logo">ExO<span>PITWALL</span></div>
      <h1>{full?'Account suspended':error?'Account status unavailable':'Checking account access…'}</h1>
      {full?<><p>Your online ExOPITWALL account is currently suspended. Your saved records have not been deleted.</p><dl><dt>Reason</dt><dd>{full.reason}</dd><dt>Expires</dt><dd>{restrictionExpiry(full.expires_at)}</dd></dl><p>Contact Pitwall staff in Discord if you wish to discuss this decision.</p><MemberWarnings restrictions={state.filter(r=>r.feature!=='full')} showRestrictions={state.some(r=>r.feature!=='full')}/></>:<p>{!error?'Please wait while we check your account.':error}</p>}
      {full&&error&&<p className="dm-error" role="alert">{error}</p>}
      <div className="dm-actions"><button type="button" className="secondary-button" onClick={refresh}>Check again</button><button type="button" className="secondary-button" onClick={signOut} disabled={signingOut}>{signingOut?'Signing out…':'Sign out'}</button></div>
    </div>
  </main>
  return <>{state.length>0&&<div className="dm-restriction-notice" role="status"><strong>Active account restrictions</strong><ul>{state.map((r,i)=><li key={r.feature+i}>{restrictionLabels[r.feature]} — {r.reason} · {restrictionExpiry(r.expires_at)}</li>)}</ul></div>}<WarningNotice/>{children(state)}</>
}
