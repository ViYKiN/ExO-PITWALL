import {useCallback,useEffect,useRef,useState} from 'react'
import {supabase} from './supabase'
import {warningCategories,warningRule} from './WarningLabels'
import './Warnings.css'

const restrictionNames={leaderboards:'Leaderboard restriction',verification:'Lap verification restriction',avatar:'Profile picture upload restriction',full:'Full account suspension'}
const restrictionEnd=value=>value?new Date(value).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'}):'Indefinite'

export function WarningCount({count=0}){
  const n=Number.isSafeInteger(count)&&count>=0?count:0
  return <div className="warn-count" aria-label={n+' active strikes out of three'}>
    <span className="warn-segments" aria-hidden="true">{[0,1,2].map(i=><span key={i} className={i<n?(n>=3?'filled severe':'filled'):''}/>)}</span>
    <strong className={n>=3?'severe':n?'caution':'clear'}>{n}/3</strong>
  </div>
}
function useWarningSummary(){
  const [data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true)
  const seq=useRef(0)
  const refresh=useCallback(async()=>{
    const current=++seq.current
    setLoading(true);setError('')
    try{
      const {data,error}=await supabase.rpc('get_my_warning_summary')
      if(error||!Array.isArray(data?.categories))throw Error()
      // Only the member-facing count and reasons are retained. This RPC
      // deliberately has no issue dates, strike expiry, or staff history.
      const rows=Object.entries(warningCategories).map(([category])=>{
        const entry=data.categories.find(x=>x.category===category)
        if(!entry||!Number.isSafeInteger(entry.count)||!Array.isArray(entry.reasons))throw Error()
        return {category,count:entry.count,reasons:entry.reasons.filter(r=>typeof r==='string')}
      })
      if(current===seq.current)setData(rows)
    }catch{if(current===seq.current){setError('Unable to load your warnings. Please try again.');setData(null)}}
    finally{if(current===seq.current)setLoading(false)}
  },[])
  useEffect(()=>{
    refresh()
    const timer=window.setInterval(refresh,60000)
    window.addEventListener('focus',refresh)
    return()=>{seq.current++;window.clearInterval(timer);window.removeEventListener('focus',refresh)}
  },[refresh])
  return {data,error,loading,refresh}
}

export function WarningNotice({restrictions=[]}){
  const {data}=useWarningSummary()
  const active=data?.filter(row=>row.count>0)||[]
  const limited=restrictions.filter(r=>r.feature!=='full')
  if(!active.length&&!limited.length)return null
  const summary=[...active.map(row=>warningCategories[row.category]+' '+row.count+'/3'),...limited.map(r=>restrictionNames[r.feature]||'Account restriction')]
  return <div className="warn-account-notice" role="status">
    <div><strong>Account warnings & restrictions</strong><span>{summary.join(' · ')}</span></div>
    <button type="button" className="secondary-button" onClick={()=>window.dispatchEvent(new Event('exo-open-warnings'))}>View details</button>
  </div>
}
export default function MemberWarnings({restrictions=[],showRestrictions=true}){
  const {data,error,loading,refresh}=useWarningSummary()
  return <section className="warn-member">
    <div className="warn-panel-head"><h3>Active warning strikes</h3><button type="button" className="secondary-button" onClick={refresh} disabled={loading}>{loading?'Checking…':'Refresh'}</button></div>
    <p className="warn-muted">{warningRule}</p>
    {error?<p className="warn-error" role="alert">{error}</p>:!data?<p className="warn-muted">Loading warning strikes…</p>:<div className="warn-member-list">{data.map(row=><article key={row.category} className="warn-member-row"><div className="warn-category-head"><strong>{warningCategories[row.category]}</strong><WarningCount count={row.count}/></div>{row.reasons.length>0&&<ul className="warn-reasons">{row.reasons.map((reason,i)=><li key={i}><strong>STRIKE {i+1}</strong><span>{reason}</span></li>)}</ul>}</article>)}</div>}
    {showRestrictions&&<div className="warn-restrictions"><h3>Current restrictions</h3>{!restrictions.length?<p className="warn-muted">No active restrictions.</p>:restrictions.map((r,i)=><article className="warn-member-row" key={r.feature+i}><strong>{restrictionNames[r.feature]||r.feature}</strong><p className="warn-muted">{r.reason}</p><p className="warn-muted">Restriction ends: {restrictionEnd(r.expires_at)}</p></article>)}</div>}
    <p className="warn-muted">If you believe a decision is incorrect, contact Pitwall staff through Discord for a review.</p>
  </section>
}
