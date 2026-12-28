import {useEffect,useState} from 'react'
import {supabase} from './supabase'
const time=ms=>Math.floor(ms/60000)+':'+(Math.floor(ms/1000)%60).toString().padStart(2,'0')+'.'+(ms%1000).toString().padStart(3,'0')
export default function PublicDriverLaps({publicId,compact=false}){
 const [page,P]=useState(1),[data,D]=useState(null),[error,E]=useState(false)
 useEffect(()=>{let alive=true;const load=()=>{D(null);E(false);supabase.rpc('exo_public_driver_laps',{p_public_id:publicId,p_page:page}).then(({data,error})=>{if(alive){D(data);E(!!error||!data)}}).catch(()=>{if(alive)E(true)})};load();window.addEventListener('focus',load);const timer=setInterval(load,60000);return()=>{alive=false;clearInterval(timer);window.removeEventListener('focus',load)}},[publicId,page])
 return <div className="v5-inset team-public-laps">
  <h3>Public lap times</h3>
  {error?<p>Public lap times are unavailable.</p>:!data?<p>Loading public lap times…</p>:<>
   <p>{data.sharingEnabled?'Lap sharing enabled':'Lap sharing disabled'} · {data.total} visible {data.total===1?'lap':'laps'}</p>
   {!compact&&data.laps.map((l,i)=><div key={i} className="team-row v5-item"><div><strong>{l.track}</strong><p>{l.game} · {l.car_class} · {l.car} · {l.conditions}</p><small>{l.verified?'Verified':'Not verified'}{l.platform?' · '+l.platform:''}</small></div><strong>{time(l.lap_ms)}</strong></div>)}
   {!compact&&data.total>data.pageSize&&<div className="ma-team-actions"><button className="secondary-button" disabled={data.page<=1} onClick={()=>P(data.page-1)}>Previous</button><span>Page {data.page}</span><button className="secondary-button" disabled={data.page*data.pageSize>=data.total} onClick={()=>P(data.page+1)}>Next</button></div>}
  </>}
 </div>
}
export function InviteFromProfile({publicId}){
 const [membership,M]=useState(null),[busy,B]=useState(false),[message,S]=useState('')
 useEffect(()=>{let alive=true;supabase.rpc('exo_team_state').then(({data,error})=>{if(alive&&!error)M(data?.membership)}).catch(()=>{});return()=>{alive=false}},[])
 if(!['owner','manager'].includes(membership?.role))return null
 return <div className="mp-actions"><button className="secondary-button" disabled={busy} onClick={async()=>{B(true);S('');try{const {error}=await supabase.rpc('exo_team_action',{p_action:'invite',p_team:membership.teamId,p_driver:publicId});S(error?'Invitation could not be sent. Check recruitment settings and driver eligibility.':'Invitation sent.')}catch{S('Could not send invitation.')}finally{B(false)}}}>Invite to my team</button>{message&&<p role="status">{message}</p>}</div>
}
