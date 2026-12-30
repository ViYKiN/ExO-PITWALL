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
import {TEAM_CAPACITY_LIMITS,TEAM_MEMBERSHIP_LIMITS,TEAM_OWNERSHIP_LIMITS} from './teamCapacity.js'

const comparisons=[
 ['Driver tools',[
  ['Personal bests and Driver Journal',true,true],
  ['Overall Pace Rating, explanation and public badge',true,true],
  ['Leaderboards and member driver profiles',true,true],
  ['Setup Garage and Hardware Garage',true,true],
  ['Standard race strategy',true,true],
  ['Circuit ratings, exact targets and strengths',false,true],
  ['Full benchmark directory and rating distribution',false,true],
  ['Compare saved setups side by side',false,true],
  ['Scripted ACC Race Coach and journal saving',false,true],
  ['Advanced race strategy, custom stints and fuel optimisation',false,true],
  ['Save and manage race strategies',false,true],
 ]],
 ['Team tools',[
  ['Create, join and manage a team',true,true],
  ['Maximum total team memberships',TEAM_MEMBERSHIP_LIMITS.BASIC,TEAM_MEMBERSHIP_LIMITS.PRO],
  ['Maximum teams owned',TEAM_OWNERSHIP_LIMITS.BASIC,TEAM_OWNERSHIP_LIMITS.PRO],
  ['Maximum team size as owner',TEAM_CAPACITY_LIMITS.BASIC,TEAM_CAPACITY_LIMITS.PRO],
  ['Team profile, recruitment and member lap times',true,true],
  ['Team events and endurance schedules',true,true],
  ['View completed race plans shared with your team',true,true],
  ['Build advanced race plans with your own PRO membership',false,true],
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
     <li>Overall Pace Rating &amp; leaderboards</li>
     <li>Setup &amp; Hardware Garage</li>
     <li>Standard race strategy</li>
     <li>Team Hub &amp; recruitment</li>
     <li>Belong to one team; own up to one team of {TEAM_CAPACITY_LIMITS.BASIC} drivers</li>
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
     <li>Belong to two teams; own up to two teams of {TEAM_CAPACITY_LIMITS.PRO} drivers each</li>
     <li>Advanced race strategy &amp; saved plans</li>
     <li>Circuit analysis &amp; full benchmarks</li>
     <li>Setup Comparison &amp; Race Coach</li>
     <li>Endurance &amp; team strategy tools</li>
    </ul>
    <div className="membership-plan-footer">{access.allowed?<span className="membership-current">✓ Your current membership</span>:<p className="membership-note">Purchasing is not available yet.</p>}</div>
   </section>
  </div>
  <section className="panel membership-comparison"><h2>Compare memberships</h2>
   <table><thead><tr><th scope="col">Feature</th><th scope="col">BASIC</th><th scope="col">PRO</th></tr></thead>
    {comparisons.map(([group,rows])=><MembershipRows key={group} group={group} rows={rows}/>)}
   </table>
  </section>
  <section className="panel membership-team"><h2>Teams and individual memberships</h2><p>BASIC drivers may belong to one team and own one team of up to five drivers, including the owner. PRO drivers may belong to two teams in total and own up to two teams of 50 drivers each. The owner’s current individual membership sets each team’s capacity; joining a PRO-owned team does not grant PRO. If an owner downgrades while over BASIC ownership or capacity limits, affected teams enter a seven-day grace period with admissions paused, then suspend until a confirmed PRO renewal or transfer to an eligible PRO owner. Excess regular memberships also have seven days to choose a team to retain; afterwards access to the excess membership is suspended without suspending its team. Personal records and individual subscriptions remain unaffected.</p></section>
  <SimulatorAvailability/>
 </div>
}
function MembershipRows({group,rows}){
 return <tbody><tr className="membership-group"><th colSpan={3} scope="rowgroup">{group}</th></tr>{rows.map(([feature,basic,pro])=><tr key={feature}><th scope="row">{feature}</th>{[basic,pro].map((included,i)=>typeof included==='number'?<td key={i} className="membership-capacity-number">{included}</td>:<td key={i} aria-label={included?'Included':'Not included'} className={included?'membership-included':'membership-excluded'}>{included?'✓':'🔒'}</td>)}</tr>)}</tbody>
}
