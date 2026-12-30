import {useEffect,useState} from 'react'
import {supabase} from './supabase'
import './RaceCoach.css'

async function action(body){const {data,error}=await supabase.functions.invoke('admin-drivers',{body});if(error||!data||data.message!=='OK'&&body.action==='coach_reports')throw Error(data?.message||'Staff request failed.');if(error||!data||data.message?.startsWith('Could not'))throw Error(data?.message||'Staff request failed.');return data.result}
export default function RaceCoachAdmin(){
 const [reports,setReports]=useState([]),[error,setError]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false)
 const [question,setQuestion]=useState(''),[aliases,setAliases]=useState(''),[answer,setAnswer]=useState(''),[source,setSource]=useState('')
 const refresh=async()=>{try{setReports(await action({action:'coach_reports'}));setError('')}catch{setError('Could not load Race Coach reports.')}}
 useEffect(()=>{refresh()},[])
 const add=async e=>{e.preventDefault();setBusy(true);setError('');setStatus('');try{await action({action:'coach_add_answer',question,aliases:aliases.split(/[,\n]/).map(s=>s.trim()).filter(Boolean),answer,source});setStatus('Reviewed answer added.');setQuestion('');setAliases('');setAnswer('');setSource('');await refresh()}catch(e){setError(e.message)}finally{setBusy(false)}}
 const resolve=async id=>{setBusy(true);try{await action({action:'coach_resolve',reportId:id});await refresh()}catch{setError('Could not resolve report.')}finally{setBusy(false)}}
 return <section className="panel race-coach-admin"><h2>Race Coach Review</h2><p>Reports are private to authorised staff. Add reviewed guidance only when its source supports the answer.</p>
  {error&&<p role="alert" className="account-error">{error}</p>}{status&&<p role="status">{status}</p>}
  <h3>Member reports</h3><button type="button" className="secondary-button" onClick={refresh}>Refresh reports</button>
  {!reports.length&&<p>No reports to show.</p>}{reports.map(report=><article className="v5-item" key={report.id}><strong>{report.kind==='unanswered'?'Unanswered':'Unhelpful'} · {report.question}</strong><p>{report.reason||'No extra detail supplied.'}</p><small>{new Date(report.created_at).toLocaleString()}</small>{!report.reviewed_at&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>resolve(report.id)}>Mark reviewed</button>}</article>)}
  <h3>Add reviewed answer</h3><form onSubmit={add}><label>Question<input required maxLength={200} value={question} onChange={e=>setQuestion(e.target.value)}/></label><label>Alternative search phrases, comma separated<input required value={aliases} onChange={e=>setAliases(e.target.value)}/></label><label>Answer<textarea required minLength={20} maxLength={2000} value={answer} onChange={e=>setAnswer(e.target.value)}/></label><label>HTTPS source<input required type="url" value={source} onChange={e=>setSource(e.target.value)}/></label><button className="primary-button" disabled={busy}>Add answer</button></form>
 </section>
}
