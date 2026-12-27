import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'
import { fresh, start, stop, db, A, B, user, base, url, logs } from './harness.ts'
// Exclude only complete UUID values. A random previewId may contain e.g. "f01".
const publicCampaign = (data: unknown) =>
  JSON.stringify(data).replace(/"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}"/gi, '"uuid"')
after(async () => {
  await stop()
  await db.end()
})
test('FD-T01 FD-T02 запуск, повторная миграция, сессия и выход', async () => {
  await fresh()
  await start()
  const m = await user('mark')
  assert.equal(m.me.accounts.length, 2)
  assert.equal((await m.api('/demo/profiles')).length, 6)
  await m.api(A + '/overview')
  await stop()
  await start()
  assert.equal((await m.api('/me')).id, 'mark')
  assert.equal((await db.query('select * from schema_migrations')).rowCount, 2)
  const s = await user('sasha')
  await s.api(B + '/overview', undefined, undefined, 'GET', 403)
  const stream = await m.raw(A + '/events')
  await m.api('/logout', {})
  await m.api('/me', undefined, undefined, 'GET', 401)
  assert.match(await stream.text(), /access.revoked/)
  await stop()
  await start({ DEMO_LOGIN: 'false' })
  assert.equal((await fetch(base + '/demo/profiles')).status, 403)
  assert.equal((await s.raw('/demo/sessions', { profileId: 'mark' })).status, 403)
  assert.deepEqual(Object.keys(await s.api('/ready')).sort(), [
    'database',
    'media',
    'migrations',
    'status',
    'worker',
  ])
})

test('FD-T06–08 персональные конфигурации, конфликт и восстановление', async () => {
  await stop()
  await fresh()
  await start()
  const s = await user('sasha'),
    l = await user('lera'),
    path = '/me/preferences'
  const cfg = (await s.api(path)).config
  await s.api(path, { ...cfg, theme: 'dark' }, 1, 'PUT')
  await s.api(path, cfg, 1, 'PUT', 412)
  assert.equal((await l.api(path)).config.theme, 'light')
  const first = await s.api('/me/layouts', { name: 'один', config: cfg })
  await s.api('/me/layouts', { name: 'два', config: cfg })
  await s.api('/me/layouts/' + first.id + '/remove', {}, 1)
  await stop()
  await start()
  assert.equal((await s.api(path)).config.theme, 'dark')
  assert.equal((await s.api('/me/layouts')).length, 1)
  assert.equal((await l.api('/me/layouts')).length, 0)
})

const wait = async (f: () => Promise<boolean>) => {
  for (let i = 0; i < 80; i++) {
    if (await f()) return
    await new Promise((r) => setTimeout(r, 90))
  }
  assert.fail('Timeout')
}
const src = A + '/source/control',
  chat = A + '/chats/c01',
  chat2 = A + '/chats/c02'
