// Public threshold settings are distinct from pace benchmarks and evidence decisions.
export const normaliseThresholdPart = value => String(value ?? '').trim().toLowerCase()
export const thresholdKey = (game, carClass, track, conditions) => JSON.stringify([
  normaliseThresholdPart(game), normaliseThresholdPart(carClass), normaliseThresholdPart(track), conditions,
])
export const thresholdRowKey = row => thresholdKey(row.game, row.car_class, row.track, row.conditions)
export const thresholdRecordKey = record => thresholdKey(record.game, record.carClass, record.track, record.conditions)
export function parseThresholdTime(value) {
  const match = String(value ?? '').trim().match(/^(\d{1,3}):([0-5]\d)\.(\d{3})$/)
  if (!match) return null
  const ms = Number(match[1]) * 60000 + Number(match[2]) * 1000 + Number(match[3])
  return ms > 0 && ms <= 59999999 ? ms : null
}
export function formatThresholdTime(value) {
  const ms = Number(value)
  if (!Number.isSafeInteger(ms) || ms < 1 || ms > 59999999) return '—'
  return `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`
}
export function classifyLapThreshold(record, thresholds) {
  if (thresholds == null) return {state:'unavailable', threshold:null}
  const threshold = thresholds.find(row => row.enabled === true && thresholdRowKey(row) === thresholdRecordKey(record))
  if (!threshold) return {state:'unconfigured', threshold:null}
  const lapMs = parseThresholdTime(record.lap)
  if (lapMs == null || lapMs !== Number(record.milliseconds) ||
      !Number.isSafeInteger(threshold.threshold_ms) || threshold.threshold_ms <= 0 || threshold.threshold_ms > 59999999) {
    return {state:'unavailable', threshold:null}
  }
  return {state: lapMs <= threshold.threshold_ms ? 'required' : 'not_required', threshold}
}

// Match the existing Personal Bests minutes / seconds / milliseconds controls.
export function thresholdTimeParts(value) {
  const parts = String(value ?? '').split(/[:.]/)
  return [parts[0] || '',parts[1] || '',parts[2] || '']
}
export function updateThresholdTimePart(time,index,raw) {
  const parts = thresholdTimeParts(time)
  const limit = index === 2 ? 3 : 2
  parts[index] = String(raw ?? '').replace(/\D/g,'').slice(0,limit)
  if (parts.every(part=>part==='')) return ''
  return `${parts[0]}:${parts[1]}.${parts[2]}`
}
