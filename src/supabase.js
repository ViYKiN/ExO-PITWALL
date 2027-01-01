import { createClient } from '@supabase/supabase-js'
import { inviteSessionFromUrl, matchesInviteSession, recoverInviteSession } from './inviteSession'

// Capture the callback token before Supabase removes it from the URL. A stale
// session from another account must never unlock the invite password form.
const inviteCallback = inviteSessionFromUrl(window.location.href)
export const hasInviteSession = session => matchesInviteSession(inviteCallback, session)

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
)

export async function restoreInviteSession() {
  return recoverInviteSession(supabase.auth, inviteCallback)
}