async function reset(extra: Record<string, string> = {}) {
  await stop()
  await fresh()
  await start(extra)
  const [m, s, l, n, i, v] = await Promise.all(['mark', 'sasha', 'lera', 'nika', 'ira', 'mia'].map(user))
  const [ss, ls] = await Promise.all([s.api(A + '/shifts/start', {}), l.api(A + '/shifts/start', {})])
  return { m, s, l, n, i, v, ss, ls }
}
test('FD-T03,04,10–14,17,18,19,20,21 общая смена', async () => {
  const { m, s, l, n, i, v, ss, ls } = await reset()
  const chats = await s.api(A + '/chats')
  assert.equal(chats.length, 30)
  assert.equal(chats.filter((x: { unread: boolean }) => x.unread).length, 10)
  assert.equal((await s.api(A + '/fans/f01')).displayName, 'Алекс')
  for (const p of ['/files/1-0', '/events', '/chats', '/fans/f01'])
    assert.equal((await s.raw(B + p)).status, 403)
  for (const who of [n, s, i, v]) assert.equal((await who.raw(A + '/ledger')).status, 403)
  assert.equal((await v.raw(A + '/chats')).status, 403)
  assert.equal((await m.raw('/demo/sessions', { profileId: 'lera', role: 'owner' })).status, 400)
  const range = { userId: 'sasha', startAt: '2026-12-30T00:00:00Z', endAt: '2026-12-30T09:00:00Z' }
  await m.api(A + '/shifts', range)
  await m.api(A + '/shifts', range, undefined, 'POST', 409)
  await m.api(A + '/shifts', { ...range, startAt: range.endAt, endAt: '2026-12-30T11:00:00Z' })
  assert.equal((await s.api(A + '/shifts/start', {})).id, ss.id)
  await m.api(src, { action: 'pauseReconcile' })
  assert.equal((await m.api(src, { action: 'gap', chatId: 'c01' })).lastSeq, 30)
  assert.equal((await m.api(src, { action: 'sync' })).lastSeq, 33)
  assert.equal((await s.api(chat + '/messages')).length, 4)
  assert.equal((await m.api(B + '/source')).lastSeq, 30)
  await m.api(src, { action: 'resumeReconcile' })
  const race = await Promise.all([s.raw(chat + '/claim', {}, 1), l.raw(chat + '/claim', {}, 1)])
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 412])
  const [x, y, target] = race[0].ok ? [s, l, ls] : [l, s, ss]
  await x.api(chat + '/read', { seq: 33 })
  assert.equal((await x.api(A + '/chats'))[0].waiting, true)
  await m.api(src, { action: 'disconnect' })
  await x.api(chat + '/draft', { text: 'личное' }, 1, 'PUT')
  await x.api(chat + '/messages', { text: 'личное' }, 2, 'POST', 503)
  assert.equal((await m.api(src, { action: 'connect' })).calls, 0)
  const fan = A + '/fans/f01'
  await x.api(fan, { vip: true, tags: ['Новый'] }, 1, 'PUT')
  await x.api(fan + '/note', { text: 'один' }, 1, 'PUT')
  await m.api(fan + '/note', { text: 'два' }, 1, 'PUT', 412)
  assert.equal((await x.raw(A + '/fans/export')).status, 403)
  assert.equal((await n.raw(A + '/fans/export')).status, 200)
  await x.api(chat + '/transfer', { shiftId: target.id, note: 'Уточнить время' }, 2)
  assert.equal((await y.api(chat + '/draft')).text, '')
  assert.equal((await y.api(A + '/chats'))[0].handovers[0].note, 'Уточнить время')
  await x.api(chat + '/messages', { text: 'отказ' }, 2, 'POST', 403)
  const tmp = { name: 'Мой', scope: 'personal', text: 'Hi', archived: false }
  const t = await y.api(A + '/templates', tmp)
  assert.doesNotMatch(JSON.stringify(await x.api(A + '/templates')), new RegExp(t.id))
  await y.api(chat + '/draft', { text: t.text }, 1, 'PUT')
  await y.api(A + '/templates/' + t.id, { ...tmp, archived: true }, 1, 'PUT')
  assert.equal((await y.api(chat + '/draft')).text, 'Hi')
  assert.equal((await m.api(A + '/source')).calls, 0)
  const send = (text: string, status = 202) =>
    y.api(chat + '/messages', { text }, 3, 'POST', status, 'send-1')
  const [one, two] = await Promise.all([send('Hi'), send('Hi')])
  assert.equal(one.commandId, two.commandId)
  await send('Hi!', 409)
  await wait(async () => (await y.api(A + '/commands/' + one.commandId)).state === 'confirmed')
  assert.equal((await y.api(chat + '/messages')).length, 5)
  assert.equal((await m.api(A + '/source')).calls, 1)
  assert.equal((await y.api(A + '/chats'))[0].waiting, false)
  const task = {
    title: 'позвонить',
    userId: target.userId,
    fanId: 'f01',
    dueAt: '2026-01-01T00:00:00Z',
    done: false,
  }
  const z = await m.api(A + '/tasks', task)
  for (const who of [v, i]) {
    assert.equal((await who.api(A + '/tasks')).length, 0)
    await m.api(A + '/tasks', { ...task, userId: who.me.id }, undefined, 'POST', 403)
  }
  await y.api(A + '/tasks/' + z.id, { ...task, done: true }, 1, 'PUT')
  await y.api(A + '/tasks/' + z.id, task, 2, 'PUT')
  const notice = (await y.api('/me/notifications'))[0]
  assert.ok((await y.api('/me/notifications/' + notice.id + '/read', {}, 1)).read)
  for (const who of ['mark', 'mia'])
    await m.api(A + '/members/' + who + '/grant', { enabled: false, reason: 'test' }, 1, 'PUT', 403)
  const audit = await n.api(A + '/audit?filter=transfer')
  assert.ok(audit[0].requestId)
  assert.doesNotMatch(await (await m.raw(A + '/audit/export')).text(), /личное|Уточнить/)
  await y.api(A + '/shifts/' + target.id + '/end', {}, 1)
  assert.equal((await m.api(A + '/chats'))[0].shiftId, undefined)
})
test('FD-T15 потеря ответа, рестарт, receipt', async () => {
  const { s, m } = await reset()
  await s.api(chat2 + '/claim', {}, 1)
  for (const action of ['pauseReconcile', 'loseNextResponse']) await m.api(src, { action })
  const cmd = await s.api(chat2 + '/messages', { text: 'Проверка' }, 2, 'POST', 202),
    path = A + '/commands/' + cmd.commandId
  await wait(async () => (await s.api(path)).state === 'unknown')
  await stop()
  await start()
  assert.equal((await s.api(path)).state, 'unknown')
  await m.api(src, { action: 'resumeReconcile' })
  await s.api(path + '/reconcile', {}, undefined, 'POST', 202)
  await wait(async () => (await s.api(path)).state === 'confirmed')
  assert.equal((await s.api(chat2 + '/messages')).length, 2)
  assert.equal((await db.query('select * from calls')).rowCount, 1)
})
test('FD-T16 отзыв доступа до принятия команды', async () => {
  const { m, s } = await reset({ TEST_PAUSE_SEND: '1' })
  await s.api(chat + '/claim', {}, 1)
  await m.api(A + '/tasks', {
    title: 'проверка',
    userId: 'sasha',
    done: false,
    dueAt: '2026-12-25T00:00:00Z',
  })
  await s.api(chat + '/messages', { text: 'не отправлять' }, 2, 'POST', 202)
  const stream = await s.raw(A + '/events')
  const grant = A + '/members/sasha/grant'
  await m.api(grant, { enabled: false, reason: 'тест' }, 1, 'PUT')
  assert.match(await stream.text(), /access.revoked/)
  assert.equal((await s.api('/me')).accounts.length, 0)
  assert.equal((await s.raw(chat + '/messages')).status, 403)
  assert.ok((await m.api(A + '/tasks'))[0].needsAssignment)
  await m.api(grant, { enabled: true, reason: 'тест' }, 2, 'PUT')
  assert.equal((await s.raw(A + '/chats')).status, 403)
  assert.equal((await m.api(A + '/chats'))[0].shiftId, undefined)
  assert.equal((await m.api(A + '/source')).calls, 0)
  console.log('revoked: no accounts, closed SSE, 403, reassignment, sends 0')
})

