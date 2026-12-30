// SPDX-License-Identifier: GPL-3.0-only
import {useCallback,useEffect,useRef,useState} from 'react'
import {supabase} from './supabase'
import {decodeProStatus,membershipView} from './driverProMembership.js'
import {MEMBERSHIP_PAGE,openMembership,proDestination} from './proNavigation.js'

export function useDriverPro(userId){
 const [result,S]=useState({id:null,status:'checking'})
 const seq=useRef(0)
 const [clock,C]=useState(()=>performance.now())
 const refresh=useCallback(async()=>{
  if(!userId)return
  const generation=++seq.current
  try{
   const {data,error}=await supabase.rpc('exo_my_driver_pro_status')
   if(error){
    // During staged installation the original boolean RPC remains authoritative.
    // Only fall back when the new endpoint is absent, not on permission/network errors.
    if(!['PGRST202','42883'].includes(error.code))throw error
    const old=await supabase.rpc('exo_my_driver_pro')
    if(old.error||typeof old.data!=='boolean')throw Error()
    if(generation===seq.current)S({id:userId,status:old.data?'allowed':'standard',membership:null})
   }else{
    const membership=decodeProStatus(data,performance.now())
    if(generation===seq.current){C(performance.now());S({id:userId,status:membership.active?'allowed':'standard',membership})}
   }
  }catch{if(generation===seq.current)S({id:userId,status:'error'})}
 },[userId])
 useEffect(()=>{
  if(!userId){seq.current++;return}
  refresh()
  window.addEventListener('focus',refresh)
  const timer=window.setInterval(refresh,60000)
  return()=>{seq.current++;window.removeEventListener('focus',refresh);window.clearInterval(timer)}
 },[userId,refresh])
 const membership=result.id===userId?result.membership:null
 useEffect(()=>{
  if(!membership?.active||membership.expires===null)return
  const tick=()=>C(performance.now())
  tick()
  const timer=window.setInterval(tick,1000)
  return()=>window.clearInterval(timer)
 },[membership])
 const view=membership?membershipView(membership,clock):null
 const status=!userId?'guest':result.id!==userId?'checking':result.status==='allowed'&&view&&!view.active?'standard':result.status
 return {allowed:status==='allowed',status,refresh,membership:view}
}
export function ProTabs({items,active,onChange,access,label='Race strategy views'}){
 return <div className="v5-tabs pro-tabs" role="group" aria-label={label}>
  {items.map(({name,pro})=><button type="button" key={name} aria-pressed={active===name} aria-label={pro&&!access.allowed?name+' PRO — locked, view membership':undefined} className={active===name?'active':''} onClick={()=>{const destination=proDestination({name,pro},access);if(destination===MEMBERSHIP_PAGE)openMembership();else onChange(destination)}}>
   {pro&&!access.allowed&&<span aria-hidden="true">🔒 </span>}{name}{pro&&<small className="pro-tab-label">PRO</small>}
  </button>)}
 </div>
}
export function ProGate({feature,access,onBack}){
 return <section className="panel v5-panel pro-gate" aria-live="polite">
  <div className="pro-lock" aria-hidden="true">🔒</div>
  <h2>{feature}</h2>
  {access.status==='checking'?<p>Checking PRO access…</p>:access.status==='error'?<><p>Could not confirm PRO access.</p><button className="secondary-button" onClick={access.refresh}>Try again</button></>:<>
   <p>This feature requires an active ExOPITWALL PRO membership.</p>
   <button type="button" className="secondary-button" onClick={openMembership}>View membership</button>
  </>}
  {onBack&&<button type="button" className="secondary-button" onClick={onBack}>Return to Standard</button>}
 </section>
}
