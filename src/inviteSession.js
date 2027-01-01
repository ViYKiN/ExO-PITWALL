export function inviteSessionFromUrl(href) {
  const url = new URL(href)
  if (!url.searchParams.has('beta-invite')) return null
  const hash = new URLSearchParams(url.hash.slice(1))
  const access_token = hash.get('access_token')
  const refresh_token = hash.get('refresh_token')
  return hash.get('type') === 'invite' && access_token && refresh_token
    ? {access_token, refresh_token}
    : null
}

export function matchesInviteSession(invite, session) {
  return Boolean(invite?.access_token && session?.access_token === invite.access_token && session.user?.id)
}

export async function recoverInviteSession(auth, invite) {
  if (!invite) return null
  const {data,error} = await auth.setSession(invite)
  return error ? null : data.session
}
