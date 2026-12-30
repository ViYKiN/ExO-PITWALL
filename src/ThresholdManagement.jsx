import {Fragment, useCallback, useEffect, useRef, useState} from 'react'
import {supabase} from './supabase'
import {useCloud} from './Cloud'
import {games, getTracks} from './simData'
import {formatThresholdTime, parseThresholdTime, thresholdTimeParts, updateThresholdTimePart} from './lapThresholds'
import communityBenchmarks from './communityBenchmarks.json'
import {cutoffTime,RANK_LIMITS} from './performance.js'
import './ThresholdManagement.css'

async function thresholdAction(body) {
  const {data, error} = await supabase.functions.invoke('lap-verification', {body})
  if (error) {
    let detail
    try { detail = await error.context?.json() } catch { /* No response body */ }
    throw new Error(detail?.message || 'Could not contact the verification service. Try again.')
  }
  return data
}

// Public read-only settings contain no driver or staff identity information.
export function useThresholdList(enabled) {
  const [rows, setRows] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const generation = useRef(0)
  const refresh = useCallback(async () => {
    if (!enabled) return
    const current = ++generation.current
    setLoading(true)
    setError('')
    try {
      const result = await supabase.rpc('list_lap_verification_thresholds')
      if (result.error || !Array.isArray(result.data)) throw new Error('Could not load verification thresholds.')
      if (current === generation.current) setRows(result.data)
    } catch {
      if (current === generation.current) {
        setRows(null)
        setError('Could not load verification thresholds. Refresh and try again.')
      }
    } finally {
      if (current === generation.current) setLoading(false)
    }
  }, [enabled])
  useEffect(() => {
    if (!enabled) return
    refresh()
    window.addEventListener('focus', refresh)
    return () => { generation.current++; window.removeEventListener('focus', refresh) }
  }, [enabled, refresh])
  return {rows, loading, error, refresh}
}

export function useThresholdStaff() {
  const {id} = useCloud()
  const [access, setAccess] = useState({userId: null, allowed: false, checked: false})
  const generation = useRef(0)
  const refresh = useCallback(async () => {
    const current = ++generation.current
    if (!id) { setAccess({userId:null,allowed:false,checked:true}); return }
    try {
      const data = await thresholdAction({action:'threshold_access'})
      if (current === generation.current) setAccess({userId:id, allowed:data?.allowed === true, checked:true})
    } catch {
      if (current === generation.current) setAccess({userId:id, allowed:false, checked:true})
    }
  }, [id])
  useEffect(() => {
    refresh()
    if (!id) return
    window.addEventListener('focus', refresh)
    return () => { generation.current++; window.removeEventListener('focus', refresh) }
  }, [id, refresh])
  return {allowed: Boolean(id && access.userId === id && access.allowed), checked: access.checked && access.userId === id, refresh}
}

const firstGame = Object.keys(games)[0]
const blank = () => ({id:null,revision:null,game:firstGame,carClass:games[firstGame].classes[0],track:'',conditions:'Dry',time:'',enabled:true})
const conditions = ['Dry','Damp','Wet']

