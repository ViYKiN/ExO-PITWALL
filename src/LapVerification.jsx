import { useCallback, useEffect, useRef, useState } from 'react'
import { useCloud } from './Cloud'
import { supabase } from './supabase'
import './LapVerification.css'
import {useThresholdList} from './ThresholdManagement'
import {classifyLapThreshold, formatThresholdTime} from './lapThresholds'

const fields = 'id,reference,record_id,discord_user_id,driver_name,platform,gamertag,game,car_class,track,car,conditions,lap_time,lap_ms,status,reviewed_at,ticket_closed_at,review_message_id,submission_message_id,submission_guild_id,submission_channel_id,ticket_channel_id,ticket_ready_at,ticket_next_attempt_at,ticket_last_error,created_at,decision_reason'
const openStatuses = ['awaiting_proof', 'pending_review', 'rejected']
const labels = { awaiting_proof: 'Awaiting evidence', pending_review: 'Under review', approved: 'Verified lap', rejected: 'Rejected', cancelled: 'Cancelled', revoked: 'Verification revoked' }
const normalize = value => String(value ?? '').trim().toLowerCase()
const discordId = value => typeof value === 'string' && /^[1-9][0-9]{0,19}$/.test(value)
const categoryMatches = (v, record) => v.game === record.game && normalize(v.car_class) === normalize(record.carClass) && normalize(v.track) === normalize(record.track) && v.conditions === record.conditions
const lapMatches = (v, record) => categoryMatches(v, record) && normalize(v.car) === normalize(record.car) && Number(v.lap_ms) === Number(record.milliseconds)
const messageUrl = v => v.ticket_ready_at && !v.ticket_closed_at && [v.submission_guild_id, v.ticket_channel_id].every(discordId)
  ? `https://discord.com/channels/${v.submission_guild_id}/${v.ticket_channel_id}` : null

async function invoke(body) {
  const {data, error} = await supabase.functions.invoke('lap-verification', {body})
  if (error) {
    let detail
    try { detail = await error.context?.json() } catch { /* no response body */ }
    throw new Error(detail?.message || 'Verification could not be completed. Try again.')
  }
  if (!data?.request) throw new Error('Could not confirm the verification request. Refresh and try again.')
  return data
}

// One shared read for the page, not one set of queries for every personal best.
export function useLapVerification(enabled) {
  const {id, pending, failed, restrictions} = useCloud()
  const submitRestricted=restrictions?.some(r=>r.feature==='verification'||r.feature==='full')===true
  const thresholdList = useThresholdList(enabled)
  const [info, setInfo] = useState({profile: null, link: null, requests: []})
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const generation = useRef(0)
  const locked = useRef(false)

  const refresh = useCallback(async () => {
    if (!enabled || !id) return
    const current = ++generation.current
    setLoading(true)
    setLoadError('')
    try {
      const [profile, link, requests] = await Promise.all([
        supabase.from('driver_profiles').select('driver_name,platforms,gamertags').eq('user_id', id).maybeSingle(),
        supabase.from('discord_links').select('discord_user_id').eq('user_id', id).maybeSingle(),
        supabase.from('lap_verification_requests').select(fields).eq('user_id', id).order('created_at', {ascending: false}),
      ])
      if (profile.error || link.error || requests.error) throw new Error('Could not load verification details.')
      if (current === generation.current) setInfo({profile: profile.data, link: link.data, requests: requests.data || []})
    } catch {
      if (current === generation.current) setLoadError('Could not load verification details. Refresh and try again.')
    } finally {
      if (current === generation.current) setLoading(false)
    }
  }, [enabled, id])

  useEffect(() => {
    if (!enabled || !id) return
    refresh()
    const focus = () => { if (!locked.current) refresh() }
    window.addEventListener('focus', focus)
    return () => { generation.current++; window.removeEventListener('focus', focus) }
  }, [enabled, id, refresh])

  async function perform(body) {
    if (body.action==='submit' && submitRestricted) throw new Error('Your account is restricted from submitting lap verification requests.')
    if (locked.current) throw new Error('Please wait for the current request.')
    locked.current = true
    setBusy(true)
    try {
      return await invoke(body)
    } finally {
      await Promise.all([refresh(), thresholdList.refresh()])
      locked.current = false
      setBusy(false)
    }
  }

  return {id, pending, failed, submitRestricted, ...info, loading, loadError, busy, refresh, perform, thresholdList}
}

