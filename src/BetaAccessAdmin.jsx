import {useEffect,useState} from 'react'
import {supabase} from './supabase'

async function request(body){
  const {data,error}=await supabase.functions.invoke('admin-drivers',{body})
  if(error||!data||!['OK','Invitation sent. BASIC access only until PRO is granted.','Temporary PRO granted.','Temporary PRO revoked.'].includes(data.message)){
    let detail=data
    if(!detail&&error?.context?.json)try{detail=await error.context.json()}catch{}
    throw Error(detail?.message||'Beta request failed.')
  }
  return data.result
}

export default function BetaAccessAdmin(){
  const [rows,setRows]=useState([]),[email,setEmail]=useState(''),[days,setDays]=useState(14)
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[status,setStatus]=useState('')
  const refresh=async()=>{setRows(await request({action:'beta_list'})||[])}
  useEffect(()=>{refresh().catch(()=>setError('Could not load beta invitations.'))},[])
  async function invite(e){
    e.preventDefault();if(!window.confirm(`Invite ${email.trim()} to the friends beta?`))return
    setBusy(true);setError('');setStatus('')
    try{await request({action:'beta_invite',email,confirmed:true});setEmail('');await refresh();setStatus('Invitation sent. The tester starts with BASIC access.')}
    catch(err){setError(err.message)}finally{setBusy(false)}
  }
  async function change(row,grant){
    if(!window.confirm(`${grant?'Grant temporary PRO to':'Revoke temporary PRO from'} ${row.email}?`))return
    setBusy(true);setError('');setStatus('')
    try{await request({action:'beta_pro',userId:row.user_id,grant,days:Number(days),confirmed:true});await refresh();setStatus(grant?'Temporary PRO granted.':'Temporary PRO revoked.')}
    catch(err){setError(err.message)}finally{setBusy(false)}
  }
  return <section className="panel beta-access-admin"><h2>Friends Beta Access</h2><p>Invite testers with BASIC access. Founder or Admin can grant temporary PRO separately; no payment is involved.</p>
    {error&&<p role="alert" className="account-error">{error}</p>}{status&&<p role="status">{status}</p>}
    <form onSubmit={invite}><label>Tester email<input type="email" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)}/></label><button className="primary-button" disabled={busy}>Send invitation</button></form>
    <label>PRO duration (days)<input type="number" min="1" max="90" required value={days} onChange={e=>setDays(e.target.value)}/></label>
    <h3>Invited testers</h3><button type="button" className="secondary-button" disabled={busy} onClick={()=>{refresh().then(()=>setStatus('List refreshed.')).catch(()=>setError('Could not refresh invitations.'))}}>Refresh</button>
    {!rows.length&&<p>No invitations recorded.</p>}
    {rows.map(row=>{const active=row.pro_managed&&row.entitlement?.source==='complimentary'&&!row.entitlement.revoked_at&&new Date(row.entitlement.expires_at)>new Date();return <article className="v5-item" key={row.user_id}><strong>{row.email}</strong><p>{active?`PRO until ${new Date(row.entitlement.expires_at).toLocaleString()}`:'BASIC or expired PRO'}</p><div className="account-links"><button type="button" className="secondary-button" disabled={busy||active||!days} onClick={()=>change(row,true)}>Grant temporary PRO</button><button type="button" className="secondary-button" disabled={busy||!active} onClick={()=>change(row,false)}>Revoke PRO</button></div></article>})}
  </section>
}