export function ThresholdManagement({staff}) {
  const list = useThresholdList(staff.allowed)
  const [form, setForm] = useState(blank)
  const [simulator, setSimulator] = useState('All')
  const [search, setSearch] = useState('')
  const [conditionFilter, setConditionFilter] = useState('All')
  const [enabledFilter, setEnabledFilter] = useState('All')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const locked = useRef(false)
  const editor = useRef(null)
  const timeInputs = useRef([])
  const update = patch => setForm(previous => ({...previous,...patch}))
  const editing = Boolean(form.id)
  const timeParts = thresholdTimeParts(form.time)
  const enteredTime = parseThresholdTime(form.time)
  const secondsInvalid = timeParts[1].length === 2 && Number(timeParts[1]) > 59
  const canSave = staff.allowed && !busy && Boolean(form.track.trim()) && enteredTime !== null
  const visible = (list.rows || []).filter(row =>
    (simulator === 'All' || row.game === simulator) &&
    (conditionFilter === 'All' || row.conditions === conditionFilter) &&
    (enabledFilter === 'All' || (enabledFilter === 'Enabled' ? row.enabled : !row.enabled)) &&
    `${row.game} ${row.car_class} ${row.track}`.toLowerCase().includes(search.trim().toLowerCase()))
  const suggestions=Object.entries(communityBenchmarks.benchmarks).flatMap(([carClass,tracks])=>Object.entries(tracks).filter(([,time])=>Number.isSafeInteger(time)).map(([track,time])=>({game:'Assetto Corsa Competizione',carClass,track,conditions:'Dry',time:formatThresholdTime(cutoffTime(time,RANK_LIMITS[0]))}))).filter(row=>!(list.rows||[]).some(existing=>existing.game===row.game&&existing.car_class===row.carClass&&existing.track===row.track&&existing.conditions===row.conditions))
  const startEdit = row => {
    if (locked.current) return
    setForm({id:row.id,revision:row.revision,game:row.game,carClass:row.car_class,track:row.track,
      conditions:row.conditions,time:formatThresholdTime(row.threshold_ms),enabled:row.enabled})
    setError('')
    setNotice('')
    editor.current?.scrollIntoView({behavior:'smooth',block:'start'})
  }
  function reset() { setForm(blank()); setError(''); setNotice('') }
  async function save(event) {
    event.preventDefault()
    if (!staff.allowed || locked.current) return
    const thresholdMs = enteredTime
    if (thresholdMs === null) {setError('Enter a valid lap time using the minutes, seconds and milliseconds fields.'); return}
    if (!form.track.trim()) {setError('Select or enter the circuit and layout.'); return}
    if (form.id && !form.enabled && !window.confirm('Disable this threshold? New laps in this category will have no active verification limit. Existing tickets and decisions will remain.')) return
    locked.current = true
    setBusy(true); setError(''); setNotice('')
    try {
      const data = await thresholdAction({
        action:'threshold_save',id:form.id,revision:form.revision,game:form.game,carClass:form.carClass,
        track:form.track.trim(),conditions:form.conditions,thresholdMs,enabled:form.enabled,
      })
      if (!data?.threshold?.id) throw new Error('Could not confirm the saved threshold. Refresh the list before trying again.')
      setForm(blank())
      setNotice('Verification threshold saved.')
      await list.refresh()
    } catch (e) { setError(e.message) }
    finally { locked.current = false; setBusy(false) }
  }

  if (!staff.allowed) return <section className="panel threshold-panel">
    <h2>Staff access required</h2>
    <p>Link your account to a Discord account with an authorised Pitwall staff role.</p>
    <button type="button" className="secondary-button" onClick={staff.refresh}>Check staff access</button>
  </section>

  return <div className="threshold-workspace">
    <section className="panel threshold-panel"><h2>Suggested ALIEN thresholds</h2><p>Provisional dry ACC console references from ExOPITWALL Community Benchmarks. Review each suggestion before saving. Existing manual thresholds are never replaced, and a fast lap still requires the normal proof and staff review.</p><p>{suggestions.length} combinations without a configured threshold.</p><div className="threshold-suggestions">{suggestions.map(row=><div className="v5-item" key={row.carClass+row.track}><span>{row.carClass} · {row.track} · {row.time}</span><button type="button" className="secondary-button" onClick={()=>{setForm({id:null,revision:null,...row,enabled:true});setError('');setNotice('Review this provisional limit, then save it if appropriate.');editor.current?.scrollIntoView({behavior:'smooth',block:'start'})}}>Review</button></div>)}</div></section>
    <section ref={editor} className="panel threshold-panel">
      <div className="panel-heading threshold-heading">
        <div><h2>{editing ? 'Edit verification threshold' : 'Add verification threshold'}</h2>
          <p>Laps at or faster than the limit require video evidence. Existing requests and decisions are preserved.</p></div>
        {editing && <button type="button" className="secondary-button" onClick={reset} disabled={busy}>Cancel edit</button>}
      </div>
      <form onSubmit={save}>
        <div className="threshold-fields">
          <label>Simulator
            <select value={form.game} disabled={editing || busy} onChange={e=>update({game:e.target.value,carClass:games[e.target.value].classes[0],track:''})}>
              {Object.keys(games).map(game=><option key={game}>{game}</option>)}
            </select>
          </label>
          <label>Car class
            <select value={form.carClass} disabled={editing || busy} onChange={e=>update({carClass:e.target.value})}>
              {[...new Set([...(games[form.game]?.classes || []),form.carClass])].filter(Boolean).map(carClass=><option key={carClass}>{carClass}</option>)}
            </select>
          </label>
          <label>Circuit and layout
            <input required maxLength={160} disabled={editing || busy} list="threshold-circuits" value={form.track} onChange={e=>update({track:e.target.value})} placeholder="Search or select circuit"/>
            <datalist id="threshold-circuits">{getTracks(form.game).map(track=><option key={track} value={track}/>)}</datalist>
          </label>
          <label>Track conditions
            <select value={form.conditions} disabled={editing || busy} onChange={e=>update({conditions:e.target.value})}>
              {conditions.map(condition=><option key={condition}>{condition}</option>)}
            </select>
          </label>
        </div>
        <div className="threshold-time-row">
          <fieldset className="threshold-time-group">
            <legend>Verification limit</legend>
            <div className="threshold-time-fields">
              {['Minutes','Seconds','Milliseconds'].map((name,index)=><Fragment key={name}>
                {index>0 && <span aria-hidden="true" className="threshold-time-separator">{index===1?':':'.'}</span>}
                <div className={index===2?'threshold-ms-input':''}>
                <input
                  className="lap-input"
                  ref={node=>{timeInputs.current[index]=node}}
                  aria-label={name}
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={index===2?3:2}
                  placeholder={index===2?'000':'00'}
                  value={timeParts[index]}
                  disabled={busy}
                  aria-invalid={index===1 && secondsInvalid}
                  aria-describedby={index===1 && secondsInvalid?'threshold-seconds-error':undefined}
                  onChange={event=>{
                    const value=event.target.value.replace(/\D/g,'').slice(0,index===2?3:2)
                    setForm(previous=>({...previous,time:updateThresholdTimePart(previous.time,index,value)}))
                    if (index<2 && value.length===2 && !(index===1 && Number(value)>59)) timeInputs.current[index+1]?.focus()
                  }}
                />
                <small>{name}</small>
                </div>
              </Fragment>)}
            </div>
            {secondsInvalid && <small className="threshold-error" id="threshold-seconds-error" role="alert">Seconds must be between 00 and 59.</small>}
          </fieldset>
          {editing && <label className="threshold-edit-status">Status
            <select value={form.enabled ? 'enabled':'disabled'} disabled={busy} onChange={e=>update({enabled:e.target.value==='enabled'})}>
              <option value="enabled">Enabled</option><option value="disabled">Disabled</option>
            </select>
          </label>}
          <button type="submit" className="primary-button" disabled={!canSave}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Add threshold'}</button>
        </div>
        {form.track.trim() && enteredTime !== null &&
          <p className="threshold-preview">A lap of <strong>{formatThresholdTime(enteredTime)}</strong> or faster needs verification when this limit is enabled.</p>}
        {error && <p className="threshold-error" role="alert">{error}</p>}
        {notice && <p className="threshold-success" role="status">{notice}</p>}
      </form>
    </section>
    <section className="panel threshold-panel">
      <div className="panel-heading threshold-heading">
        <div><h2>Verification thresholds</h2><p>{list.rows ? `${list.rows.filter(row=>row.enabled).length} enabled · ${list.rows.filter(row=>!row.enabled).length} disabled` : 'Manage simulator, class, circuit and conditions.'}</p></div>
        <button className="secondary-button" type="button" onClick={list.refresh} disabled={list.loading || busy}>{list.loading?'Refreshing…':'Refresh'}</button>
      </div>
      <div className="threshold-filters">
        <label>Simulator<select value={simulator} onChange={e=>setSimulator(e.target.value)}><option value="All">All simulators</option>{Object.keys(games).map(game=><option key={game}>{game}</option>)}</select></label>
        <label>Search<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Circuit or car class"/></label>
        <label>Conditions<select value={conditionFilter} onChange={e=>setConditionFilter(e.target.value)}><option value="All">All conditions</option>{conditions.map(condition=><option key={condition}>{condition}</option>)}</select></label>
        <label>Status<select value={enabledFilter} onChange={e=>setEnabledFilter(e.target.value)}><option value="All">All statuses</option><option>Enabled</option><option>Disabled</option></select></label>
      </div>
      {list.error ? <p role="alert" className="threshold-error">{list.error}</p> :
        !list.rows ? <p>Loading thresholds…</p> :
        visible.length === 0 ? <p>No matching thresholds.</p> :
        <div className="threshold-table-wrap">
          <table className="threshold-table">
            <thead><tr><th>Simulator / class</th><th>Circuit</th><th>Conditions</th><th>Verification limit</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>{visible.map(row=><tr key={row.id}>
              <td data-label="Simulator / class"><strong>{row.game}</strong><small>{row.car_class}</small></td>
              <td data-label="Circuit">{row.track}</td><td data-label="Conditions">{row.conditions}</td>
              <td data-label="Verification limit" className="threshold-time">{formatThresholdTime(row.threshold_ms)}</td>
              <td data-label="Status"><span className={`threshold-state ${row.enabled?'is-enabled':''}`}>{row.enabled?'Enabled':'Disabled'}</span></td>
              <td data-label="Action"><button className="secondary-button" type="button" disabled={busy} onClick={()=>startEdit(row)}>Edit</button></td>
            </tr>)}</tbody>
          </table>
        </div>}
    </section>
  </div>
}
