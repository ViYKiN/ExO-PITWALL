import {useEffect, useRef, useState} from 'react'
import {supabase} from './supabase'
import {notify} from './Notifications'
import {discordReturn, discordAttemptKey, discordResultKey} from './discordReturn'
import {isAllowedOrigin} from '../supabase/functions/_shared/allowed-origin.js'
import './DiscordLink.css'

async function request(action, args = {}) {
  const {data, error} = await supabase.functions.invoke('discord-link', {body: {action, ...args}})
  if (error) {
    let detail
    try { detail = await error.context?.json() } catch { /* No response body. */ }
    throw new Error(detail?.message || 'Could not connect to Discord. Please try again.')
  }
  return data
}

export default function DiscordLink({userId, disabled, unsaved, onBusy}) {
  const [link, setLink] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const active = useRef(false)
  const locked = useRef(false)

  useEffect(() => {
    active.current = true
    let cancelled = false
    async function load() {
      try {
        const {data, error} = await supabase.from('discord_links')
          .select('discord_username,linked_at').eq('user_id', userId).maybeSingle()
        if (error) throw error
        if (!cancelled) setLink(data)
      } catch {
        if (!cancelled) setFailed(true)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => { cancelled = true; active.current = false }
  }, [userId])

  async function operate(task) {
    if (disabled || locked.current || loading || failed) return
    locked.current = true
    setBusy(true)
    onBusy(true)
    try { await task() }
    catch (err) { if (active.current) notify(err.message || 'Discord request failed.', 'error') }
    finally {
      locked.current = false
      if (active.current) { setBusy(false); onBusy(false) }
    }
  }

  function start() {
    if (unsaved) { notify('Save your driver profile before linking Discord.', 'warning'); return }
    if (!isAllowedOrigin(window.location.origin)) {
      notify('Discord linking is unavailable on this website.', 'warning')
      return
    }
    operate(async () => {
      const result = await request('start')
      const url = new URL(result?.authorizationUrl)
      if (url.origin !== 'https://discord.com' || url.pathname !== '/oauth2/authorize' ||
          typeof result.state !== 'string' || url.searchParams.get('state') !== result.state) {
        throw new Error('Could not start a secure Discord connection.')
      }
      // Same browser/tab and same ExOPITWALL account must complete the redirect.
      sessionStorage.setItem(discordAttemptKey, JSON.stringify({state: result.state, userId, createdAt: Date.now()}))
      window.location.assign(url.href)
    })
  }

  function unlink() {
    if (!window.confirm('Unlink your Discord account from ExOPITWALL?')) return
    operate(async () => {
      await request('unlink')
      if (active.current) {
        setLink(null)
        sessionStorage.removeItem(discordAttemptKey)
        notify('Discord account unlinked.')
      }
    })
  }

  return <section className="discord-link-panel" aria-label="Discord connection" aria-busy={loading || busy}>
    <div className="discord-link-header">
      <div>
        <strong>Discord</strong>
        <span className="discord-link-state" data-linked={Boolean(link)}>{loading ? 'Checking…' : failed ? 'Unavailable' : link ? 'Connected' : 'Not linked'}</span>
      </div>
      {link && <span className="discord-link-name">@{link.discord_username}</span>}
    </div>
    <p className="account-note">Link your Discord account to ExO Engineer for access to future verified lap times and driver comparisons. Your information is private.</p>
    {failed ? <p className="account-error">Could not load your Discord connection. Reopen your profile to retry.</p> :
      <button type="button" className={link ? 'discord-unlink-button' : 'discord-connect-button'} disabled={disabled || loading || busy} onClick={link ? unlink : start}>
        {busy ? 'Please wait…' : link ? 'Unlink Discord' : 'Link Discord'}
      </button>}
  </section>
}

let callbackPromise
async function completeDiscordReturn() {
  let pending
  try {
    pending = JSON.parse(sessionStorage.getItem(discordAttemptKey) || 'null')
    sessionStorage.removeItem(discordAttemptKey)
  } catch { /* Missing or unavailable session storage. */ }
  if (!pending || !discordReturn?.state || discordReturn.state !== pending.state ||
      !Number.isFinite(pending.createdAt) || Date.now() - pending.createdAt > 10 * 60 * 1000 ||
      (discordReturn.issuer && discordReturn.issuer !== 'https://discord.com')) {
    return {type: 'error', message: 'This Discord link request is invalid or expired. Open your driver profile and try again.'}
  }
  try {
    const {data, error} = await supabase.auth.getSession()
    const userId = data?.session?.user.id
    if (error || !userId || userId !== pending.userId) {
      return {type: 'error', message: 'Sign in to the same ExOPITWALL account and try linking again.'}
    }
    if (discordReturn.error || !discordReturn.code) {
      return {userId, type: 'warning', message: 'Discord linking was cancelled.'}
    }
    await request('finish', {state: discordReturn.state, code: discordReturn.code})
    return {userId, type: 'success', message: 'Discord account linked successfully.'}
  } catch (err) {
    return {userId: pending.userId, type: 'error', message: err.message || 'Discord linking failed. Please try again.'}
  }
}

export function DiscordLinkCallback() {
  const [result, setResult] = useState(null)
  useEffect(() => {
    let active = true
    // StrictMode can mount effects more than once; consume the OAuth callback once.
    callbackPromise ||= completeDiscordReturn()
    callbackPromise.then(value => { if (active) setResult(value) })
    return () => { active = false }
  }, [])
  useEffect(() => {
    if (!result?.userId || result.type !== 'success') return
    const timer = setTimeout(() => {
      try { sessionStorage.setItem(discordResultKey, JSON.stringify({...result, createdAt: Date.now()})) } catch {}
      window.location.replace('/')
    }, 900)
    return () => clearTimeout(timer)
  }, [result])

  function back() {
    if (result?.userId) {
      try { sessionStorage.setItem(discordResultKey, JSON.stringify({...result, createdAt: Date.now()})) } catch {}
    }
    window.location.replace('/')
  }
  return <main className="discord-callback-screen">
    <section className="discord-callback-card">
      <span className="discord-callback-brand">ExOPITWALL</span>
      <h1>{!result ? 'Connecting Discord…' : result.type === 'success' ? 'Discord connected' : 'Discord connection'}</h1>
      <p role={result?.type === 'error' ? 'alert' : 'status'}>{result?.message || 'Verifying your Discord account with ExO Engineer.'}</p>
      {result && <button type="button" className="discord-connect-button" onClick={back}>Return to ExOPITWALL</button>}
    </section>
  </main>
}
