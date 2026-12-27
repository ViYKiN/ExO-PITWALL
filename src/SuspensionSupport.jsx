import {useRef,useState} from 'react'
import {supabase} from './supabase'
import './ProfilePictureReports.css'

const channelUrl=v=>typeof v==='string'&&/^https:\/\/discord\.com\/channels\/\d+\/\d+$/.test(v)?v:null
const inviteUrl=v=>typeof v==='string'&&/^https:\/\/(discord\.gg\/|discord\.com\/invite\/)[A-Za-z0-9_-]+$/.test(v)?v:null
export default function SuspensionSupport(){
 const [busy,setBusy]=useState(false),[ticket,setTicket]=useState(null),[fallback,setFallback]=useState(null),[error,setError]=useState('')
 const lock=useRef(false)
 async function create(){
  if(lock.current)return
  lock.current=true;setBusy(true);setError('');setFallback(null)
  try{
   const {data,error}=await supabase.functions.invoke('member-support',{body:{action:'suspension-ticket'}})
   if(error){let details;try{details=await error.context?.json()}catch{}
    if(channelUrl(details?.supportUrl))setFallback({supportUrl:channelUrl(details.supportUrl)})
    throw Error(details?.message||'Could not create the support ticket. Please try again.')
   }
   if(channelUrl(data?.url)){setTicket(data.url);return}
   if(data?.manual===true&&channelUrl(data.supportUrl)){setFallback({supportUrl:channelUrl(data.supportUrl),inviteUrl:inviteUrl(data.inviteUrl),message:data.message});return}
   throw Error('Could not confirm the support ticket. Try again.')
  }catch(e){setError(e.message)}finally{lock.current=false;setBusy(false)}
 }
 return <section className="pp-support"><strong>Need to discuss your suspension?</strong>
  <p>Create a private support ticket in ExO PITWALL Discord. A Pitwall Admin or Founder can explain the decision or review an appeal.</p>
  {ticket?<><p role="status">Your private support ticket is ready.</p><a className="pp-discord" href={ticket} target="_blank" rel="noopener noreferrer">Open support ticket in Discord</a><button type="button" className="secondary-button" onClick={()=>setTicket(null)}>Check ticket again</button></>:<button type="button" className="pp-discord" disabled={busy} onClick={create}>{busy?'Preparing your ticket…':'Create a support ticket'}</button>}
  {fallback&&<><p>{fallback.message||'Contact a Pitwall Admin or Founder for a private support ticket.'}</p><div className="dm-actions">{fallback.inviteUrl&&<a href={fallback.inviteUrl} target="_blank" rel="noopener noreferrer">Join Discord</a>}<a href={fallback.supportUrl} target="_blank" rel="noopener noreferrer">Open account support</a></div></>}
  {error&&<p className="dm-error" role="alert">{error}</p>}
 </section>
}
