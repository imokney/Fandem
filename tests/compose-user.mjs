// Run only in a fresh, disposable Compose project with the local staging mailbox.
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { TOTP, Secret } from 'otpauth'
const origin = 'https://127.0.0.1:8443',
  dir = '/private/staging/',
  email = 'check@example.test'
let cookie = ''
async function call(action, data = {}) {
  const r = await fetch(origin + '/api/v1/pilot/' + action, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: cookie },
    body: JSON.stringify(data),
  })
  if (!r.ok) throw Error(action + ' failed ' + r.status)
  if (r.headers.has('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]
  return (await r.json()).data
}
async function redeem(address, password) {
  for (const f of await readdir(dir + 'mail')) {
    const m = JSON.parse(await readFile(dir + 'mail/' + f, 'utf8'))
    if (m.to === address)
      return call('redeem', {
        name: 'CI',
        email: address,
        password,
        token: m.text.split('\n')[1].split('#')[1],
      })
  }
  throw Error('Missing local mail')
}
const random = () => randomBytes(24).toString('hex')
const { challenge, setup } = await redeem('owner@example.test', random())
await call('factor', { challenge, code: new TOTP({ secret: Secret.fromBase32(setup) }).generate() })
await call('createOrg', { name: 'CI', timezone: 'UTC' })
const { org } = await call('profile')
const { id: account } = await call('createAccount', { org, name: 'CI account', channel: 'training' })
await call('invite', { org, email, role: 'operator', accounts: [account], denied: ['send'] })
await call('logout')
const password = random()
await redeem(email, password)
await call('logout')
for (const [file, card] of [
  ['check', account],
  ['reject', 'unassigned'],
])
  await writeFile(dir + file + '.json', JSON.stringify({ email, password, account: card }), {
    flag: 'wx',
    mode: 0o600,
  })