function RequestStatus({request, verification, previous = false}) {
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const url = messageUrl(request)
  const previousIdentity = request.discord_user_id !== verification.link?.discord_user_id

  async function act(action) {
    if (action === 'cancel' && !window.confirm('Cancel this verification request? You can submit a new request afterwards.')) return
    setMessage('')
    setError('')
    try {
      const data = await verification.perform({action, requestId: request.id})
      setMessage(data.message)
    } catch (e) { setError(e.message) }
  }

  return <div className="lap-verification-status">
    <div className="lap-verification-summary">
      <span className="lap-verification-badge" data-state={request.status}>{labels[request.status] || request.status}{previous ? ' · previous lap' : ''}</span>
      <span className="lap-verification-ref">{request.reference}</span>
      {previous && <span className="lap-verification-ref">{request.lap_time}</span>}
    </div>
    {request.status === 'awaiting_proof' && <>
      <p>{previousIdentity ? 'This request is linked to a different or disconnected Discord account. Cancel it to submit again.' :
        url ? 'Post your video or supported video link in your private ticket. Right-click your video message → Apps → Submit Lap Evidence.' :
        request.ticket_last_error || (request.submission_message_id
          ? 'Move this existing submission into a private ticket.'
          : 'Your request is saved but the private ticket is not ready yet.')}</p>
      <div className="lap-verification-actions">
        {url && <a className="secondary-button" href={url} target="_blank" rel="noopener noreferrer">Open Verification Ticket</a>}
        {!url && !previousIdentity && <button type="button" className="secondary-button" disabled={verification.busy || verification.loading} onClick={() => act('retry')}>{request.submission_message_id && !request.ticket_channel_id ? 'Create Private Ticket' : 'Retry Ticket Creation'}</button>}
        <button type="button" className="secondary-button" disabled={verification.busy || verification.loading} onClick={() => act('cancel')}>Cancel request</button>
      </div>
    </>}
    {request.status === 'pending_review' && <>
      <p>{request.review_message_id
        ? 'Your evidence has been submitted. Staff will review your lap in Discord.'
        : 'Your evidence is saved. If the staff queue has not been notified, retry Submit Lap Evidence on the same message after two minutes.'}</p>
      {url && !previousIdentity && <a className="secondary-button" href={url} target="_blank" rel="noopener noreferrer">Open Verification Ticket</a>}
    </>}
    {request.status === 'rejected' && <>
      <p><strong>Rejection reason:</strong> {request.decision_reason}</p>
      <p>{previousIdentity ? 'Your Discord connection has changed. Cancel this request before submitting again.' : 'Your ticket remains open. Post a new recording and use Apps → Submit Lap Evidence on the new message, or ask staff about the decision in Discord.'}</p>
      <div className="lap-verification-actions">
        {url && !previousIdentity && <a className="secondary-button" href={url} target="_blank" rel="noopener noreferrer">Open Verification Ticket</a>}
        <button type="button" className="secondary-button" disabled={verification.busy || verification.loading} onClick={() => act('cancel')}>Cancel request</button>
      </div>
    </>}
    {request.status === 'approved' && <p>{request.ticket_closed_at ? 'Your lap has been verified by Pitwall staff. Your evidence ticket has been archived.' : 'Your lap has been verified by Pitwall staff. Your evidence ticket is being archived.'}</p>}
    {request.decision_reason && request.status === 'revoked' && <p>{request.decision_reason}</p>}
    {message && <p role="status">{message}</p>}
    {error && <p className="lap-verification-error" role="alert">{error}</p>}
  </div>
}

