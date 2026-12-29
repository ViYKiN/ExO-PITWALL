// SPDX-License-Identifier: GPL-3.0-only
import {useDriverPro} from './ProAccess'
import './DriverProMembership.css'
export function DriverProBadge(){return <span className="driver-pro-badge" aria-label="ExOPITWALL PRO">PRO</span>}
const dateFormat=new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Europe/London',timeZoneName:'short'})
export default function DriverProMembership({userId,compact=false}){
 const access=useDriverPro(userId)
 return <DriverProStatusCard access={access} compact={compact}/>
}
export function DriverProStatusCard({access,compact=false,showUnconfirmed=false}){
 const {allowed,membership}=access
 const baseClass='driver-pro-membership'+(compact?' compact':'')
 if(!allowed){
  if(access.status==='standard')return <section className={baseClass+' basic'} aria-label="Your ExOPITWALL BASIC membership">
   <div className="driver-pro-membership-head"><div><strong className="driver-pro-plan-name">ExOPITWALL <span>BASIC</span></strong><p>Free membership</p></div><span className="driver-pro-state">ACTIVE</span></div>
  </section>
  if(!showUnconfirmed)return null
  return <div className="membership-status-message">
   {access.status==='checking'?<p>Checking membership…</p>:access.status==='error'?<><p>Could not confirm membership.</p><button type="button" className="secondary-button" onClick={access.refresh}>Try again</button></>:<p>Sign in to check your membership.</p>}
  </div>
 }
 // A missing status endpoint must never turn an old boolean grant into "lifetime".
 const confirmed=membership?.active===true
 return <section className={baseClass+(confirmed&&membership.expiringSoon?' expiring':'')} aria-label="Your ExOPITWALL PRO membership">
  <div className="driver-pro-membership-head"><div><strong className="driver-pro-plan-name">ExOPITWALL <span>PRO</span></strong><p>{confirmed?(membership.lifetime?'Lifetime premium membership':'Premium membership'):'Premium membership · dates unavailable'}</p></div><span className="driver-pro-state">{confirmed&&membership.expiringSoon?'EXPIRING SOON':'ACTIVE'}</span></div>
  {confirmed&&!membership.lifetime&&<div className="driver-pro-countdown"><small>Subscription time remaining</small><strong>{membership.duration}</strong><div className="driver-pro-progress" aria-hidden="true"><i style={{width:membership.progress+'%'}}/></div><small>Expires: {dateFormat.format(membership.expires)}</small></div>}
 </section>
}
