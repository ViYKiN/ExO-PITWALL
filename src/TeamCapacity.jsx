// SPDX-License-Identifier: GPL-3.0-only
import {teamCapacityView} from './teamCapacity.js'
export default function TeamCapacity({value}){
 const capacity=teamCapacityView(value)
 if(!capacity)return <section className="team-capacity"><h3>Team capacity</h3><p className="team-muted">Capacity unavailable. Refresh teams to check.</p></section>
 const {tier,limit,members,spaces,full,over,percent}=capacity
 return <section className={'team-capacity team-capacity-'+tier.toLowerCase()} aria-label="Team capacity">
  <div className="team-capacity-heading"><h3>Team capacity</h3><span className="team-capacity-tier">ExOPITWALL {tier}</span></div>
  <div className="team-capacity-count"><strong>{members} <span>/ {limit}</span></strong><span>{full?'Team full':spaces+' '+(spaces===1?'space':'spaces')+' available'}</span></div>
  <div className="team-capacity-track" role="progressbar" aria-label="Team capacity used" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(members,limit)} aria-valuetext={members+' of '+limit+' drivers'}><div style={{width:percent+'%'}}/></div>
  <p>Capacity determined by the team owner's membership.</p>
  {over?<p className="team-capacity-warning">Existing members can stay. New drivers cannot join until the team is below its allowance.</p>:full&&<p className="team-capacity-warning">This team has reached its membership allowance.</p>}
 </section>
}
