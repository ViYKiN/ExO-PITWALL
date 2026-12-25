// Imported before the Supabase client. Remove Discord credentials from the address
// immediately so they aren't confused with Supabase's own authentication callbacks.
export const discordReturn = (() => {
  if (window.location.pathname.replace(/\/$/, '') !== '/discord-link') return null
  const query = new URLSearchParams(window.location.search)
  const result = {
    code: query.get('code'),
    state: query.get('state'),
    error: query.get('error'),
    issuer: query.get('iss')
  }
  window.history.replaceState(window.history.state, '', '/discord-link')
  return result
})()

export const discordAttemptKey = 'exo-discord-link-attempt-v1'
export const discordResultKey = 'exo-discord-link-result-v1'

export function readDiscordResult(userId) {
  try {
    const raw = sessionStorage.getItem(discordResultKey)
    if (!raw) return null
    const result = JSON.parse(raw)
    sessionStorage.removeItem(discordResultKey)
    if (result.userId !== userId || typeof result.message !== 'string' ||
        Date.now() - result.createdAt > 60000) return null
    return result
  } catch { return null }
}