test('FD-T22–24 медиатека, состав, цена, отмена и покупка', async () => {
  const { s, m, i, l, ss, ls, n } = await reset()
  const files = []
  for (const file of ['m1.webp', 'm2.webp', 'bad']) {
    const form = new FormData()
    const bytes =
      file === 'bad'
        ? 'invalid'
        : (await import('node:fs')).readFileSync('spec/Fandem-MVP/design/assets/' + file)
    form.append('file', new Blob([bytes]), file)
    const f = await i.api(A + '/files', form, undefined, 'POST', file === 'bad' ? 415 : 200)
    if (f) files.push(f.id)
  }
  const album = { fileIds: files, name: 'Test', priceMinor: 2400, minMinor: 1900, coverId: files[0] }
  const created = await i.api(A + '/albums', album)
  await i.api(A + '/albums/' + created.id, { ...album, coverId: files[1], priceMinor: 2500 }, 1, 'PUT')
  await s.api(A + '/albums/' + created.id, album, 2, 'PUT', 403)
  await s.api(A + '/albums/' + created.id + '/favorite', { enabled: true }, 1, 'PUT')
  await stop()
  await start()
  assert.ok((await s.raw(A + '/files/' + files[0])).ok)
  assert.equal((await s.api(A + '/albums')).find((x: { id: string }) => x.id === created.id).favorite, true)
  assert.equal((await l.api(A + '/albums')).find((x: { id: string }) => x.id === created.id).favorite, false)
  await s.api(chat + '/claim', {}, 1)
  const path = chat + '/offers'
  const preview = (priceMinor: number) =>
    s.api(path + '/preview', { albumId: 'album0', priceMinor, allowRepeat: false })
  const confirm = (r: { priceMinor: number; fileIds: string[]; previewId: string }, status = 200) =>
    s.api(path, { priceMinor: r.priceMinor, previewId: r.previewId, fileIds: r.fileIds }, 2, 'POST', status)
  const low = await preview(1999)
  assert.equal(low.valid, false)
  await confirm(low, 422)
  const valid = await preview(2000)
  assert.equal(valid.fileIds.length, 10)
  assert.equal(valid.excludedCount, 2)
  assert.equal(valid.recipient, 'Алекс')
  const orig = (await i.api(A + '/albums'))[0]
  await i.api(
    A + '/albums/album0',
    { ...album, fileIds: orig.fileIds, coverId: orig.coverId, minMinor: 2000 },
    1,
    'PUT',
  )
  await confirm(valid, 409)
  const o = await confirm(await preview(2000))
  await s.api(A + '/offers/' + o.id + '/cancel', {}, 1)
  assert.equal((await m.api(A + '/ledger')).length, 0)
  const next = await confirm(await preview(2000))
  await m.api(A + '/rules', { trigger: 'firstPurchase', action: 'tag', value: 'Покупатель', enabled: true })
  for (let j = 0; j < 2; j++) await m.api(src, { action: 'purchase', offerId: next.id, eventId: 'pay1' })
  assert.equal((await m.api(A + '/ledger')).length, 1)
  assert.equal((await preview(2000)).valid, false)
  assert.equal((await m.api(A + '/fans/f01')).fileIds.length, 18)
  const shifts = A + '/shifts'
  const own = async () => (await s.api(shifts))[0]
  assert.equal((await own()).summary, undefined)
  const key = crypto.randomUUID()
  const finish = () => s.api(shifts + '/' + ss.id + '/end', {}, ss.version, 'POST', 200, key)
  const result = await finish()
  assert.equal(result.state, 'closed')
  assert.equal(result.earningsMinor, 200)
  assert.deepEqual(result.summary, {
    salesMinor: 2000,
    refundsMinor: 0,
    netMinor: 2000,
    salesCount: 1,
    commissionBps: 1000,
  })
  assert.deepEqual(await finish(), result)
  assert.deepEqual((await own()).summary, result.summary)
  const empty = await l.api(shifts + '/' + ls.id + '/end', {}, ls.version)
  assert.equal(empty.summary.netMinor, 0)
  assert.equal(empty.earningsMinor, 0)
  assert.equal((await l.api(shifts)).length, 1)
  const team = await n.api(shifts)
  assert.ok(
    team.every(
      (x: { summary?: unknown; earningsMinor?: number }) => !x.summary && x.earningsMinor === undefined,
    ),
  )
  const [confirmedSale] = await m.api(A + '/ledger')
  assert.equal(confirmedSale.externalId, 'demo-pay1')
  const refund = new FormData()
  refund.append(
    'file',
    new Blob([
      'account,external_id,kind,parent_id,occurred_at,currency,amount_minor\n' +
        'studio-a,r-pay1,refund,demo-pay1,' +
        new Date(Date.parse(confirmedSale.occurredAt) + 1).toISOString() +
        ',USD,-500\n',
    ]),
    'refund.csv',
  )
  const batch = await m.api(A + '/imports', refund)
  await m.api(A + '/imports/' + batch.id + '/confirm', {}, 1)
  const updated = await own()
  assert.equal(updated.summary.netMinor, 1500)
  assert.equal(updated.summary.refundsMinor, 500)
  assert.equal(updated.earningsMinor, 150)
  assert.equal((await finish()).summary.netMinor, 2000)
  assert.equal((await m.api(A + '/executions')).length, 1)
})
test('FD-T25–28 редакции, задания, аудитория, правила', async () => {
  const { m, i, v } = await reset()
  const posts = A + '/posts',
    at = new Date(Date.now() + 4500).toISOString()
  const body = { albumId: 'album1', albumVersion: 1, scheduledAt: at, text: 'Публикация' }
  const p = await i.api(posts, body),
    path = posts + '/' + p.id
  await i.api(path + '/submit', { revision: 1 }, 1)
  await v.api(path + '/review', { decision: 'return', revision: 1, comment: 'Смените дату' }, 2)
  await i.api(path, { ...body, text: 'Публикация 2' }, 3, 'PUT')
  await i.api(path + '/submit', { revision: 2 }, 4)
  await v.api(path + '/review', { decision: 'approve', revision: 2 }, 5)
  await i.api(path, { ...body, scheduledAt: new Date(Date.parse(at) + 100).toISOString() }, 6, 'PUT')
  await v.api(path + '/review', { decision: 'approve', revision: 2 }, 6, 'POST', 412)
  await i.api(path + '/submit', { revision: 3 }, 7)
  await v.api(path + '/review', { decision: 'approve', revision: 3 }, 8)
  const camp = A + '/campaigns'
  for (const segment of ['vip', 'active', 'noPurchase']) {
    const b = { segment, scheduledAt: at, text: 'Кампания' }
    const x = await i.api(camp, b),
      url = camp + '/' + x.id
    const aud = await i.api(url + '/preview', {}, 1)
    assert.ok(aud.eligible > 0)
    assert.deepEqual(Object.keys(aud).sort(), ['eligible', 'excluded', 'previewId', 'reasons', 'version'])
    assert.doesNotMatch(publicCampaign(aud), /Алекс|f\d\d/)
    await i.api(url + '/schedule', { previewId: aud.previewId }, 1)
    if (segment !== 'active') await i.api(url + '/cancel', {}, 2)
  }
  await m.api(src, { action: 'unsubscribe', chatId: 'c01', eventId: 'off' })
  await m.api(src, { action: 'subscribe', chatId: 'c30', eventId: 'on' })
  const b = { trigger: 'newSubscription', action: 'draft', value: 'Привет!', enabled: true }
  assert.ok((await m.api(A + '/rules/test', b)).matches)
  assert.equal((await m.api(A + '/executions')).length, 0)
  const rule = await m.api(A + '/rules', b)
  for (let j = 0; j < 2; j++) await m.api(src, { action: 'subscribe', chatId: 'c01', eventId: 'welcome' })
  assert.equal((await m.api(chat + '/draft')).text, 'Привет!')
  await m.api(A + '/rules/' + rule.id, { ...b, enabled: false }, 1, 'PUT')
  await m.api(src, { action: 'subscribe', chatId: 'c02', eventId: 'skip' })
  assert.equal((await m.api(chat2 + '/draft')).text, '')
  await m.api(src, { action: 'unsubscribe', chatId: 'c01', eventId: 'again' })
  await stop()
  await new Promise((r) => setTimeout(r, Math.max(0, Date.parse(at) - Date.now() + 200)))
  await start()
  await wait(async () => (await v.api(posts))[0].state === 'published')
  await stop()
  await start()
  assert.equal(
    (await m.api(A + '/executions')).filter((e: { result: string }) => e.result === 'published').length,
    1,
  )
  const sent = (await i.api(camp)).find((x: { state: string }) => x.state === 'completed')
  assert.equal(sent.executed, 27)
  assert.equal(sent.skipped, 1)
  assert.equal(sent.eligible, 28)
  assert.equal(sent.excluded, 2)
  const cancelled = (await i.api(camp)).filter((x: { state: string }) => x.state === 'cancelled')
  assert.equal(cancelled.length, 2)
  assert.ok(cancelled.every((x: { executed?: number }) => !x.executed))
  assert.doesNotMatch(publicCampaign(sent), /f\d\d|Алекс/)
  console.log('campaign 28 planned, 2 excluded, 1 opt-out before execution, 27 executed')
})

