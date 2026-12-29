// SPDX-License-Identifier: GPL-3.0-only
import {useDriverPro} from './ProAccess'
import {DriverProStatusCard} from './DriverProMembership.jsx'
import {ACC,PC_PREVIEW,supportedSimulators} from './simulatorAvailability.js'
import accConsoleArt from './assets/simulators/acc-console.webp'
import accPcArt from './assets/simulators/acc-pc.webp'
import lmuArt from './assets/simulators/lmu.webp'
import iracingArt from './assets/simulators/iracing.webp'
import gt7Art from './assets/simulators/gt7.webp'
import './Membership.css'
import {TEAM_CAPACITY_LIMITS} from './teamCapacity.js'

const comparisons=[
 ['Driver tools',[
  ['Personal bests, driver journal and basic performance tracking',true,true],
  ['Leaderboards and member driver profiles',true,true],
  ['Setup Garage and Hardware Garage',true,true],
  ['Standard race strategy',true,true],
  ['Advanced performance analysis',false,true,true],
  ['Advanced race strategy, custom stints and fuel optimisation',false,true],
  ['Save and manage race strategies',false,true],
 ]],
 ['Team tools',[
  ['Create, join and manage a team',true,true],
  ['Maximum team size as owner',TEAM_CAPACITY_LIMITS.BASIC,TEAM_CAPACITY_LIMITS.PRO],
  ['Team profile, recruitment and member lap times',true,true],
  ['Basic team performance, events and endurance schedules',true,true,true],
  ['View completed race plans shared with your team',true,true,true],
  ['Build, edit and recalculate advanced race plans',false,true,true],
  ['Advanced team comparison and endurance planning',false,true,true],
  ['Share PRO strategies and setups with authorised teammates',false,true,true],
 ]],
]

// Presentation data only: availability and stored simulator IDs stay in simulatorAvailability.js.
const simulatorArtwork={
 [ACC]:{title:ACC,platform:'PS5 · Xbox Series X|S',image:accConsoleArt},
 [PC_PREVIEW]:{title:ACC,platform:'PC',image:accPcArt},
 'Le Mans Ultimate':{title:'Le Mans Ultimate',platform:'PC',image:lmuArt},
 iRacing:{title:'iRacing',platform:'PC',image:iracingArt},
 'Gran Turismo 7':{title:'Gran Turismo 7',platform:'PlayStation',image:gt7Art},
}
export function SimulatorAvailability({compact=false}){
 return <section className={'panel membership-simulators'+(compact?' compact':'')} aria-label="Simulator availability">
  <h2 className="membership-sim-heading">Supported simulators</h2>
  <div className="membership-sim-grid">{supportedSimulators.map(item=>{
   const art=simulatorArtwork[item.value]
   return <article key={item.value} className={'membership-sim'+(item.available?' available':'')}>
    <img className="membership-sim-art" src={art.image} alt="" width={item.available?978:363} height={item.available?384:255} loading="lazy" decoding="async"/>
    <div className="membership-sim-info">
     {item.available&&<span className="membership-sim-live"><span aria-hidden="true" className="membership-sim-check">✓</span> Available now</span>}
     <h3>{art.title}</h3>
     <p>{art.platform}</p>
     {!item.available&&<span className="membership-sim-soon">Coming soon</span>}
    </div>
   </article>
  })}</div>
 </section>
}
const openAccount=mode=>window.dispatchEvent(new CustomEvent('exo-open-member-account',{detail:{mode}}))
export default function Membership({userId,onBack,returnPage}){
 const access=useDriverPro(userId)
 return <div className="membership-page">
  {returnPage&&<button type="button" className="secondary-button membership-back" onClick={onBack}>← Back to {returnPage}</button>}
  <section className="panel membership-intro">
   <div><h2>Your ExOPITWALL membership</h2><p>Track your progress and race with your team for free. Unlock advanced tools with PRO.</p></div>
   <div className="membership-status" aria-live="polite">
    <DriverProStatusCard access={access} showUnconfirmed/>
   </div>
  </section>
  <div className="membership-plans">
   <section className="panel membership-plan membership-plan-basic">
    <h2>ExOPITWALL <span>BASIC</span></h2>
    <div className="membership-plan-price">FREE</div>
    <p>Essential racing tools and team participation without a subscription.</p>
    <ul className="membership-benefits">
     <li>Personal bests &amp; driver journal</li>
     <li>Setup &amp; Hardware Garage</li>
     <li>Standard race strategy</li>
     <li>Team Hub &amp; recruitment</li>
     <li>Own a team of up to {TEAM_CAPACITY_LIMITS.BASIC} drivers</li>
    </ul>
    <div className="membership-plan-footer">
     {access.status==='standard'?<span className="membership-current">✓ Your current membership</span>:<span className="membership-note">Free for every driver</span>}
     {access.status==='guest'&&<div className="membership-actions"><button type="button" className="primary-button" onClick={()=>openAccount('register')}>Create free account</button><button type="button" className="secondary-button" onClick={()=>openAccount('login')}>Sign in</button></div>}
    </div>
   </section>
   <section className="panel membership-plan membership-plan-pro">
    <h2>ExOPITWALL <span>PRO</span></h2>
    <div className="membership-plan-price">PREMIUM</div>
    <p>Advanced strategy and planning for your individual account.</p>
    <ul className="membership-benefits">
     <li>Everything in BASIC</li>
     <li>Own a team of up to {TEAM_CAPACITY_LIMITS.PRO} drivers</li>
     <li>Advanced race strategy &amp; saved plans</li>
     <li>Advanced performance analysis </li>
     <li>Endurance &amp; team strategy tools </li>
    </ul>
    <div className="membership-plan-footer">{access.allowed?<span className="membership-current">✓ Your current membership</span>:<p className="membership-note">Purchasing is not available yet.</p>}</div>
   </section>
  </div>
  <section className="panel membership-comparison"><h2>Compare memberships</h2>
   <table><thead><tr><th scope="col">Feature</th><th scope="col">BASIC</th><th scope="col">PRO</th></tr></thead>
    {comparisons.map(([group,rows])=><MembershipRows key={group} group={group} rows={rows}/>)}
   </table>
  </section>
  <section className="panel membership-team"><h2>One team. Individual memberships.</h2><p>Everyone can participate in a team for free. The owner’s membership sets the team size, including the owner. BASIC drivers can join PRO-owned teams without upgrading. BASIC members can view completed race plans shared with them. PRO members can use advanced tools to build and adapt their own plans. Joining a team or being invited by a PRO driver does not unlock PRO on another account.</p></section>
  <SimulatorAvailability/>
 </div>
}
function MembershipRows({group,rows}){
 return <tbody><tr className="membership-group"><th colSpan={3} scope="rowgroup">{group}</th></tr>{rows.map(([feature,basic,pro])=><tr key={feature}><th scope="row">{feature}</th>{[basic,pro].map((included,i)=>typeof included==='number'?<td key={i} className="membership-capacity-number">{included}</td>:<td key={i} aria-label={included?'Included':'Not included'} className={included?'membership-included':'membership-excluded'}>{included?'✓':'🔒'}</td>)}</tr>)}</tbody>
}
