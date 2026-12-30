// SPDX-License-Identifier: GPL-3.0-only
export const ACC = 'Assetto Corsa Competizione'
export const RANKS = ['ALIEN', 'PLATINUM', 'GOLD', 'SILVER', 'BRONZE']
export const RANK_LIMITS = [1007.5, 1015, 1030, 1050, 1050]
const norm = v => typeof v === 'string' ? v.trim().toLowerCase() : ''
const nonempty = v => typeof v === 'string' && v.trim().length > 0

export function parseLap(value) {
  const m = typeof value === 'string' && /^(\d{1,3}):([0-5]\d)\.(\d{3})$/.exec(value.trim())
  return m ? Number(m[1]) * 60000 + Number(m[2]) * 1000 + Number(m[3]) : 0
}
export function formatLap(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '—'
  const n = Math.round(ms)
  return Math.floor(n / 60000) + ':' + (n % 60000 / 1000).toFixed(3).padStart(6, '0')
}
export function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const d = new Date(value + 'T00:00:00Z')
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value
}
export const personalBestKey = r => JSON.stringify([r?.game, norm(r?.carClass), norm(r?.track), r?.conditions])
export const lapRecordValid = r => !!r && ['game','carClass','car','track','conditions'].every(k => nonempty(r[k])) &&
  parseLap(r.lap) > 0 && parseLap(r.lap) === r.milliseconds
export function bestRecords(records) {
  const map = new Map()
  for (const r of records) {
    if (!lapRecordValid(r)) continue
    const k = personalBestKey(r)
    if (!map.has(k) || r.milliseconds < map.get(k).milliseconds) map.set(k, r)
  }
  return [...map.values()]
}
export function journalError(r) {
  if (!['game','carClass','car','track'].every(k => nonempty(r[k]))) return 'Select a simulator, class, car and circuit.'
  if (!['Practice','Qualifying','Race'].includes(r.session) || !['Dry','Damp','Mixed','Wet'].includes(r.conditions)) return 'Select valid session and track conditions.'
  if (!validDate(r.date)) return 'Enter a valid session date.'
  if (r.lap === '') {
    if (![r.notes, r.adjustments, r.improve].some(nonempty)) return 'Add a lap time or write a journal note.'
  } else if (!parseLap(r.lap)) return 'Enter a complete lap time or leave it blank.'
  if (r.duration !== '' && (!Number.isFinite(Number(r.duration)) || Number(r.duration) <= 0)) return 'Enter a positive duration or leave it blank.'
  if (r.laps !== '' && (!Number.isSafeInteger(Number(r.laps)) || Number(r.laps) < 1)) return 'Enter a positive whole lap count or leave it blank.'
  if (r.session === 'Race' && ['start','finish'].some(k => r[k] !== '' && r[k] != null &&
      (!Number.isSafeInteger(Number(r[k])) || Number(r[k]) < 1))) return 'Enter positive whole-number race positions, or leave them blank.'
  return ''
}
export function journalPBUpdate(records, session, makeId) {
  if (journalError(session)) return {status:'invalid', records}
  if (session.lap === '' && session.milliseconds === 0) return {status:'untimed', records}
  if (!lapRecordValid(session)) return {status:'invalid', records}
  // Mixed describes changing session conditions, not a known condition for the fastest lap.
  if (!['Dry','Damp','Wet'].includes(session.conditions)) return {status:'mixed', records}
  const k = personalBestKey(session)
  if (records.some(r => personalBestKey(r) === k && lapRecordValid(r) && r.milliseconds <= session.milliseconds)) {
    return {status:'unchanged', records}
  }
  // A new lap is an independent snapshot; never reuse a verified or submitted PB id.
  const pb = {
    id: makeId(), createdAt: session.createdAt, game: session.game, carClass: session.carClass.trim(),
    car: session.car.trim(), track: session.track.trim(), conditions: session.conditions,
    session: session.session, date: session.date, lap: session.lap.trim(), milliseconds: session.milliseconds,
    platform: ['PS5','Xbox','PC'].includes(session.platform)?session.platform:'',
    setupType: session.setupType || 'Not recorded', ambient: String(session.ambient ?? ''),
    trackTemp: String(session.trackTemp ?? ''), sector1:'', sector2:'', sector3:'', notes: String(session.notes ?? '')
  }
  return {status:'new', records:[...records.filter(r => personalBestKey(r) !== k), pb]}
}
// Local acceptance is not a confirmation of the asynchronous cloud sync.
export function saveJournalAndPB({rows, records, session, makeId, save, persist}) {
  const update = journalPBUpdate(records, session, makeId)
  if (update.status === 'invalid') return 'invalid'
  if (!save([...rows.filter(r => r.id !== session.id), session])) return 'journal-blocked'
  if (update.status === 'new' && !persist(update.records)) return 'pb-blocked'
  return update.status
}
// The journal records one fastest lap per session, not every lap.
export const comparableSessions = rows => rows.filter(r => lapRecordValid(r) && validDate(r.date) &&
  ['Practice','Qualifying','Race'].includes(r.session) && ['Dry','Damp','Mixed','Wet'].includes(r.conditions))
