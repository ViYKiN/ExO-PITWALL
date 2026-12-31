import {ThresholdManagement} from './ThresholdManagement'
import DriverManagement from './DriverManagement'
import TeamLogoReports from './TeamLogoReports'
import ProfilePictureReports from './ProfilePictureReports'
import RaceCoachAdmin from './RaceCoachAdmin'
import BetaAccessAdmin from './BetaAccessAdmin'
import {useEffect,useState} from 'react'
import {supabase} from './supabase'
import './AdminPanel.css'

// Only tools with an implemented permission check are registered here.
// Future admin categories can have different access rules for each tool.
const categories = [
  {
    name: 'Verification',
    tools: [
      {id:'thresholds', title:'Verification Thresholds', description:'Set the lap times that require video evidence.', icon:'⏱',
        allowed: staff => staff.allowed, render: staff => <ThresholdManagement staff={staff}/>}
    ],
  },
  {name:'Moderation',tools:[{id:'picture-reports',title:'Profile Picture Reports',description:'Review reported profile pictures and resolve violations.',icon:'⚑',allowed:staff=>staff.allowed,render:()=> <ProfilePictureReports/>},{id:'team-logo-reports',title:'Team Logo Reports',description:'Review reported team profile pictures.',icon:'⚑',allowed:staff=>staff.allowed,render:()=> <TeamLogoReports/>}]},
  {name:'Driver Management',tools:[
    {id:'drivers',title:'Driver Directory',description:'View driver profiles, verification history and manage restrictions.',icon:'♟',allowed:staff=>staff.allowed,render:()=> <DriverManagement initialTab="drivers"/>},
    {id:'driver-activity',title:'Staff Activity Log',description:'Review website restriction actions and reasons.',icon:'≡',allowed:staff=>staff.allowed,render:()=> <DriverManagement initialTab="activity"/>}
  ]},
  {name:'Race Coach',tools:[{id:'race-coach-review',title:'Race Coach Review',description:'Review private member reports and add sourced coaching answers.',icon:'◎',allowed:staff=>staff.allowed,render:()=> <RaceCoachAdmin/>}]},
  {name:'Friends Beta',tools:[{id:'beta-access',title:'Beta Invitations and PRO',description:'Invite testers and manage free temporary PRO access.',icon:'+',allowed:staff=>staff.canManageBeta,render:()=> <BetaAccessAdmin/>}]},
]

export default function AdminPanel({staff, selected, onSelect}) {
  const [canManageBeta,setCanManageBeta]=useState(false)
  useEffect(()=>{let active=true;supabase.functions.invoke('admin-drivers',{body:{action:'access'}}).then(({data,error})=>{if(active)setCanManageBeta(!error&&data?.canRestrict===true)}).catch(()=>{if(active)setCanManageBeta(false)});return()=>{active=false}},[staff.allowed])
  if (!staff.allowed) return <section className="panel admin-access">
    <h2>Staff access required</h2>
    <p>Sign in with a linked Discord account that has an authorised Pitwall staff role.</p>
    <button type="button" className="secondary-button" onClick={staff.refresh}>Check staff access</button>
  </section>

  const available = categories.map(category => ({
    ...category, tools:category.tools.filter(tool=>tool.allowed({...staff,canManageBeta}))
  })).filter(category=>category.tools.length)
  const tool = available.flatMap(category=>category.tools).find(item=>item.id===selected)

  function open(id) {
    onSelect(id)
    window.scrollTo(0,0)
  }

  if (tool) return <div className="admin-workspace">
    <nav className="admin-breadcrumb" aria-label="Admin navigation">
      <button type="button" onClick={()=>open(null)}>Admin Panel</button><span aria-hidden="true">›</span>
      <strong aria-current="page">{tool.title}</strong>
    </nav>
    {tool.render(staff)}
  </div>

  return <div className="admin-overview">
    {available.map(category=><section className="admin-category" key={category.name}>
      <h2>{category.name}</h2>
      <div className="admin-tools">
        {category.tools.map(item=><button key={item.id} type="button" className="admin-tool" onClick={()=>open(item.id)}>
          <span className="admin-tool-icon" aria-hidden="true">{item.icon}</span>
          <span className="admin-tool-copy"><strong>{item.title}</strong><small>{item.description}</small></span>
          <span className="admin-tool-arrow" aria-hidden="true">›</span>
        </button>)}
      </div>
    </section>)}
  </div>
}