test('FD-T29–35 CSV, сверка, распределение, возврат, трафик', async () => {
  const { m, s, n, v } = await reset()
  const range = '?from=2026-12-17&to=2026-12-19'
  const read = (a = A) => m.api(a + '/statement' + range)
  const preview = (a: string, file: string | Buffer) => {
    const data = new FormData()
    data.append(
      'file',
      new Blob([
        typeof file === 'string'
          ? Buffer.from(process.getBuiltinModule('fs').readFileSync('spec/Fandem-MVP/fixtures/' + file))
          : new Uint8Array(file),
      ]),
      'import.csv',
    )
    return m.api(a + '/imports', data)
  }
  const commit = (a: string, r: { id: string }, status = 200) =>
    m.api(a + '/imports/' + r.id + '/confirm', {}, 1, 'POST', status)
  const sales = '01-sales-a.csv',
    p = await preview(A, sales)
  assert.deepEqual([p.total, p.accepted, p.duplicates], [3, 2, 1])
  assert.equal((await read()).netMinor, 0)
  await commit(A, p)
  assert.equal((await read()).netMinor, 4000)
  assert.equal((await commit(A, await preview(A, sales))).accepted, 0)
  for (const f of ['04-invalid-a.csv', '05-conflict-a.csv']) {
    const invalid = await preview(A, f)
    assert.ok(invalid.errors[0].row >= 2)
    await commit(A, invalid, 422)
  }
  assert.equal((await m.api(A + '/ledger')).length, 2)
  const allocate = (id: string, v = 1, userId = 'sasha') =>
    m.api(A + '/ledger/' + id + '/allocation', { userId, reason: 'Сверка' }, v, 'PUT')
  const unassigned = await m.api(A + '/stats' + range)
  assert.equal(unassigned.team.unassigned, 4000)
  assert.equal(unassigned.sample, 0)
  assert.equal(unassigned.median, undefined)
  await allocate('s01')
  await allocate('s02')
  const earn = async () =>
    (await s.api(A + '/overview' + range)).metrics.find((x: { code: string }) => x.code === 'earnings').value
  assert.equal(await earn(), 400)
  await commit(A, await preview(A, '02-refund-a.csv'))
  await commit(B, await preview(B, '03-sales-b.csv'))
  await m.api(A + '/members/sasha/rates', {
    bps: 2000,
    startsAt: new Date(Date.now() + 86400000).toISOString(),
  })
  assert.equal(await earn(), 200)
  assert.equal((await read(B)).netMinor, 7000)
  const report = await read()
  assert.deepEqual([report.salesMinor, report.refundsMinor, report.netMinor], [4000, 2000, 2000])
  assert.deepEqual(await v.api(A + '/statement' + range), report)
  assert.doesNotMatch(JSON.stringify(await v.api(A + '/stats' + range)), /team|sasha|externalId|bps/)
  const target = { startAt: report.from, endAt: report.to, amountMinor: 4000 }
  await m.api(A + '/target', target, 1, 'PUT')
  const stats = await n.api(A + '/stats' + range)
  assert.equal(stats.target, 4000)
  assert.equal(stats.team.sasha, 2000)
  assert.equal(stats.previous, 0)
  assert.deepEqual(
    stats.days.map((x: { net: number }) => x.net),
    [4000, -2000],
  )
  assert.equal((await (await m.raw(A + '/ledger/export' + range)).text()).split('\r\n').length, 4)
  const traffic = A + '/traffic',
    link = await m.api(traffic, { name: 'Демо', alias: 'demo' })
  const at = '2026-12-17T10:00:00Z',
    track = (kind: string, eventId: string, extra = {}) =>
      n.api(traffic + '/' + link.id + '/events', { kind, eventId, at, ...extra })
  for (let j = 0; j < 10; j++) await track('click', 'evt' + j)
  await track('click', 'evt0')
  for (let j = 0; j < 2; j++) await track('subscription', 'sub' + j, { clickId: 'evt' + j })
  assert.equal((await m.api(traffic + range))[0].roiBps, undefined)
  await track('cost', 'cost', { amountMinor: 500 })
  await m.api(A + '/ledger/s02/source', { sourceId: link.id, reason: 'тест' }, 2, 'PUT')
  const result = (await m.api(traffic + range))[0]
  assert.deepEqual([result.clicks, result.conversionBps, result.roiBps], [10, 2000, 30000])
  console.log('A 4000 - 2000 = 2000, earnings 400 → 200, B 7000, conversion 20%, ROI 300%')
  const head = 'account,external_id,kind,parent_id,occurred_at,currency,amount_minor\n'
  const upload = (id: string, n: number) =>
    preview(
      A,
      Buffer.from(
        head + 'studio-a,' + id + ',' + (n > 0 ? 'sale,' : 'refund,x') + ',2026-12-20T00:00:00Z,USD,' + n,
      ),
    )
  await commit(A, await upload('x', 15))
  await allocate('x')
  const checkEarnings = async () =>
    (await m.api(A + '/ledger?from=2026-12-20')).reduce(
      (n: number, x: { earningsMinor: number }) => n + x.earningsMinor,
      0,
    )
  assert.equal(await checkEarnings(), 2)
  await commit(A, await upload('ret', -5))
  assert.equal(await checkEarnings(), 1)
  const [r1, r2] = await Promise.all([upload('r2', -10), upload('r3', -10)])
  const race = await Promise.all([r1, r2].map((x) => m.raw(A + '/imports/' + x.id + '/confirm', {}, 1)))
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409])
  assert.equal(await checkEarnings(), 0)
  await allocate('x', 4, 'lera')
  assert.equal(await checkEarnings(), 0)
  const reassigned = await m.api(A + '/ledger?from=2026-12-20')
  assert.equal(reassigned.length, 3)
  assert.ok(reassigned.every((x: { userId: string }) => x.userId === 'lera'))
  assert.equal((await m.api(A + '/statement?from=2026-12-18&to=2026-12-19')).netMinor, -2000)
  console.log('15 / 10 / 0 cents → 2 / 1 / 0 commission, 200 + 409, three reassigned rows')
})