export function LapVerificationControls({record, verification}) {
  const [expanded, setExpanded] = useState(false)
  const [platform, setPlatform] = useState('')
  const [accepted, setAccepted] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const profile = verification.profile
  const options = ['PS5', 'Xbox', 'PC'].filter(p => profile?.platforms?.includes(p) && String(profile.gamertags?.[p] || '').trim())
  const chosen = options.includes(platform) ? platform : options.length === 1 ? options[0] : ''
  const sameIdentity = v => v.discord_user_id === verification.link?.discord_user_id &&
    options.includes(v.platform) && normalize(v.gamertag) === normalize(profile?.gamertags?.[v.platform])
  const active = verification.requests.find(v => categoryMatches(v, record) && openStatuses.includes(v.status))
  const exact = verification.requests.find(v => lapMatches(v, record) && sameIdentity(v) && v.status === 'approved')
    || verification.requests.find(v => lapMatches(v, record) && sameIdentity(v) && !['cancelled', 'approved'].includes(v.status))
  const current = active || exact
  const previous = Boolean(current && (!lapMatches(current, record) || !sameIdentity(current)))
  const threshold = classifyLapThreshold(record, verification.thresholdList.rows)
  const requiresVerification = threshold.state === 'required'
  const canSubmit = !verification.submitRestricted && requiresVerification && !verification.thresholdList.loading && !verification.thresholdList.error && verification.id && verification.link && profile?.driver_name?.trim() && options.length > 0 &&
    !verification.failed && !verification.pending && !verification.loading && !verification.loadError && !verification.busy

  async function submit(event) {
    event.preventDefault()
    if (!canSubmit || !chosen || !accepted) return
    setError('')
    setNotice('')
    try {
      const data = await verification.perform({
        action: 'submit', recordId: record.id, platform: chosen,
        lapMs: Number(record.milliseconds), rulesAccepted: true,
        details: {game: record.game, carClass: record.carClass, track: record.track,
          car: record.car, conditions: record.conditions, lap: record.lap},
      })
      setExpanded(false)
      setAccepted(false)
      setNotice(data.message)
    } catch (e) { setError(e.message) }
  }

  useEffect(() => {
    if (!current && !verification.loading && !verification.loadError) setNotice('')
  }, [current, verification.loading, verification.loadError])

  const alreadyOpen = current && openStatuses.includes(current.status)
  const alreadyVerified = current?.status === 'approved' && !previous
  const showRequirement = !alreadyOpen && !alreadyVerified && (!current || previous || current.status !== 'revoked' || requiresVerification)
  const showRequest = showRequirement && requiresVerification

  return <div className="lap-verification">
    {current && <RequestStatus key={current.id} request={current} verification={verification} previous={previous}/>}
    {showRequest && verification.submitRestricted && <p className="lap-verification-error">New lap verification requests are restricted on your account.</p>}
    {showRequirement && <div className="lap-threshold-status">
      {verification.thresholdList.error ? <p className="lap-verification-error" role="alert">{verification.thresholdList.error} <button type="button" className="secondary-button" onClick={verification.thresholdList.refresh}>Refresh</button></p> :
      verification.thresholdList.loading || verification.thresholdList.rows === null ? <p>Checking verification requirement…</p> :
      threshold.state === 'required' ? <><span className="lap-verification-badge" data-state="required">Verification required</span><p>Video evidence is required for laps of {formatThresholdTime(threshold.threshold.threshold_ms)} or faster.</p></> :
      threshold.state === 'not_required' ? <><span className="lap-verification-badge" data-state="not_required">Verification not required</span><p>Verification limit: {formatThresholdTime(threshold.threshold.threshold_ms)}.</p></> :
      threshold.state === 'unconfigured' ? <p>No active verification threshold for this simulator, class, circuit and conditions.</p> :
      <p className="lap-verification-error">Could not check this lap's verification requirement. Check the saved lap time.</p>}
    </div>}
    {showRequest && !verification.thresholdList.loading && !verification.thresholdList.error && <button type="button" className="secondary-button lap-verification-button" onClick={() => {setExpanded(v => !v); setError(''); setAccepted(false)}} aria-expanded={expanded}>
      {expanded ? 'Close verification' : 'Request Verification'}
    </button>}
    {notice && (!current || current.status === 'awaiting_proof') && <p role="status">{notice}</p>}
    {expanded && showRequest && !verification.thresholdList.loading && !verification.thresholdList.error && <form className="lap-verification-form" onSubmit={submit}>
      <h3>Request lap verification</h3>
      {!verification.id ? <p>Sign in to your ExOPITWALL account to request verification.</p> :
      verification.loading ? <p>Loading verification details…</p> :
      verification.loadError ? <><p className="lap-verification-error">{verification.loadError}</p><button type="button" className="secondary-button" onClick={verification.refresh}>Refresh</button></> :
      !verification.link ? <p>Link Discord in your Driver Profile, then return here.</p> :
      !profile?.driver_name?.trim() || options.length === 0 ? <p>Save your driver name and at least one platform with a matching gamertag in your Driver Profile.</p> :
      <>
        <p><strong>{record.track} · {record.lap}</strong> · {record.car} · {record.conditions}</p>
        <label>Platform
          <select value={chosen} onChange={e => setPlatform(e.target.value)} required disabled={verification.busy}>
            <option value="">Select platform</option>
            {options.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        {chosen && <p>Gamertag: <strong>{profile.gamertags[chosen]}</strong></p>}
        <ul>
          <li>Provide a full, continuous, unedited lap recording showing the lap time, simulator, circuit, car and conditions.</li>
          <li>The recording must show your saved gamertag and be your own valid lap, without cheating or falsified evidence.</li>
          <li>Your driver name, gamertag, platform and lap details will be available in your private Discord ticket for authorised staff. Approved lap details may be shared in #lap-approvals. False submissions may result in suspension.</li>
        </ul>
        <label className="lap-verification-consent">
          <input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} disabled={verification.busy}/>
          <span>I confirm this is my own valid lap, agree to these verification rules and consent to the private Discord ticket.</span>
        </label>
        {verification.pending > 0 && <p>Wait for your lap to finish saving online.</p>}
        {verification.failed && <p className="lap-verification-error">Resolve your cloud sync issue before submitting.</p>}
        <button type="submit" className="primary-button" disabled={!canSubmit || !chosen || !accepted}>{verification.busy ? 'Please wait…' : 'Submit verification request'}</button>
      </>}
      {error && <p role="alert" className="lap-verification-error">{error}</p>}
    </form>}
  </div>
}

// Keep an open request manageable even after its PB is deleted or replaced.
export function DetachedVerificationRequests({records, verification}) {
  const detached = verification.requests.filter(v => openStatuses.includes(v.status) && !records.some(r => categoryMatches(v, r)))
  if (!detached.length) return null
  return <section className="panel">
    <h2>Open requests for removed laps</h2>
    {detached.map(request => <div key={request.id} className="lap-verification">
      <p><strong>{request.track} · {request.lap_time}</strong> · {request.game}</p>
      <RequestStatus request={request} verification={verification} previous/>
    </div>)}
  </section>
}
