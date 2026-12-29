import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {useCloud} from './Cloud'
import {supabase} from './supabase'
import {games,getTracks} from './simData'
import {useThresholdList} from './ThresholdManagement'
import {formatThresholdTime} from './lapThresholds'
import LeaderboardVisibility,{leaderboardVisibilityEvent} from './LeaderboardVisibility'
import './Leaderboards.css'
import {notify} from './Notifications'

function DriverPicture({image,name}) {
  const [broken,setBroken]=useState(false)
  return <span className="lb-avatar" aria-hidden="true">
    {image&&!broken ? <img src={'data:image/jpeg;base64,'+image} alt="" onError={()=>setBroken(true)}/> : initials(name)}
  </span>
}

const ACC='Assetto Corsa Competizione'
const conditions=['Dry','Damp','Wet']
const initial={game:ACC,carClass:'GT3',track:'Brands Hatch',conditions:'Dry'}
const norm=v=>String(v??'').trim().toLowerCase()
const fmt=ms=>formatThresholdTime(ms)
const delta=ms=>ms===0?'0.000s':`+${(ms/1000).toFixed(3)}s`
const abs=ms=>`${(Math.abs(ms)/1000).toFixed(3)}s`
const initials=name=>String(name||'').trim().split(/\s+/).filter(Boolean).slice(0,2).map(word=>word[0]?.toUpperCase()).join('')||'D'
const platformLabel=platform=>platform||'Platform not recorded'

function VerificationBadge({verified}){
  return <span className={`lb-verification-badge ${verified?'lb-verified':'lb-not-required'}`}>{verified?'✓ Verified':'Not required'}</span>
}
function Paging({page,pageSize,total,onPage,loading=false}){
  if(total<=pageSize)return null
  const pages=Math.max(1,Math.ceil(total/pageSize))
  return <div className="lb-paging"><span>Page {page} of {pages}</span><div>
    <button className="secondary-button" type="button" disabled={loading||page<=1} onClick={()=>onPage(page-1)}>Previous</button>
    <button className="secondary-button" type="button" disabled={loading||page>=pages} onClick={()=>onPage(page+1)}>Next</button>
  </div></div>
}