test('FD-T14 и T15 остановка между сохранением снимка и проекцией', async () => {
  const { m, s } = await reset({ TEST_PAUSE_PROJECTION: '1' })
  const before = Date.now()
  const conn = await s.raw(A + '/events')
  await conn.body?.cancel()
  await m.api(src, { action: 'gap', chatId: 'c01' })
  await wait(async () => (await s.api(A + '/source')).lastSeq === 33)
  const duration = Date.now() - before
  console.log('gap recovery ms', duration)
  assert.ok(duration <= 10000)
  const stream = await s.raw(A + '/events')
  assert.equal(stream.status, 200)
  await stream.body?.cancel()
  await s.api(chat2 + '/claim', {}, 1)
  await m.api(src, { action: 'loseNextResponse' })
  const r = await s.api(chat2 + '/messages', { text: 'Сверка после барьера' }, 2, 'POST', 202)
  await wait(async () => (await db.query('select * from calls')).rowCount === 1)
  await stop()
  assert.equal(
    (
      await db.query("select * from documents where kind='messages' and payload->>'commandId'=$1", [
        r.commandId,
      ])
    ).rowCount,
    0,
  )
  await start()
  await wait(async () => (await s.api(A + '/commands/' + r.commandId)).state === 'confirmed')
  assert.equal((await s.api(chat2 + '/messages')).length, 2)
  assert.equal((await db.query('select * from calls')).rowCount, 1)
  const stats = await m.api(A + '/stats?from=2026-12-01&to=2026-12-19')
  assert.equal(stats.sample, 1)
  assert.equal(stats.waiting, 29)
  console.log('first response', stats.median, 's, sample', stats.sample, 'waiting', stats.waiting)
  assert.equal(stats.median, (Date.parse('2026-12-17T09:00:34Z') - Date.parse('2026-12-01T20:00:00Z')) / 1000)
})
test('FD-T28 в 14 минут нет напоминания, в 15 ровно одно на событие', async () => {
  const clock = (minutes: number) => ({
    TEST_CLOCK: new Date(Date.UTC(2026, 11, 25, 12, minutes)).toISOString(),
  })
  const { m, s } = await reset(clock(0))
  await m.api(A + '/rules', { trigger: 'waiting15m', action: 'reminder', value: 'Ответить', enabled: true })
  await s.api(chat2 + '/claim', {}, 1)
  const r = await s.api(chat2 + '/messages', { text: 'Ответ' }, 2, 'POST', 202)
  await wait(async () => (await s.api(A + '/commands/' + r.commandId)).state === 'confirmed')
  await stop()
  await start(clock(14))
  await new Promise((r) => setTimeout(r, 1100))
  assert.equal((await m.api(A + '/tasks')).length, 0)
  await stop()
  await start(clock(15))
  await wait(async () => (await m.api(A + '/tasks')).length === 29)
  await new Promise((r) => setTimeout(r, 1200))
  const tasks = await m.api(A + '/tasks')
  assert.equal(tasks.length, 29)
  assert.equal(tasks.filter((x: { fanId: string }) => x.fanId === 'f01').length, 1)
  assert.equal(tasks.filter((x: { fanId: string }) => x.fanId === 'f02').length, 0)
})
test('FD-T08,39 недоступность и восстановление тестовой базы', async () => {
  const { s } = await reset()
  const admin = new URL(url)
  admin.pathname = '/postgres'
  const control = new pg.Client({ connectionString: admin.href })
  await control.connect()
  const database = url.pathname.slice(1)
  assert.match(database, /^fandem_test(_[a-z0-9]+)*$/)
  const current = await s.api('/me/preferences')
  try {
    await control.query('alter database ' + database + ' allow_connections false')
    await control.query(
      'select pg_terminate_backend(pid) from pg_stat_activity where datname=$1 and application_name=$2',
      [database, 'fandem-api'],
    )
    await s.api('/ready', undefined, undefined, 'GET', 503)
    await s.api('/me/preferences', current.config, 1, 'PUT', 503)
  } finally {
    await control.query('alter database ' + database + ' allow_connections true')
    await control.end()
  }
  await wait(async () => (await s.raw('/ready')).ok)
  assert.deepEqual(await s.api('/me/preferences'), current)
  await s.api('/me/preferences', current.config, 1, 'PUT')
  assert.doesNotMatch(logs, /Сверка после барьера|личное|fd_session|postgres:\/\//)
})

test('FD-T17,39 повреждённый снимок сохраняется для восстановления', async () => {
  const { m } = await reset()
  await stop()
  const old = (await db.query('select snapshot from simulator')).rows[0].snapshot
  try {
    await db.query("update simulator set snapshot='{}'")
    await start()
    assert.equal((await m.api(A + '/source')).state, 'error')
    assert.equal((await m.api(B + '/source')).state, 'error')
    assert.equal((await m.api(A + '/chats')).length, 30)
    assert.equal((await m.api(A + '/source')).calls, 0)
    assert.equal((await db.query('select snapshot::text raw from simulator')).rows[0].raw, '{}')
  } finally {
    await stop()
    await db.query('update simulator set snapshot=$1', [old])
  }
  await start()
  assert.equal((await m.api(src, { action: 'sync' })).state, 'online')
})

test('A2 · ставка в момент продажи, граница суток, возврат после смены и начисления без смены', async () => {
  await stop()
  await fresh()
  const day = '2026-12-27'
  await start({ TEST_CLOCK: day + 'T23:40:00Z' })
  const m = await user('mark'),
    s = await user('sasha'),
    l = await user('lera')
  const path = A + '/shifts',
    shift = await s.api(path + '/start', {})
  await m.api(A + '/members/sasha/rates', { bps: 2000, startsAt: '2026-12-28T00:00:00Z' })
  await stop()
  await start({ TEST_CLOCK: '2026-12-28T00:10:00Z' })
  await s.api(path + '/' + shift.id + '/end', {}, shift.version)
  const post = async (lines: string) => {
    const data = new FormData()
    data.append(
      'file',
      new Blob(['account,external_id,kind,parent_id,occurred_at,currency,amount_minor\n' + lines]),
      'shift.csv',
    )
    const p = await m.api(A + '/imports', data)
    await m.api(A + '/imports/' + p.id + '/confirm', {}, 1)
  }
  await post(
    'studio-a,a1,sale,,2026-12-27T23:50:00Z,USD,4000\nstudio-a,a2,sale,,2026-12-28T00:01:00Z,USD,600\nstudio-a,a3,sale,,2026-12-28T00:02:00Z,USD,300\n',
  )
  const link = (id: string, shiftId?: string) =>
    m.api(A + '/ledger/' + id + '/allocation', { userId: 'sasha', shiftId, reason: 'Сверка' }, 1, 'PUT')
  await link('a1', shift.id)
  await link('a3')
  const current = async () => (await s.api(path))[0]
  assert.equal((await current()).earningsMinor, 400)
  await post('studio-a,r1,refund,a1,2026-12-28T00:11:00Z,USD,-1000\n')
  const closed = await current()
  assert.equal(closed.summary.netMinor, 3000)
  assert.equal(closed.earningsMinor, 300)
  assert.equal(closed.summary.commissionBps, 1000)
  await link('a2', shift.id)
  const mixed = await current()
  assert.equal(mixed.earningsMinor, 420)
  assert.equal(mixed.bps, undefined)
  assert.equal(mixed.summary.commissionBps, undefined)
  const range = A + '/overview?from=2026-12-28&to=2026-12-29'
  const own = await s.api(range)
  assert.equal(own.metrics.at(-1).value, 80)
  assert.deepEqual(
    own.earningsByShift.map((x: { earningsMinor: number }) => x.earningsMinor).sort(),
    [20, 60],
  )
  assert.equal(own.earningsByShift.find((x: { shiftId?: string }) => !x.shiftId).earningsMinor, 60)
  assert.deepEqual((await l.api(range)).earningsByShift, [])
  assert.equal((await m.api(range)).earningsByShift, undefined)
  assert.equal((await s.raw(A + '/ledger')).status, 403)
})
