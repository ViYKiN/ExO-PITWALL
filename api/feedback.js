// Server-side proxy: the Supabase function performs member auth, throttling and Discord delivery.
const json = (status, message, sent = false) => new Response(JSON.stringify({message, sent}), {
  status,
  headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'},
})

export default {
  async fetch(request) {
    if (request.method !== 'POST') return json(405, 'Use the feedback form to submit a report.')
    const origin = request.headers.get('origin')
    if (origin !== 'https://exo-pitwall.vercel.app' && origin !== 'http://localhost:5174') return json(403, 'This request origin is not allowed.')
    if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || '')) return json(415, 'Send feedback as JSON.')
    const authorization = request.headers.get('authorization') || ''
    if (!/^Bearer [^\s]+$/.test(authorization) || authorization.length > 4096) return json(401, 'Sign in to send feedback.')
    if (Number(request.headers.get('content-length')) > 4096) return json(413, 'Feedback is too long.')
    let body
    try {
      const raw = await request.text()
      if (raw.length > 4096) return json(413, 'Feedback is too long.')
      body = JSON.parse(raw)
    } catch { return json(400, 'Enter a valid feedback message.') }
    const base = process.env.VITE_SUPABASE_URL
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(base || '')) return json(503, 'Feedback is unavailable. Please try again later.')
    try {
      const response = await fetch(base.replace(/\/$/, '') + '/functions/v1/feedback', {
        method:'POST',
        headers:{'Content-Type':'application/json','Authorization':authorization,'Origin':origin},
        body:JSON.stringify(body),
        signal:AbortSignal.timeout(12000),
      })
      const result = await response.json().catch(() => null)
      if (response.ok && result?.sent === true) return json(200, 'Feedback delivered. Thank you.', true)
      if (response.status === 400) return json(400, 'Choose a category and enter a message of 10 to 1500 characters.')
      if (response.status === 401) return json(401, 'Sign in again to send feedback.')
      if (response.status === 429) return json(429, 'Please wait before sending more feedback.')
      return json(503, 'Feedback could not be delivered. Please try again later.')
    } catch { return json(503, 'Feedback could not be delivered. Please try again later.') }
  },
}
