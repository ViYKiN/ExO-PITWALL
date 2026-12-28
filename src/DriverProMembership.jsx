// SPDX-License-Identifier: GPL-3.0-only
import {useDriverPro} from './ProAccess'
import './DriverProMembership.css'
export function DriverProBadge(){return <span className="driver-pro-badge">DRIVER PRO</span>}
const dateFormat=new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Europe/London',timeZoneName:'short'})
export default function DriverProMembership({userId,compact=false}){
 const {allowed,membership}=useDriverPro(userId)
 // A missing status endpoint must never turn an old boolean grant into "lifetime".
 if(!allowed||!membership?.active)return null
 return <section className={'driver-pro-membership'+(compact?' compact':'')+(membership.expiringSoon?' expiring':'')} aria-label="Your Driver PRO membership">
  <div className="driver-pro-membership-head"><div><DriverProBadge/><p>{membership.lifetime?'Lifetime PRO membership':'Membership active'}</p></div><span className="driver-pro-state">{membership.expiringSoon?'EXPIRING SOON':'ACTIVE'}</span></div>
  {!membership.lifetime&&<div className="driver-pro-countdown"><small>Subscription time remaining</small><strong>{membership.duration}</strong><div className="driver-pro-progress" aria-hidden="true"><i style={{width:membership.progress+'%'}}/></div><small>Expires: {dateFormat.format(membership.expires)}</small></div>}
 </section>
}
