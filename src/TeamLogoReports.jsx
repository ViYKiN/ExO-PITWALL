import {useEffect,useState} from 'react'
import {supabase} from './supabase'
async function call(action,args={}){
 const {data,error}=await supabase.functions.invoke('admin-drivers',{body:{action,...args}})
 if(error||!data)throw Error('Could not complete the report request. Check the staff service and try again.')
 return data
}
export default function TeamLogoReports(){
 const [page,P]=useState(1),[list,L]=useState(null),[detail,D]=useState(null),[error,E]=useState(''),[reason,R]=useState(''),[busy,B]=useState(false),[revision,V]=useState(0)
 useEffect(()=>{let alive=true;L(null);call('team_logo_reports',{page}).then(v=>{if(alive)L(v.result)}).catch(e=>{if(alive)E(e.message)});return()=>{alive=false}},[page,revision])
 async function open(id){B(true);E('');try{D(await call('team_logo_report_detail',{reportId:id}));R('')}catch(e){E(e.message)}finally{B(false)}}
 async function decide(uphold){if(!window.confirm(uphold?'Uphold the report and remove the reported logo if still current?':'Dismiss this report?'))return;B(true);E('');try{await call('team_logo_report_decide',{reportId:detail.result.id,uphold,reason:reason.trim(),confirmed:true});D(null);V(v=>v+1)}catch(e){E(e.message)}finally{B(false)}}
 return <section className="panel v5-panel"><h2>Team logo reports</h2>{error&&<p role="alert" className="account-error">{error}</p>}
 {detail?<><button className="secondary-button" disabled={busy} onClick={()=>D(null)}>Back to reports</button><h3>{detail.result.team_name}</h3><img style={{width:192,maxWidth:'100%',borderRadius:8}} src={'data:image/jpeg;base64,'+detail.result.image} alt="Reported team logo"/><p>{detail.result.reason}</p>{detail.canManageTarget?<><label className="v5-field"><span>Decision reason</span><textarea value={reason} maxLength={500} onChange={e=>R(e.target.value)}/></label><div className="ma-team-actions"><button className="delete-button" disabled={busy||!reason.trim()} onClick={()=>decide(true)}>Uphold and remove</button><button className="secondary-button" disabled={busy||!reason.trim()} onClick={()=>decide(false)}>Dismiss</button></div></>:<p>Read-only report. An authorised Founder or Admin must decide.</p>}</>:list?<>{!list.reports.length&&<p>No pending team logo reports.</p>}{list.reports.map(r=><div key={r.id} className="v5-item team-row"><div><strong>{r.team_name}</strong><p>{r.reason}</p></div><button className="secondary-button" disabled={busy} onClick={()=>open(r.id)}>Review</button></div>)}<div className="ma-team-actions"><button className="secondary-button" disabled={page<=1||busy} onClick={()=>P(p=>p-1)}>Previous</button><button className="secondary-button" disabled={page*20>=list.total||busy} onClick={()=>P(p=>p+1)}>Next</button></div></>:<button className="secondary-button" onClick={()=>V(v=>v+1)}>Refresh reports</button>}
 </section>
}