export default function Leaderboards(){
  const {id,pending,failed}=useCloud()
  const thresholdList=useThresholdList(true)
  const [filters,setFilters]=useState(initial)
  const [page,setPage]=useState(1)
  const [search,setSearch]=useState('')
  const [state,setState]=useState(null)
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  const [visibilityOpen,setVisibilityOpen]=useState(false)
  const [detail,setDetail]=useState(null)
  const generation=useRef(0)
  const profileGeneration=useRef(0)
  const detailRef=useRef(null)
  const categoryKey=JSON.stringify(filters)
  const requestKey=JSON.stringify([categoryKey,page,search.trim(),id])
  const data=state?.key===requestKey?state.data:null
  const currentRows=data?.rows||[]
  const me=data?.me||null

  const availableClasses=useMemo(()=>[...new Set([
    ...(games[filters.game]?.classes||[]),
    ...(thresholdList.rows||[]).filter(r=>r.game===filters.game).map(r=>r.car_class),
    filters.carClass,
  ])].filter(Boolean),[filters.game,filters.carClass,thresholdList.rows])
  const availableTracks=useMemo(()=>[...new Set([
    ...getTracks(filters.game),
    ...(thresholdList.rows||[]).filter(r=>r.game===filters.game&&norm(r.car_class)===norm(filters.carClass)).map(r=>r.track),
    filters.track,
  ])].filter(Boolean).sort((a,b)=>a.localeCompare(b)),[filters.game,filters.carClass,filters.track,thresholdList.rows])

  const refresh=useCallback(async(manual=false)=>{
    const current=++generation.current
    setState(null)
    setLoading(true);setError('')
    try{
      const {data,error}=await supabase.rpc('get_lap_leaderboard',{
        p_game:filters.game,p_car_class:filters.carClass,p_track:filters.track,p_conditions:filters.conditions,
        p_page:page,p_search:search.trim().slice(0,100),
      })
      if(error||!data||typeof data.configured!=='boolean'||!Array.isArray(data.rows)||!Array.isArray(data.rivals))
        throw new Error()
      if(current!==generation.current)return
      if(Number.isInteger(data.page)&&data.page>=1&&data.page!==page){setPage(data.page);return}
      setState({key:requestKey,data,pictures:{}})
      let pictureError=false
      if(id && data.rows.length){
        try {
          const ids=data.rows.map(row=>row.driverId)
          const result=await supabase.rpc('exo_leaderboard_pictures',{p_ids:ids})
          if(current!==generation.current)return
          if(result.error)throw Error()
          setState({key:requestKey,data,pictures:result.data||{}})
        } catch {
          if(current!==generation.current)return
          pictureError=true
        }
      }
      if(manual)notify(pictureError?'Rankings refreshed. Pictures unavailable.':'Leaderboard refreshed.')
    }catch{
      if(current===generation.current){setState(null);setError('Could not load the leaderboard. Refresh and try again.')}
    }finally{if(current===generation.current)setLoading(false)}
  },[filters,page,search,requestKey])

  useEffect(()=>{
    // Refresh after cloud saves as well as filter changes; use the server projection.
    const timer=window.setTimeout(refresh,search.trim()?180:0)
    const focus=()=>{profileGeneration.current++;setDetail(null);refresh()}
    const changed=e=>{if(e.detail?.userId===id){profileGeneration.current++;setDetail(null);refresh()}}
    window.addEventListener('focus',focus)
    window.addEventListener(leaderboardVisibilityEvent,changed)
    return ()=>{window.clearTimeout(timer);generation.current++;profileGeneration.current++;window.removeEventListener('focus',focus);window.removeEventListener(leaderboardVisibilityEvent,changed)}
  },[refresh,id,search,pending,failed])

  function change(patch){
    profileGeneration.current++
    setDetail(null);setPage(1);setFilters(old=>({...old,...patch}))
  }
  function changeGame(game){
    const carClass=games[game]?.classes?.[0]||'GT3'
    const preferred=(thresholdList.rows||[]).find(r=>r.enabled&&r.game===game&&norm(r.car_class)===norm(carClass)&&r.conditions===filters.conditions)
    change({game,carClass,track:preferred?.track||getTracks(game)[0]||''})
  }
  function closeDetail(){profileGeneration.current++;setDetail(null)}

  async function openProfile(row,profilePage=1){
    if(!id){window.dispatchEvent(new CustomEvent('exo-open-member-account',{detail:{mode:'register'}}));return}

    const current=++profileGeneration.current
    setDetail({kind:'profile',driverId:row.driverId,name:row.name,loading:true,error:'',data:null})
    try{
      const {data,error}=await supabase.rpc('get_public_leaderboard_driver',{p_driver_id:row.driverId,p_page:profilePage})
      if(error)throw new Error('Could not load this member’s shared personal bests. Try again.')
      if(!data||!Array.isArray(data.laps))throw new Error('This driver no longer has eligible shared laps.')
      if(current===profileGeneration.current)setDetail({kind:'profile',driverId:row.driverId,name:row.name,loading:false,error:'',data})
    }catch(e){
      if(current===profileGeneration.current)setDetail({kind:'profile',driverId:row.driverId,name:row.name,loading:false,error:e.message,data:null})
    }
  }
  function compare(row){
    if(!me||row.isMe)return
    profileGeneration.current++
    setDetail({kind:'compare',driver:row,mine:me,category:filters})
  }
  useEffect(()=>{if(detail)detailRef.current?.scrollIntoView({behavior:'smooth',block:'nearest'})},[detail?.kind,detail?.driverId,detail?.driver?.driverId])

  function renderRival(row){
    const difference=row.lapMs-me.lapMs
    return <article className="lb-rival" key={row.driverId}>
      <span className="lb-rival-label">{difference<0?'Driver ahead':difference>0?'Driver behind':'Matched lap time'}</span>
      <div className="lb-rival-head"><strong>P{row.position} · {row.name}</strong><span className="lb-lap-time">{fmt(row.lapMs)}</span></div>
      <p>{difference===0?'Same lap time':`${abs(difference)} ${difference<0?'faster':'slower'}`}</p>
      <button type="button" className="secondary-button" onClick={()=>compare(row)}>Compare laps</button>
    </article>
  }

  return <div className="lb-workspace">
    <div className="lb-toolbar">
      {id?<button type="button" className="secondary-button" onClick={()=>setVisibilityOpen(v=>!v)} aria-expanded={visibilityOpen}>{visibilityOpen?'Close visibility':'Leaderboard visibility'}</button>:
        <p className="lb-muted">Sign in to publish your own eligible personal bests.</p>}
      <button type="button" className="secondary-button" disabled={loading} onClick={()=>{closeDetail();refresh(true);thresholdList.refresh()}}>{loading?'Refreshing…':'Refresh'}</button>
    </div>
    {loading&&<p role="status" className="lb-muted">Refreshing leaderboard…</p>}
    {error&&<p role="alert" className="lb-error">{error}</p>}
    {thresholdList.error&&<p role="alert" className="lb-error">{thresholdList.error}</p>}
    {id&&visibilityOpen&&<section className="panel lb-panel"><LeaderboardVisibility userId={id}/></section>}
    <section className="panel lb-panel lb-filter-panel">
      <div className="lb-filters">
        <label>Simulator<select value={filters.game} onChange={e=>changeGame(e.target.value)}>{Object.keys(games).map(game=><option key={game}>{game}</option>)}</select></label>
        <label>Car class<select value={filters.carClass} onChange={e=>change({carClass:e.target.value})}>{availableClasses.map(item=><option key={item}>{item}</option>)}</select></label>
        <label>Circuit and layout<select value={filters.track} onChange={e=>change({track:e.target.value})}>{availableTracks.map(track=><option key={track}>{track}</option>)}</select></label>
        <label>Conditions<select value={filters.conditions} onChange={e=>change({conditions:e.target.value})}>{conditions.map(condition=><option key={condition}>{condition}</option>)}</select></label>
      </div>
      <p className="lb-rule">{data?.configured?<>Evidence required at <strong>{fmt(data.thresholdMs)}</strong> or faster.</>:data?.configured===false?'No active verification threshold for this category.':loading?'Checking verification threshold…':'Choose a simulator, class, circuit and conditions.'}</p>
    </section>
    {id&&<div className="lb-stats">
      <div><span>Your position</span><strong>{me?<>{`P${me.position}`} <small>/ {data.total}</small></>:'—'}</strong></div>
      <div><span>Your ranked personal best</span><strong>{me?fmt(me.lapMs):'—'}</strong></div>
      <div><span>Gap to leader</span><strong>{me?delta(me.gapMs):'—'}</strong></div>
    </div>}
    {failed&&<p className="lb-error">Resolve your cloud sync issue before relying on your latest lap ranking.</p>}
    {pending>0&&<p className="lb-muted">Your latest personal bests are saving online…</p>}
    <section className="panel lb-panel">
      <div className="panel-heading lb-panel-heading"><div><h2>{filters.track}</h2><p>{filters.carClass} · {filters.conditions}{data?` · ${data.total} ranked driver${data.total===1?'':'s'}`:''}</p></div></div>
      <div className="lb-search"><input type="search" maxLength={100} placeholder="Search driver or car…" aria-label="Search driver or car" value={search}
        onChange={e=>{closeDetail();setPage(1);setSearch(e.target.value)}}/></div>
      {error||!data?null:
       !data.configured?<p className="lb-empty">Rankings will open when staff configure a verification threshold for this category.</p>:
       !currentRows.length?<p className="lb-empty">{search.trim()?'No drivers match your search.':'No eligible shared laps yet.'}</p>:
       <div className="lb-table-wrap"><table className="lb-table">
         <thead><tr><th>Pos</th><th>Driver / platform</th><th>Car</th><th>Lap time</th><th>Gap</th><th>Verification</th><th>Action</th></tr></thead>
         <tbody>{currentRows.map(row=><tr key={row.driverId} className={row.isMe?'lb-your-row':''}>
           <td className={`lb-rank ${row.position<=3?'lb-podium':''}`}>{row.position}</td>
           <td className="lb-driver-cell"><div className="lb-driver"><DriverPicture image={state.pictures[row.driverId]} name={row.name}/>
             <div><button type="button" className="lb-driver-name" title={id?'View shared personal bests':'Sign in or register to view driver details'} onClick={()=>openProfile(row)}>{row.name}</button>{row.isMe&&<span className="lb-you">YOU</span>}<small>{platformLabel(row.platform)}</small></div>
           </div></td>
           <td className="lb-car">{row.car}</td><td className="lb-lap-time">{fmt(row.lapMs)}</td>
           <td className="lb-delta">{row.gapMs===0?'—':delta(row.gapMs)}</td>
           <td className="lb-status-cell"><VerificationBadge verified={row.verified}/></td>
           <td className="lb-action">{me&&!row.isMe?<button type="button" className="secondary-button" onClick={()=>compare(row)}>Compare</button>:null}</td>
         </tr>)}</tbody>
       </table></div>}
      {data?.configured&&<Paging page={data.page} pageSize={data.pageSize} total={data.matching} loading={loading} onPage={next=>{closeDetail();setPage(next)}}/>}
      <p className="lb-foot">One personal best per driver. Only eligible laps shared with members are shown.</p>
      {id&&data?.configured&&!me&&<p className="lb-foot">Your lap is not currently ranked. Check your visibility and verification status in Personal Bests.</p>}
    </section>
    {me&&data.rivals.length>0&&<section className="panel lb-panel">
      <div className="panel-heading lb-panel-heading"><div><h2>Closest rivals</h2><p>Drivers immediately ahead of and behind your ranked lap.</p></div></div>
      <div className="lb-rivals">{data.rivals.map(renderRival)}</div>
    </section>}
    {detail&&<section ref={detailRef} className="panel lb-panel lb-detail">
      <div className="panel-heading lb-panel-heading"><div><h2>{detail.kind==='compare'?'Lap comparison':`${detail.data?.name||detail.name} — Shared personal bests`}</h2>
        <p>{detail.kind==='compare'?`${detail.category.game} · ${detail.category.track} · ${detail.category.carClass} · ${detail.category.conditions}`:'Member-shared personal bests'}</p></div><button type="button" className="secondary-button" onClick={closeDetail}>Close</button></div>
      {detail.kind==='compare'?<>
        <div className="lb-compare-grid">{[detail.mine,detail.driver].map(row=><div key={row.driverId} className="lb-compare-driver">
          <strong>{row.name}{row.isMe?' (You)':''}</strong><small>{platformLabel(row.platform)} · {row.car}</small>
          <strong className="lb-lap-time">{fmt(row.lapMs)}</strong><VerificationBadge verified={row.verified}/>
        </div>)}</div>
        <p className="lb-comparison-note">{detail.mine.lapMs===detail.driver.lapMs?'Equal lap times.':`${detail.driver.name} is ${abs(detail.mine.lapMs-detail.driver.lapMs)} ${detail.mine.lapMs>detail.driver.lapMs?'faster':'slower'} than your lap.`}</p>
      </>:detail.loading?<p className="lb-muted">Loading shared personal bests…</p>:detail.error?<p className="lb-error" role="alert">{detail.error}</p>:<>
        <p className="lb-muted lb-profile-count">{detail.data.total} eligible shared personal best{detail.data.total===1?'':'s'}</p>
        <div className="lb-profile-laps">{detail.data.laps.map(lap=><article key={JSON.stringify([lap.game,lap.car_class,lap.track,lap.conditions])} className="lb-profile-lap">
          <div><small>{lap.game} · {lap.car_class}</small><strong>{lap.track}</strong><span>{lap.car} · {lap.conditions} · {platformLabel(lap.platform)}</span></div>
          <div><strong className="lb-lap-time">{fmt(lap.lap_ms)}</strong><VerificationBadge verified={lap.verified}/></div>
        </article>)}</div>
        <Paging page={detail.data.page} pageSize={detail.data.pageSize} total={detail.data.total} onPage={next=>openProfile({driverId:detail.driverId,name:detail.name},next)}/>
      </>}
    </section>}
  </div>
}
