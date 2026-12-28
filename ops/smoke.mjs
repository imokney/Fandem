import { readFile } from 'node:fs/promises'
const origin = process.env.APP_ORIGIN
if (!origin?.startsWith('https://') || !process.env.CANARY_FILE)
  throw Error('Missing private canary configuration')
const { email, password, factor, account } = JSON.parse(await readFile(process.env.CANARY_FILE, 'utf8'))
let cookie = ''
async function api(path, body, options = {}) {
  const response = await fetch(origin + '/api/v1' + path, {
    method: body ? 'POST' : 'GET',
    signal: AbortSignal.timeout(10000),
    redirect: 'error',
    headers: {
      Origin: origin,
      Cookie: cookie,
      'Content-Type': 'application/json',
      'Idempotency-Key': crypto.randomUUID(),
    },
    body: JSON.stringify(body),
    ...options,
  })
  if (!response.ok) throw Error('Verification failed ' + response.status)
  if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0]
  if (path.endsWith('/events')) return response
  return (await response.json()).data
}
for (let i = 0; ; i++) {
  try {
    await api('/ready')
    break
  } catch (e) {
    if (i === 9) throw e
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
}
const r = await api('/pilot/login', { email, password })
if (r.challenge) {
  const { TOTP, Secret } = await import('otpauth')
  if (r.setup || !factor) throw Error('Canary not enrolled')
  await api('/pilot/factor', {
    challenge: r.challenge,
    code: new TOTP({ secret: Secret.fromBase32(factor) }).generate(),
  })
}
try {
  const me = await api('/me')
  if (me.role === 'owner' || !me.accounts.some((m) => m.id === account))
    throw Error('Use a restricted canary')
  const prefix = '/org/' + me.organization
  const stream = await api(prefix + '/accounts/' + account + '/events')
  const reader = stream.body.getReader()
  let text = ''
  while (!text.includes('event: reset')) {
    const r = await reader.read()
    if (r.done) throw Error('Missing SSE')
    text += new TextDecoder().decode(r.value)
  }
  await reader.cancel()
  const view = await api(prefix + '/me/preferences')
  if (!view.config || !view.version) throw Error('Preferences unavailable')
  await api(prefix + '/accounts/' + account + '/source')
  console.log('Ready, login, SSE reset, preferences, account and logout')
} finally {
  await api('/pilot/logout', {})
}
