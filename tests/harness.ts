import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import pg from 'pg'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
if (!process.env.TEST_DATABASE_URL && process.getBuiltinModule('fs').existsSync('.env'))
  process.loadEnvFile('.env')
export const url = new URL(process.env.TEST_DATABASE_URL || 'invalid')
if (process.env.FD_SHOW) url.pathname += '_showcase'
assert.match(url.pathname, /^\/fandem_test(_[a-z0-9]+)*$/)
assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname))
if (process.env.DATABASE_URL) {
  const running = new URL(process.env.DATABASE_URL)
  assert.notEqual(url.pathname, decodeURIComponent(running.pathname), 'Рабочая база защищена')
}
// Never let connection parameters redirect the guarded test URL to another database.
assert.equal(url.search, '')
assert.equal(url.hash, '')
const port = process.env.FD_TEST_PORT || (process.env.FD_SHOW ? '4275' : '4274')
assert.match(port, /^42\d\d$/)
export const origin = 'http://127.0.0.1:' + port,
  base = origin + '/api/v1',
  A = '/accounts/studio-a',
  B = '/accounts/studio-b'
export const db = new pg.Pool({ connectionString: url.href })
export const dataset = process.env.FD_SHOW ? 'showcase' : 'acceptance'
export let folder = ''
export async function fresh() {
  folder = resolve('.local/test-' + crypto.randomUUID())
  const tables = (await db.query("select tablename from pg_tables where schemaname='public'")).rows
  if (tables.length) {
    assert.ok(tables.some((x) => x.tablename === 'schema_migrations'))
    assert.equal((await db.query('select dataset from organizations')).rows[0].dataset, dataset)
    if (tables.some((x) => x.tablename === 'environment_guard')) {
      assert.equal((await db.query('select environment from environment_guard')).rows[0].environment, dataset)
      await db.query(
        'drop table provider_receipts,identity_audit,attempts,challenges,invitations,login_sessions,logins,environment_guard;drop function active_org()',
      )
    }
    await db.query(
      'drop table events,ledger,requests,calls,simulator,documents,layouts,grants,accounts,sessions,people,organizations,schema_migrations',
    )
  }
}
let child: ReturnType<typeof spawn> | undefined
export let logs = ''
export async function start(extra: Record<string, string> = {}) {
  const sub = (child = spawn(process.execPath, ['apps/api/main.ts'], {
    windowsHide: true,
    env: {
      ...process.env,
      PORT: port,
      APP_ORIGIN: origin,
      APP_MODE: 'local',
      DEMO_LOGIN: 'true',
      DEMO_DATASET: dataset,
      DATABASE_URL: url.href,
      MEDIA_ROOT: folder,
      ...extra,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  }))
  sub.stdout!.on('data', (data) => {
    logs += data
  })
  for (let i = 0; i < 120 && !sub.exitCode; i++) {
    if (
      await fetch(base + '/ready')
        .then((r) => r.ok)
        .catch(() => false)
    )
      return
    await delay(100)
  }
  await stop()
  throw Error('API не готов')
}
export async function stop() {
  if (child && child.exitCode === null) {
    const done = once(child, 'exit')
    child.kill()
    await done
  }
  child = undefined
}
export const fixture = (file: string) => readFileSync('spec/Fandem-MVP/fixtures/' + file)
export async function user(profileId: string) {
  let cookie = ''
  const raw = async (
    path: string,
    body?: unknown,
    v?: number,
    method = 'POST',
    key: string = crypto.randomUUID(),
  ) => {
    const form = body instanceof FormData
    const r = await fetch(base + path, {
      method: body === undefined ? 'GET' : method,
      headers: {
        cookie,
        origin,
        'Idempotency-Key': key,
        ...(form ? {} : { 'content-type': 'application/json' }),
        ...(v ? { 'If-Match': '"' + v + '"' } : {}),
      },
      body: form ? body : JSON.stringify(body),
    })
    if (r.ok && path === '/demo/sessions') cookie = r.headers.get('set-cookie')?.split(';')[0] || ''
    return r
  }
  async function api(path: string, body?: unknown, v?: number, method = 'POST', status = 200, key?: string) {
    const r = await raw(path, body, v, method, key),
      json = await r.json()
    assert.equal(r.status, status, path + ' ' + JSON.stringify(json).slice(0, 200))
    return json.data
  }
  const me = await api('/demo/sessions', { profileId })
  return { me, raw, api, cookie }
}
