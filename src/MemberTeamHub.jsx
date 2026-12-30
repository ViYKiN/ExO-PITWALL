// SPDX-License-Identifier: GPL-3.0-only
import {simulatorPreferenceOptions,platformOptions,validPreferenceEdit,canSelectSimulator,canSelectPlatform} from './simulatorAvailability.js'
import {useEffect,useRef,useState} from 'react'
import {supabase} from './supabase'
import {openMemberAccount} from './MemberDirectory'
import PublicDriverLaps from './PublicDriverLaps'
import {TeamLogo,LogoControls,LogoReportForm} from './TeamLogo'
import {TeamInviteLinks,PendingTeamInvite} from './TeamInviteLinks'
import {TEAM_TABS,tabStorage,readChoice,saveChoice} from './teamNavigation'
import {hasPromotion,validateTeam,PROMOTION_MESSAGE} from './contentPolicy.js'
import './MemberAccess.css'
import './TeamHub.css'
import TeamCapacity from './TeamCapacity.jsx'
import {teamCapacityView} from './teamCapacity.js'
import {selectedTeam,teamMembershipLabel} from './teamLabels.js'

const empty={name:'',tag:'',about:'',recruitment:'applications',require_public_laps:false,platforms:[],simulators:[]}
const modes={applications:'Applications open',invite_only:'Invite only',closed:'Recruitment closed'}
const platforms=['PS5','Xbox','PC'],simulators=['Assetto Corsa Competizione','Gran Turismo 7','Le Mans Ultimate','iRacing']
const titles={owner:'Owner',manager:'Manager',driver:'Driver'}
const detailTabs=['Overview','Drivers','Recruitment','Settings']
const approvedErrors=new Set([
 PROMOTION_MESSAGE,'Registered member access required.','Save your member driver profile first.',
 'Leave your current team before joining another.','That team name, abbreviation or membership is already in use.',
 'Invalid team details.','Team management permission required.','Team no longer available.',
 'This team is not accepting applications.','Recruitment is closed.','This team requires at least one publicly shared eligible lap.','Invalid application details.','Pending request limit reached.','Driver not available.',
 'Driver is already in a team.','Request no longer available.','Request permission required.',
 'Team driver limit reached.','Only the owner can remove managers.','Only the team owner can change roles.',
 'Invalid driver role.','Owners must transfer ownership or disband the team.','Only the team owner can disband the team.'
])
const msg=e=>approvedErrors.has(e?.message)?e.message:'Could not complete the team request. Refresh and try again.'
async function rpc(name,args={}){
 const {data,error}=await supabase.rpc(name,args)
 if(error)throw error
 return data
}
const safeText=v=>typeof v==='string'&&!hasPromotion(v)?v:'Unavailable'
const driverName=v=>safeText(v)||'Unavailable driver'
function Button({children,variant='secondary',...props}){return <button type="button" className={variant==='primary'?'primary-button':variant==='delete'?'delete-button':'secondary-button'} {...props}>{children}</button>}
function Panel({title,children}){return <section className="panel v5-panel team-panel"><h2>{title}</h2>{children}</section>}
function Badge({tag}){return <span className="team-badge" aria-label="Team emblem">{safeText(tag).slice(0,16)}</span>}
function TeamForm({initial=empty,onSave,busy,label}){
 const [f,F]=useState({...empty,...initial}),[error,E]=useState('')
 function change(k,v){F(old=>({...old,[k]:v}));E('')}
 function submit(e){
  e.preventDefault();if(busy)return
  const issue=validateTeam(f);if(issue){E(issue);return}
  if(!validPreferenceEdit(f.platforms,initial.platforms,canSelectPlatform)||!validPreferenceEdit(f.simulators,initial.simulators,canSelectSimulator)){E('This simulator or platform is coming soon.');return}
  onSave({p_name:f.name.trim(),p_tag:f.tag.trim().toUpperCase(),p_about:f.about.trim(),p_recruitment:f.recruitment,p_require_public_laps:f.require_public_laps,p_platforms:f.platforms,p_simulators:f.simulators})
 }
 return <form className="ma-team-form" onSubmit={submit}>
  <div className="v5-grid"><label className="v5-field"><span>Team name</span><input disabled={busy} required minLength={2} maxLength={80} value={f.name} onChange={e=>change('name',e.target.value)}/></label>
  <label className="v5-field"><span>Abbreviation</span><input disabled={busy} required minLength={2} maxLength={16} pattern="[A-Za-z0-9]+" value={f.tag} onChange={e=>change('tag',e.target.value.toUpperCase())}/></label></div>
  {initial===empty&&<div className="team-header"><Badge tag={f.tag||'TEAM'}/><small>Upload your team profile picture after creating the team.</small></div>}
  <label className="v5-field"><span>About the team</span><textarea disabled={busy} maxLength={500} value={f.about} onChange={e=>change('about',e.target.value)} placeholder="Describe your racing focus and team expectations"/></label>
  <label className="v5-field"><span>Recruitment</span><select disabled={busy} value={f.recruitment} onChange={e=>change('recruitment',e.target.value)}>{Object.entries(modes).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
  <label className="team-check"><input type="checkbox" checked={f.require_public_laps} disabled={busy} onChange={e=>change('require_public_laps',e.target.checked)}/> Require publicly shared lap times</label>
  <small>Drivers must have at least one eligible public lap when applying and joining. This includes invitations.</small>
  {[[platformOptions(f.platforms.includes('PC')?'PC':''),'platforms','Preferred platforms'],[simulatorPreferenceOptions(f.simulators,initial.platforms?.includes('PC')),'simulators','Preferred simulators']].map(([choices,key,label])=><fieldset className="team-options" key={key}><legend>{label}</legend>{choices.map(({value:v,label:text,disabled})=><label key={v}><input type="checkbox" disabled={busy||disabled} checked={f[key].includes(v)} onChange={e=>change(key,e.target.checked?[...f[key],v]:f[key].filter(x=>x!==v))}/>{text}</label>)}</fieldset>)}
  <p className="ma-team-note">{PROMOTION_MESSAGE} Recruit drivers using invitations or applications here.</p>
  {error&&<p className="account-error" role="alert">{error}</p>}
  <button type="submit" className="primary-button" disabled={busy}>{label}</button>
 </form>
}
function InvitePicker({teamId,act,busy,excluded=[]}){
 const [input,I]=useState(''),[search,S]=useState(''),[page,P]=useState(1),[data,D]=useState(null),[error,E]=useState('')
 useEffect(()=>{let alive=true;D(null);E('');rpc('list_member_driver_profiles_v2',{p_search:search,p_page:page,p_following_only:false}).then(v=>{if(alive)D(v)}).catch(()=>{if(alive)E('Could not load drivers.')});return()=>{alive=false}},[search,page])
 return <div className="v5-inset team-invite"><h3>Invite a driver</h3>
  <form className="team-search" onSubmit={e=>{e.preventDefault();P(1);S(input.trim())}}><label className="v5-field"><span>Search member profiles</span><input maxLength={100} value={input} onChange={e=>I(e.target.value)}/></label><button className="secondary-button" type="submit">Search</button></form>
  {error?<p role="alert" className="account-error">{error}</p>:!data?<p>Loading drivers…</p>:<>
   {!(data.profiles||[]).some(p=>!excluded.includes(p.public_id))&&<p>No eligible drivers on this page.</p>}
   {(data.profiles||[]).filter(p=>!excluded.includes(p.public_id)).map(p=><div key={p.public_id} className="team-row"><span>{driverName(p.display_name)}</span><Button disabled={busy} onClick={()=>act('invite',{p_team:teamId,p_driver:p.public_id})}>Invite</Button></div>)}
   <div className="ma-team-actions"><Button disabled={data.page<=1} onClick={()=>P(data.page-1)}>Previous</Button><span>Page {data.page}</span><Button disabled={data.page*data.pageSize>=data.total} onClick={()=>P(data.page+1)}>Next</Button></div>
  </>}
 </div>
}
function DriverProfile({publicId,compact=false}){
 const [profile,P]=useState(null),[picture,I]=useState(null),[error,E]=useState(false)
 useEffect(()=>{let alive=true;Promise.all([rpc('get_member_driver_profile_v2',{p_public_id:publicId}),rpc('get_member_profile_pictures',{p_ids:[publicId]})]).then(([p,i])=>{if(alive){P(p);I(i?.[publicId]);E(!p)}}).catch(()=>{if(alive)E(true)});return()=>{alive=false}},[publicId])
 if(error)return <p>Driver profile unavailable.</p>
 if(!profile)return <p>Loading driver profile…</p>
 let nation=profile.nationality||'Not specified'
 try{nation=({'GB-ENG':'England','GB-SCT':'Scotland','GB-WLS':'Wales','GB-NIR':'Northern Ireland'})[nation]||new Intl.DisplayNames(['en'],{type:'region'}).of(nation)}catch{}
 return <div className="v5-inset"><div className="team-header"><span className="team-badge">{picture?.image?<img src={'data:image/jpeg;base64,'+picture.image} alt="Driver profile picture"/>:driverName(profile.display_name).slice(0,2).toUpperCase()}</span><div><strong>{driverName(profile.display_name)}</strong><p>{nation} · {profile.platforms?.join(' · ')||'No platform specified'}</p><p>{profile.primary_simulator||'No primary simulator specified'}</p><small>Pace classification: Not rated (independent benchmarks pending)</small></div></div><PublicDriverLaps key={publicId} publicId={publicId} compact={compact}/></div>
}
function ApplicationForm({state,act,busy,team,onCancel}){
 const [experience,X]=useState('Intermediate'),[format,F]=useState('Both'),[message,M]=useState(''),[error,E]=useState('')
 return <form className="ma-team-form v5-inset" onSubmit={e=>{e.preventDefault();if(hasPromotion(message)){E(PROMOTION_MESSAGE);return}act('apply',{p_team:team.id,p_experience:experience,p_format:format,p_message:message.trim()})}}>
 <h3>Apply to {safeText(team.name)}</h3>
 {state.profile&&<DriverProfile key={state.profile.public_id} publicId={state.profile.public_id} compact/>}
 <p>Team managers can review your member profile and publicly shared laps. Private lap records and journal entries remain private.</p>
 <div className="v5-grid"><label className="v5-field"><span>Racing experience</span><select value={experience} onChange={e=>X(e.target.value)}>{['Beginner','Intermediate','Experienced'].map(v=><option key={v}>{v}</option>)}</select></label><label className="v5-field"><span>Preferred race format</span><select value={format} onChange={e=>F(e.target.value)}>{['Sprint','Endurance','Both'].map(v=><option key={v}>{v}</option>)}</select></label></div>
 <label className="v5-field"><span>Why would you like to join? (optional)</span><textarea value={message} maxLength={500} onChange={e=>M(e.target.value)} placeholder="Tell the team a little about yourself"/></label>
 {error&&<p className="account-error" role="alert">{error}</p>}
 <div className="ma-team-actions"><button className="primary-button" disabled={busy}>Send application</button><Button disabled={busy} onClick={onCancel}>Cancel</Button></div>
 </form>
}
function TeamGraceCountdown({value,member=false}){
 const [elapsed,E]=useState(0)
 useEffect(()=>{const started=performance.now();const timer=setInterval(()=>E(performance.now()-started),1000);return()=>clearInterval(timer)},[value?.serverNow,value?.graceEndsAt])
 const remaining=Math.max(0,Date.parse(value?.graceEndsAt)-Date.parse(value?.serverNow)-elapsed)
 const days=Math.floor(remaining/86400000),hours=Math.floor(remaining%86400000/3600000),minutes=Math.floor(remaining%3600000/60000)
 return <p role="status" className="account-error">{member?'Membership':'Team'} grace period: {days}d {hours}h {minutes}m remaining. {member?'Choose the team to retain. Access to the excess membership will be suspended after the deadline.':'New admissions are paused. The team will be suspended unless its owner renews PRO or transfers ownership to an eligible PRO member.'}</p>
}
function TeamDetails({id,state,act,busy,revision,onBack}){
 const [capacityNotice,CN]=useState(0)
 useEffect(()=>{if(!capacityNotice)return;const timer=setTimeout(()=>CN(0),5000);return()=>clearTimeout(timer)},[capacityNotice])
 const [team,T]=useState(null),[error,E]=useState(''),[editing,Q]=useState(false),[invite,V]=useState(false),[apply,A]=useState(false),[inspect,J]=useState(null),[logo,G]=useState(null),[section,H]=useState(()=>readChoice(tabStorage(),'exo-team-detail-v1:'+id,detailTabs,'Overview')),[reportOpen,RO]=useState(false)
 useEffect(()=>{let alive=true;T(null);G(null);E('');Q(false);V(false);A(false);J(null);RO(false);Promise.all([rpc('exo_team_detail',{p_team:id}),rpc('exo_team_logos_for',{p_ids:[id]})]).then(([v,logos])=>{if(alive){T(v);G(logos?.[id]);if(!v)E('Team no longer available.')}}).catch(e=>{if(alive)E(msg(e))});return()=>{alive=false}},[id,revision])
 useEffect(()=>{let alive=true,sequence=0;const refresh=()=>{const call=++sequence;rpc('exo_team_detail',{p_team:id}).then(v=>{if(alive&&call===sequence&&v)T(old=>old?{...old,capacity:v.capacity,status:v.status,members:v.members,requests:v.requests}:old)}).catch(()=>{})};const timer=window.setInterval(refresh,60000);return()=>{alive=false;window.clearInterval(timer)}},[id,revision])
 const tabs=team?detailTabs.filter(v=>v==='Overview'||v==='Drivers'||v==='Recruitment'&&['owner','manager'].includes(team.myRole)||v==='Settings'&&!!team.myRole):['Overview','Drivers']
 const active=tabs.includes(section)?section:'Overview'
 useEffect(()=>{if(team)saveChoice(tabStorage(),'exo-team-detail-v1:'+id,active)},[team,id,active])
 if(!team)return <Panel title="Team profile">{onBack&&<Button onClick={onBack}>Back to teams</Button>}<p role={error?'alert':'status'}>{error||'Loading team…'}</p></Panel>
 const owner=team.myRole==='owner',manager=owner||team.myRole==='manager',memberships=state.memberships||[state.membership].filter(Boolean),membership=memberships.find(m=>m.teamId===id),canJoin=memberships.length<(state.memberLimit||1)
 const full=teamCapacityView(team.capacity)?.full===true
 const call=(action,args={},confirmText)=>{if(!confirmText||window.confirm(confirmText))act(action,{p_team:id,...args})}
 const requestAction=(action,r)=>call(action,{p_request:r.id})
 if(team.status==='suspended'||team.status==='member_suspended')return <section className="panel team-panel"><h2>{safeText(team.name)}</h2><p role="status" className="account-error">{team.status==='member_suspended'?'Your access to this excess team membership is suspended. The team remains active for its other members.':'Team access is suspended. Existing data is preserved. A confirmed PRO renewal or transfer to an eligible PRO owner can restore the team.'}</p>{owner?<><h3>Transfer to an eligible PRO member</h3>{team.members.filter(m=>!m.mine&&m.publicId).map(m=><div className="v5-item team-row" key={m.publicId}><strong>{driverName(m.name)}</strong><Button disabled={busy} onClick={()=>call('transfer',{p_driver:m.publicId},'Transfer ownership to this eligible PRO member?')}>Transfer ownership</Button></div>)}<Button variant="delete" disabled={busy} onClick={()=>call('disband',{},'Permanently disband this team?')}>Disband team</Button></>:membership&&<Button disabled={busy} onClick={()=>call('leave',{},'Leave this suspended membership?')}>Leave team</Button>}</section>
 return <div className="team-profile-workspace">
  <section className="panel v5-panel team-panel team-profile-shell">
   {onBack&&<div className="team-back"><Button onClick={onBack}>Back to teams</Button></div>}
   <div className="team-profile-hero">
    <div className="team-profile-logo">
     <TeamLogo tag={safeText(team.tag)} logo={logo}/>
     {active==='Overview'&&logo?.mine===false&&<button type="button" className="team-report-link" aria-expanded={reportOpen} onClick={()=>RO(v=>!v)}>{reportOpen?'Cancel report':'Report logo'}</button>}
    </div>
    <div className="team-profile-heading">
     <h2>{safeText(team.name)}</h2>
     <p className="team-profile-tag">{safeText(team.tag)} <span aria-hidden="true">·</span> {team.members.length} {team.members.length===1?'driver':'drivers'}</p>
     <div className="team-profile-status"><span className={'team-status-chip '+(team.recruitment==='applications'?'team-status-open':'')}>{modes[team.recruitment]}</span>{team.myRole&&<span className="team-status-chip">{titles[team.myRole]}</span>}</div>
    </div>
   </div>
   <nav className="team-profile-tabs v5-tabs" aria-label="Team profile sections">
    {tabs.map(v=><button key={v} type="button" className={active===v?'active':''} aria-pressed={active===v} disabled={busy} onClick={()=>{H(v);J(null);RO(false);Q(false);V(false)}}>{v}{v==='Recruitment'&&team.requests.some(r=>r.kind==='application')?' ('+team.requests.filter(r=>r.kind==='application').length+')':''}</button>)}
   </nav>
   {active==='Overview'&&<div className="team-profile-content">
    {reportOpen&&logo?.mine===false&&<LogoReportForm key={logo.revision} team={id} logo={logo} onCancel={()=>RO(false)}/>}
    <div className="team-profile-about"><h3>About the team</h3><p className="team-about">{team.about?safeText(team.about):'No team description yet.'}</p></div>
    <dl className="team-profile-meta">
     <div><dt>Platforms</dt><dd>{team.platforms?.join(' · ')||'All platforms'}</dd></div>
     <div><dt>Recruitment</dt><dd>{modes[team.recruitment]}</dd></div>
     <div><dt>Simulators</dt><dd>{team.simulators?.join(' · ')||'All simulators'}</dd></div>
     <div><dt>Public lap times</dt><dd>{team.require_public_laps?'Required to join':'Not required'}</dd></div>
    </dl>
    <TeamCapacity value={team.capacity}/>{team.status==='grace'&&<TeamGraceCountdown value={team.capacity}/>}
    <div className="team-profile-join">
   {!membership&&canJoin&&state.published&&!team.myRequest&&team.recruitment==='applications'&&<Button variant="primary" disabled={busy||full||team.status==='grace'||team.require_public_laps&&!state.hasPublicLaps} onClick={()=>A(true)}>Apply to team</Button>}
   {!membership&&team.require_public_laps&&!state.hasPublicLaps&&<p>Enable leaderboard sharing and publish at least one eligible lap to join this team.</p>}
   {apply&&!full&&team.status!=='grace'&&canJoin&&!membership&&!team.myRequest&&(!team.require_public_laps||state.hasPublicLaps)&&<ApplicationForm state={state} act={act} busy={busy} team={team} onCancel={()=>A(false)}/>}
   {!membership&&team.myRequest&&<div className="ma-team-actions"><span>{team.myRequest.kind==='application'?'Application pending':'You have an invitation'}</span>
    {team.myRequest.kind==='application'?<Button disabled={busy} onClick={()=>requestAction('cancel_request',team.myRequest)}>Withdraw application</Button>:<><Button variant="primary" disabled={busy||full||team.require_public_laps&&!state.hasPublicLaps} onClick={()=>requestAction('accept_request',team.myRequest)}>Accept invitation</Button><Button disabled={busy} onClick={()=>requestAction('decline_request',team.myRequest)}>Decline</Button></>}
   </div>}
   {!membership&&!state.published&&<p>Save your member driver profile before applying or accepting invitations.</p>}
   {!membership&&!canJoin&&<p>Your membership limit is reached. BASIC allows one team; PRO allows two.</p>}

    </div>
   </div>}
   {active==='Drivers'&&<div className="team-profile-content"><div className="team-section-heading"><h3>Drivers</h3><span>{team.members.length} {team.members.length===1?'driver':'drivers'}</span></div>
   {team.members.map((m,i)=><article className="v5-item team-row" key={m.publicId||i}><div><strong>{driverName(m.name)}{m.mine?' (you)':''}</strong><p>{titles[m.role]}</p>{m.publicId&&<Button onClick={()=>J(inspect===m.publicId?null:m.publicId)}>{inspect===m.publicId?'Close profile':'View driver profile'}</Button>}{inspect===m.publicId&&<DriverProfile key={m.publicId} publicId={m.publicId}/>}</div>
    {manager&&!m.mine&&m.role!=='owner'&&m.publicId&&<div className="ma-team-actions">
     {owner&&<><Button disabled={busy} onClick={()=>call('set_role',{p_driver:m.publicId,p_role:m.role==='manager'?'driver':'manager'},'Change this driver’s team role?')}>{m.role==='manager'?'Make driver':'Make manager'}</Button>
      </>}
     {(owner||m.role==='driver')&&<Button variant="delete" disabled={busy} onClick={()=>call('remove',{p_driver:m.publicId},'Remove this driver from the team?')}>Remove</Button>}
    </div>}
   </article>)}
   </div>}
   {active==='Recruitment'&&manager&&<div className="team-profile-content">
    <div className="team-section-heading"><h3>Recruitment</h3><span className="team-status-chip">{team.status==='grace'?'Admissions paused':modes[team.recruitment]}</span></div>
    <TeamCapacity value={team.capacity}/>
    <section className="team-management-card"><div className="team-section-heading"><h3>Applications and sent invitations</h3><Button disabled={busy||team.recruitment==='closed'||team.status==='grace'} onClick={()=>full?CN(Date.now()):V(x=>!x)}>{invite?'Close driver search':'Invite driver'}</Button></div>
    {capacityNotice>0&&full&&<p className="account-error" role="alert"><strong>Team capacity reached.</strong> Free up a space before inviting another driver.</p>}{invite&&!full&&<InvitePicker teamId={id} act={act} busy={busy} excluded={[...team.members,...team.requests].map(m=>m.publicId)}/>}
   {!team.requests.length&&<p>No pending requests.</p>}
   {team.requests.map(r=><div key={r.id} className="team-row v5-item"><div><strong>{driverName(r.name)}</strong><p>{r.kind==='application'?'Application':'Invitation sent'}</p>{r.kind==='application'&&<><p>{r.experience} · {r.format}</p>{r.message&&<p className="team-about">{safeText(r.message)}</p>}<small>{r.hasPublicLaps?'Public laps available':'No publicly shared eligible laps'}</small></>}{r.publicId&&<div><Button onClick={()=>J(inspect===r.publicId?null:r.publicId)}>{inspect===r.publicId?'Close profile':'View driver profile & lap times'}</Button>{inspect===r.publicId&&<DriverProfile key={r.publicId} publicId={r.publicId}/>}</div>}</div><div className="ma-team-actions">
    {r.kind==='application'?<><Button variant="primary" disabled={busy||full||team.require_public_laps&&!r.hasPublicLaps} onClick={()=>requestAction('accept_request',r)}>Accept</Button><Button disabled={busy} onClick={()=>requestAction('decline_request',r)}>Decline</Button></>:<Button disabled={busy} onClick={()=>requestAction('cancel_request',r)}>Cancel invitation</Button>}
   </div></div>)}
    </section>
    <TeamInviteLinks key={id} teamId={id} closed={team.recruitment==='closed'||team.status==='grace'} full={full}/>
   </div>}
   {active==='Settings'&&team.myRole&&<div className="team-profile-content">
    {manager&&<><section className="team-management-card"><div className="team-section-heading"><h3>Team details</h3><Button disabled={busy} onClick={()=>Q(x=>!x)}>{editing?'Cancel editing':'Edit team'}</Button></div>
    {editing?<TeamForm initial={team} busy={busy} label="Save team details" onSave={args=>call('update',args)}/>:<p className="team-muted">Manage the team name, abbreviation, description, recruitment and racing preferences.</p>}</section>
    <LogoControls team={id} logo={logo} manager={manager} onChange={()=>rpc('exo_team_logos_for',{p_ids:[id]}).then(v=>G(v?.[id])).catch(()=>G(null))}/>
    </>}
    {owner&&<section className="team-management-card"><h3>Ownership</h3><p className="team-muted">Transfer ownership to an existing team driver. You will become a manager.</p>
     {team.members.filter(m=>!m.mine&&m.role!=='owner'&&m.publicId).map(m=><div className="v5-item team-row" key={m.publicId}><strong>{driverName(m.name)}</strong><Button disabled={busy} onClick={()=>call('transfer',{p_driver:m.publicId},'Transfer team ownership to this driver? You will become a manager.')}>Transfer ownership</Button></div>)}
     {team.members.length===1&&<p className="team-muted">No other drivers are available to transfer ownership to.</p>}
    </section>}
    <section className="team-management-card team-danger-zone"><h3>Team membership</h3>
   {owner?<><p>Transfer ownership before leaving, or disband the team. Disbanding removes all team memberships and pending requests.</p><Button variant="delete" disabled={busy} onClick={()=>call('disband',{},'Permanently disband this team and remove all memberships and pending requests?')}>Disband team</Button></>:<Button variant="delete" disabled={busy} onClick={()=>call('leave',{},'Leave this team?')}>Leave team</Button>}
    </section>
   </div>}
  </section>
 </div>
}

function Directory({revision,select}){
 const [platform,PF]=useState(''),[simulator,SF]=useState(''),[logos,G]=useState({})
 const [input,I]=useState(''),[search,S]=useState(''),[page,P]=useState(1),[data,D]=useState(null),[error,E]=useState('')
 useEffect(()=>{let alive=true;D(null);E('');rpc('exo_team_list',{p_search:search,p_page:page,p_platform:platform,p_simulator:simulator}).then(async v=>{if(alive){D(v);G({})}const images=await rpc('exo_team_logos_for',{p_ids:v.teams.map(t=>t.id)});if(alive)G(images)}).catch(e=>{if(alive)E(msg(e))});return()=>{alive=false}},[search,page,revision,platform,simulator])
 return <Panel title="Find teams">
  <form className="team-search" onSubmit={e=>{e.preventDefault();P(1);S(input.trim())}}><label className="v5-field"><span>Search by name or abbreviation</span><input maxLength={100} value={input} onChange={e=>I(e.target.value)}/></label><button type="submit" className="secondary-button">Search</button></form>
  <div className="v5-grid"><label className="v5-field"><span>Platform</span><select value={platform} onChange={e=>{PF(e.target.value);P(1)}}><option value="">All platforms</option>{platforms.map(v=><option key={v}>{v}</option>)}</select></label><label className="v5-field"><span>Simulator</span><select value={simulator} onChange={e=>{SF(e.target.value);P(1)}}><option value="">All simulators</option>{simulators.map(v=><option key={v}>{v}</option>)}</select></label></div>
  {error?<p className="account-error" role="alert">{error}</p>:!data?<p>Loading teams…</p>:<>
   {!data.teams.length&&<p>No matching teams.</p>}
   {data.teams.map(t=><article className="v5-item team-row" key={t.id}><div className="team-header"><TeamLogo tag={safeText(t.tag)} logo={logos[t.id]}/><div><strong>{safeText(t.name)}</strong><p>{modes[t.recruitment]} · {t.members} drivers</p><small>{t.require_public_laps?'Public laps required':''}</small></div></div><Button onClick={()=>select(t.id)}>View team</Button></article>)}
   <div className="ma-team-actions"><Button disabled={data.page<=1} onClick={()=>P(data.page-1)}>Previous</Button><span>Page {data.page}</span><Button disabled={data.page*data.pageSize>=data.total} onClick={()=>P(data.page+1)}>Next</Button></div>
  </>}
 </Panel>
}
export default function MemberTeamHub({userId,inviteToken,onDismissInvite}){return userId?<TeamHub key={userId} userId={userId} inviteToken={inviteToken} onDismissInvite={onDismissInvite}/>:null}
function TeamHub({userId,inviteToken,onDismissInvite}){
 const [tab,T]=useState(()=>readChoice(tabStorage(),'exo-team-tab-v1',TEAM_TABS,'My Team')),[state,S]=useState(null),[revision,R]=useState(0),[selected,D]=useState(null),[managed,M]=useState(null),[busy,B]=useState(false),[error,E]=useState(''),[notice,N]=useState(''),[loadError,L]=useState('')
 const lock=useRef(false),mounted=useRef(false),manualRefresh=useRef(false)
 useEffect(()=>saveChoice(tabStorage(),'exo-team-tab-v1',tab),[tab])
 useEffect(()=>{mounted.current=true;const refresh=()=>R(n=>n+1);window.addEventListener('exo-member-profile-saved',refresh);return()=>{mounted.current=false;window.removeEventListener('exo-member-profile-saved',refresh);}},[])
 useEffect(()=>{const timer=window.setInterval(()=>R(n=>n+1),60000);return()=>window.clearInterval(timer)},[])
 useEffect(()=>{let alive=true;L('');rpc('exo_team_state').then(v=>{if(alive){S(v);if(manualRefresh.current){N('Teams refreshed.');manualRefresh.current=false}}}).catch(()=>{if(alive){S(null);L('Could not load online teams. Check your connection; the shared team database migration must also be installed.')}});return()=>{alive=false}},[revision,userId])
 async function act(action,args={}){
  if(lock.current)return;lock.current=true;B(true);E('');N('')
  try{
   const result=await rpc('exo_team_action',{p_action:action,...args})
   if(!result?.ok)throw Error()
   if(!mounted.current)return
   if(['create','leave','disband','accept_request'].includes(action)){T('My Team');D(null);M(['leave','disband'].includes(action)?null:result.teamId)}
   N('Team updated.');R(n=>n+1)
  }catch(e){if(mounted.current)E(msg(e))}
  finally{lock.current=false;if(mounted.current)B(false)}
 }
 const memberships=state?.memberships||[state?.membership].filter(Boolean),owned=memberships.filter(m=>m.role==='owner'),memberLimit=state?.memberLimit||1
 const managedTeam=selectedTeam(memberships,managed)
 return <div aria-busy={busy}>
  {inviteToken&&state&&<PendingTeamInvite key={inviteToken} token={inviteToken} state={state} revision={revision} onDismiss={onDismissInvite} openProfile={()=>openMemberAccount('profile')} onJoined={()=>{onDismissInvite();T('My Team');D(null);N('Team invitation accepted.');R(v=>v+1)}}/>}
  <div className="v5-tabs team-tabbar">{TEAM_TABS.map(t=><button type="button" key={t} className={tab===t?'active':''} aria-pressed={tab===t} disabled={busy} onClick={()=>{T(t);D(null);E('');N('')}}>{t}{t==='My Team'&&state?.incomingCount>0?' ('+state.incomingCount+')':t==='Invitations & Applications'&&state?.requests?.some(r=>r.kind==='invitation')?' ('+state.requests.filter(r=>r.kind==='invitation').length+')':''}</button>)}</div>
  <Button disabled={busy||!state} onClick={()=>{manualRefresh.current=true;N('Refreshing teams…');R(n=>n+1)}}>Refresh teams</Button>
  {notice&&<p className="account-success" role="status">{notice}</p>}{error&&<p className="account-error" role="alert">{error}</p>}
  {loadError?<Panel title="Team Hub"><p role="alert">{loadError}</p><Button onClick={()=>R(n=>n+1)}>Retry</Button></Panel>:!state?<Panel title="Team Hub"><p>Loading your team…</p></Panel>:<>
   {tab==='My Team'&&<><Panel title="Manage Teams">{state.memberLimit==null&&<p role="status">Team limits are unavailable until the pending Team Hub database migration is installed.</p>}<p>{memberships.length} of {memberLimit} team memberships. Ownership counts toward this limit.</p>{memberships.some(m=>!m.name||!m.tag)&&<p role="status">Team names or tags are unavailable. The pending Team Hub database migration may be required. Refresh after it is installed.</p>}{memberships.length>0&&<label className="v5-field"><span>Select team</span><select value={managedTeam?.teamId||''} onChange={e=>M(e.target.value)}>{[...owned,...memberships.filter(m=>m.role!=='owner')].map(m=><option key={m.teamId} value={m.teamId}>{teamMembershipLabel(m)}</option>)}</select></label>}{memberships.length>1&&memberLimit===1&&memberships[0]?.status?.status==='grace'&&<TeamGraceCountdown value={memberships[0].status} member/>}{memberships.length>1&&memberLimit===1&&memberships.map(m=><div key={m.teamId} className="v5-item team-row"><span>{teamMembershipLabel(m)}</span><Button disabled={busy||m.status?.status!=='grace'||m.role!=='owner'&&owned.length>0} onClick={async()=>{B(true);E('');try{await rpc('exo_team_choose_basic_membership',{p_team:m.teamId});N('BASIC membership selected.');R(v=>v+1)}catch(e){E(msg(e))}finally{B(false)}}}>Retain this team</Button></div>)}</Panel>{memberships.length<memberLimit&&<details className="panel hardware-settings"><summary>{owned.length===1?'Create Second Team':'Create Team'}</summary>{state.published?<TeamForm busy={busy} label="Create team" onSave={args=>act('create',args)}/>:<><p>Save your member driver profile before creating a team.</p><Button variant="primary" onClick={()=>openMemberAccount('profile')}>Open driver profile</Button></>}</details>}{managedTeam&&<TeamDetails key={managedTeam.teamId} id={managedTeam.teamId} state={state} act={act} busy={busy} revision={revision}/>}</>}
   {tab==='Find Teams'&&(selected?<TeamDetails key={selected} id={selected} state={state} act={act} busy={busy} revision={revision} onBack={()=>D(null)}/>:<Directory revision={revision} select={D}/>)}
   {tab==='Invitations & Applications'&&<Panel title="Your invitations and applications">
    {!state.requests.length&&<p>No pending invitations or applications.</p>}
    {state.requests.map(r=><div className="team-row v5-item" key={r.id}><div><strong>{safeText(r.name)} ({safeText(r.tag)})</strong><p>{r.kind==='invitation'?'Invitation received':'Application pending'}</p>{teamCapacityView(r.capacity)?.full&&<p className="team-muted">Team full</p>}</div><div className="ma-team-actions">
     {r.kind==='invitation'?<><Button variant="primary" disabled={busy||!state.published||memberships.length>=memberLimit||teamCapacityView(r.capacity)?.full===true||r.capacity?.status!=='active'&&!!r.capacity?.status} onClick={()=>act('accept_request',{p_request:r.id})}>Accept</Button><Button disabled={busy} onClick={()=>act('decline_request',{p_request:r.id})}>Decline</Button></>:<Button disabled={busy} onClick={()=>act('cancel_request',{p_request:r.id})}>Withdraw</Button>}
    </div></div>)}
   {!!state.notices?.length&&<><h3>Recent decisions</h3>{state.notices.map(n=><div key={n.id} className="v5-item"><strong>{safeText(n.name)}</strong><p>{n.kind==='application'?'Application':'Invitation'} · {n.outcome}</p></div>)}</>}
   </Panel>}
  </>}
 </div>
}
