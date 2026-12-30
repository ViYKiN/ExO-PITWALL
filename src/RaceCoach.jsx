import {useEffect,useState} from 'react'
import {useCloudRecords} from './Cloud'
import {useDriverPro,ProGate} from './ProAccess'
import {supabase} from './supabase'
import {coachResponse} from './raceCoachMatch.js'
import './RaceCoach.css'

export default function RaceCoach({userId,onBack}){
 const pro=useDriverPro(userId),[journal,saveJournal]=useCloudRecords('exo-journal-v1')
 const [bank,setBank]=useState(null),[loading,setLoading]=useState(false),[error,setError]=useState('')
 const [question,setQuestion]=useState(()=>{try{const value=sessionStorage.getItem('exo-race-coach-question')||'';sessionStorage.removeItem('exo-race-coach-question');return value}catch{return ''}}),[asked,setAsked]=useState(''),[reply,setReply]=useState(null),[notice,setNotice]=useState('')
 useEffect(()=>{
  if(!pro.allowed){setBank(null);return}
  let active=true
  setLoading(true);setError('')
  supabase.rpc('exo_race_coach_bank').then(({data,error})=>{
   if(!active)return
   if(error||!Array.isArray(data?.topics)||!Array.isArray(data?.contexts))setError('Race Coach is unavailable until its private knowledge bank is installed.')
   else setBank(data)
  }).catch(()=>{if(active)setError('Could not load Race Coach. Try again later.')}).finally(()=>{if(active)setLoading(false)})
  return()=>{active=false}
 },[pro.allowed])
 if(!pro.allowed)return <ProGate feature="Race Coach" access={pro}/>
 const ask=e=>{e.preventDefault();const clean=question.trim();if(!clean)return;setAsked(clean);setReply(coachResponse(bank,clean));setNotice('')}
 const report=async kind=>{try{const {error}=await supabase.rpc('exo_race_coach_report',{p_kind:kind,p_question:asked,p_answer_key:reply?.key||null,p_reason:''});if(error)throw error;setNotice('Report sent privately to staff for review.')}catch{setNotice('Could not send the report. Please try again later.')}}
 const save=()=>{if(!reply)return;const note={id:crypto.randomUUID(),kind:'coach_note',game:'Assetto Corsa Competizione',question:asked,answer:reply.answer,date:new Date().toLocaleDateString('en-CA'),createdAt:Date.now()};setNotice(saveJournal([...journal,note])?'Saved to Driver Journal.':'Could not save to Driver Journal. Check account sync status.')}
 return <section className="panel race-coach"><span className="eyebrow">EXOPITWALL PRO</span><h2>Race Coach</h2><p>Ask about ACC console driving and race preparation. Answers come from a fixed, reviewed guide. Race Coach does not read telemetry or invent personalised lap targets.</p>
  {loading&&<p role="status">Loading coaching guide…</p>}{error&&<p role="alert" className="account-error">{error}</p>}
  {bank&&<><form onSubmit={ask}><label htmlFor="race-coach-question">Your question</label><div className="race-coach-ask"><input id="race-coach-question" maxLength={500} value={question} onChange={e=>setQuestion(e.target.value)} placeholder="How can I brake more consistently in the wet?"/><button className="primary-button" disabled={!question.trim()}>Ask Race Coach</button></div></form>
   <div className="race-coach-examples">{['How do I trail brake?','How do I manage tyre wear?','How should I defend a corner?','How do I approach Monza Turn 1?'].map(example=><button type="button" key={example} onClick={()=>setQuestion(example)}>{example}</button>)}</div>
   {asked&&<article className="race-coach-answer"><small>You asked: {asked}</small>{reply?<><h3>{reply.title}</h3><p>{reply.answer}</p>{/^https:\/\//.test(reply.source||'')&&<a href={reply.source} target="_blank" rel="noopener noreferrer">Read the guidance source</a>}<div className="race-coach-actions"><button type="button" className="secondary-button" onClick={save}>Save to Driver Journal</button><button type="button" className="secondary-button" onClick={()=>report('unhelpful')}>Report unhelpful answer</button></div></>:<><h3>No reliable match</h3><p>I don’t have a reviewed answer for that question. Try naming a specific technique or situation, or report the gap for staff to review.</p><button type="button" className="secondary-button" onClick={()=>report('unanswered')}>Report unanswered question</button></>}</article>}
   {notice&&<p role="status">{notice}</p>}
  </>}
 </section>
}
