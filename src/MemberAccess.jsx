import {useCallback,useEffect,useRef,useState} from 'react'
import {supabase} from './supabase'
import {openMemberAccount} from './MemberDirectory'
import './MemberAccess.css'

const descriptions={
 Leaderboards:'Compare your lap times, follow your rivals and see where you rank against other Pitwall drivers.',
 Drivers:'Explore driver profiles and meet the ExOPITWALL community.',
 'Team Hub':'Create, discover and manage racing teams.',
 'Lap Verification':'Submit eligible laps for verification and track your requests.',
}
export const accountRequiredPages=new Set(['Leaderboards','Drivers','Team Hub','Race Coach'])
export function useMemberAccess(userId){
 const [result,setResult]=useState({id:null,status:'checking'})
 const seq=useRef(0)
 const refresh=useCallback(async()=>{
  if(!userId)return
  const generation=++seq.current
  setResult(old=>old.id===userId&&old.status==='allowed'?old:{id:userId,status:'checking'})
  try{
   const {data,error}=await supabase.rpc('get_my_member_access')
   if(error||typeof data!=='boolean')throw Error()
   if(generation===seq.current)setResult({id:userId,status:data?'allowed':'denied'})
  }catch{if(generation===seq.current)setResult({id:userId,status:'error'})}
 },[userId])
 useEffect(()=>{
  if(!userId){seq.current++;return}
  refresh()
  window.addEventListener('focus',refresh)
  const timer=window.setInterval(refresh,60000)
  return()=>{seq.current++;window.removeEventListener('focus',refresh);window.clearInterval(timer)}
 },[userId,refresh])
 const status=!userId?'guest':result.id===userId?result.status:'checking'
 return {allowed:status==='allowed',status,refresh}
}
export function MemberAccessGate({feature,access,compact=false}){
 const {status,refresh}=access
 const loading=status==='checking'
 const failed=status==='error'
 const denied=status==='denied'
 const title=feature||'Member access'
 const action=()=>openMemberAccount('register')
 return <section className={'ma-gate '+(compact?'ma-compact':'panel')} aria-label={title+' member access'} aria-live="polite">
  <div className="ma-lock" aria-hidden="true">🔒</div>
  <div className="ma-copy">
   <h2>{title}</h2>
   {loading?<p>Checking your account access…</p>:failed?<p>We couldn't confirm your member access. Try again.</p>:denied?<p>Sign in with a registered account to access this feature.</p>:<>
    <p>{descriptions[title]||'This feature is available to registered members.'}</p>
    <strong>Available exclusively to registered, signed-in members.</strong>
   </>}
  </div>
  {failed?<div className="ma-actions"><button type="button" className="secondary-button" onClick={refresh}>Try again</button></div>:!loading&&!denied?<div className="ma-actions">
   <button type="button" className="ma-primary" onClick={action}>Create a free account</button>
   <button type="button" className="secondary-button" onClick={()=>openMemberAccount('login')}>Sign in</button>
  </div>:null}
 </section>
}
