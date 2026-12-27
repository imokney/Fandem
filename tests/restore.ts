import { fresh, folder, start, stop, db, url, user, A, fixture } from './harness.ts'
import { execFileSync } from 'node:child_process'
import { createSandbox } from '../packages/demo-source/adapter.mts'
import { setTimeout as delay } from 'node:timers/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import pg from 'pg'
const copy = new URL(url)
copy.pathname = '/fandem_test_restore_' + Date.now()
const backup = resolve('.local/backup-' + Date.now()),
  media = backup + '-new'
function run(action: string, dbURL: URL, root: string) {
  execFileSync(process.execPath, ['ops/backup.ts', action, backup], {
    env: { ...process.env, DATABASE_URL: dbURL.href, MEDIA_ROOT: root, FD_STOPPED: 'yes' },
    stdio: 'inherit',
  })
}
try {
  await fresh()
  await start()
  const m = await user('mark'),
    s = await user('sasha')
  await s.api(A + '/shifts/start', {})
  await s.api(A + '/chats/c01/claim', {}, 1)
  await s.api(A + '/chats/c01/messages', { text: 'Контроль' }, 2, 'POST', 202)
  const cfg = (await s.api('/me/preferences')).config
  await s.api('/me/preferences', { ...cfg, theme: 'dark' }, 1, 'PUT')
  const data = new FormData()
  data.append('file', new Blob([fixture('01-sales-a.csv')]), 'sales.csv')
  const preview = await m.api(A + '/imports', data)
  await m.api(A + '/imports/' + preview.id + '/confirm', {}, 1)
  const p = await m.api(A + '/posts', {
    text: 'Проверка',
    albumId: 'album0',
    albumVersion: 1,
    scheduledAt: new Date(Date.now() + 1500).toISOString(),
  })
  await m.api(A + '/posts/' + p.id + '/submit', { revision: 1 }, 1)
  await m.api(A + '/posts/' + p.id + '/review', { decision: 'approve', revision: 1 }, 2)
  await delay(3100)
  const original = Buffer.from(await (await m.raw(A + '/files/1-0')).arrayBuffer())
  assert.equal((await m.api(A + '/posts'))[0].state, 'published')
  await stop()
  run('backup', url, folder)
  await db.query('create database ' + copy.pathname.slice(1))
  run('restore', copy, media)
  const dest = new pg.Client({ connectionString: copy.href })
  await dest.connect()
  try {
    assert.equal((await dest.query('select * from sessions')).rowCount, 0)
    const src = (await dest.query('select snapshot::text from simulator')).rows[0].snapshot
    assert.equal(createSandbox(src).channel('studio-a').changesSince(30).length, 1)
  } finally {
    await dest.end()
  }
  const overrides = { DATABASE_URL: copy.href, MEDIA_ROOT: media }
  await start({ ...overrides, PAUSE_WORKER: '1' })
  assert.equal((await m.raw('/me')).status, 401)
  const check = await user('mark')
  assert.deepEqual(Buffer.from(await (await check.raw(A + '/files/1-0')).arrayBuffer()), original)
  assert.equal((await check.api(A + '/ledger')).length, 2)
  assert.equal((await check.api(A + '/chats'))[0].ownerId, 'sasha')
  await stop()
  await start(overrides)
  await delay(1800)
  assert.equal((await check.api(A + '/executions')).length, 1)
  assert.equal((await check.api(A + '/source')).calls, 1)
  assert.equal((await db.query('select * from calls')).rowCount, 1)
  console.log(
    'FD-T38 PASS: original intact, restored source, file, assignment, preference, ledger, sessions and effects checked',
  )
} finally {
  await stop()
  await db.end()
}