export const PACE_FIELDS = [['game','Simulator'],['carClass','Class'],['track','Circuit'],['conditions','Track conditions'],['session','Session type']]
export function selectPaceGroup(journal, filters = {}) {
  let matches = comparableSessions(journal)
  const controls = PACE_FIELDS.map(([key,label]) => {
    const options = [...new Set(matches.map(r => r[key]))].sort((a,b) => a.localeCompare(b))
    const value = options.includes(filters[key]) ? filters[key] : options[0] || ''
    matches = matches.filter(r => r[key] === value)
    return {key,label,options,value}
  })
  return {controls,matches}
}
export const chronological = rows => [...rows].sort((a,b) => a.date.localeCompare(b.date) ||
  (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || String(a.id).localeCompare(String(b.id)))
export function paceSummary(rows) {
  const ordered = chronological(rows)
  if (!ordered.length) return null
  const times = ordered.map(r => r.milliseconds)
  let best = times[0], worst = times[0], sum = 0
  for (const ms of times) { best = Math.min(best, ms); worst = Math.max(worst, ms); sum += ms }
  return {ordered, count: times.length, best, average: sum/times.length, spread: times.length > 1 ? worst-best : null,
    change: times.length > 1 ? times[0]-times[times.length-1] : null}
}
export function benchmarkClass(r) {
  const c = norm(r.carClass), car = norm(r.car)
  if (c === 'cup') {
    if (car.includes('porsche') && car.includes('cup')) return 'Porsche Cup'
    if (car.includes('super trofeo')) return 'Super Trofeo'
    if (car.includes('ferrari') && car.includes('challenge')) return 'Ferrari Challenge'
    return null
  }
  return ['GT3','GT2','GT4','Porsche Cup','Super Trofeo','Ferrari Challenge','TCX'].find(x => norm(x) === c) ?? null
}
export function benchmarkTime(data, cls, track, conditions='Dry') {
  if (!cls || !Object.hasOwn(data,cls)) return null
  const group = data[cls]
  const conditionKey = Object.keys(group).find(c => norm(c) === norm(conditions))
  const tracks = conditionKey && group[conditionKey] && typeof group[conditionKey] === 'object' ? group[conditionKey] : conditions === 'Dry' ? group : {}
  const key = Object.keys(tracks).find(t => norm(t) === norm(track))
  const ms = key && tracks[key]
  return Number.isSafeInteger(ms) && ms > 0 ? ms : null
}
export function eligibleForRating(r) {
  return lapRecordValid(r) && r.game === ACC && !!benchmarkClass(r) && ['Dry','Damp','Wet'].includes(r.conditions)
}
export function referenceFor(data, r) {
  return eligibleForRating(r)
    ? benchmarkTime(data, benchmarkClass(r), r.track, r.conditions) : null
}
export function rank(ms, reference) {
  if (!Number.isFinite(ms) || ms <= 0 || !Number.isFinite(reference) || reference <= 0) return 'Pending'
  // Compare integer milliseconds to the same rounded-down boundaries displayed in the directory.
  const i = RANK_LIMITS.slice(0,4).findIndex(limit => ms <= cutoffTime(reference,limit))
  return RANKS[i < 0 ? 4 : i]
}
export const cutoffTime = (reference,limit) => Math.floor(reference*limit/1000)
export function overallRating(records, data) {
  const rated = bestRecords(records).map(r => ({r, ref:referenceFor(data,r)})).filter(x => x.ref)
  if (!rated.length) return {label:'Unrated', count:0}
  const mean = rated.reduce((sum,{r,ref}) => sum+r.milliseconds/ref,0)/rated.length
  const i = RANK_LIMITS.slice(0,4).findIndex(limit => mean <= limit/1000)
  return {label:RANKS[i < 0 ? 4 : i],count:rated.length}
}
export const positiveNumber = v => Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0
export const racePosition = v => Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : null
