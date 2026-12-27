import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, expect } from '@playwright/test'
import { writeFileSync, mkdirSync } from 'node:fs'
import type { Chat, Entry, Album, Post, Shift } from '../packages/contracts/types.ts'
if (process.argv.includes('--showcase')) process.env.FD_SHOW = '1'
const { fresh, start, stop, db, A, base, origin, dataset, user, fixture } = await import('./harness.ts')
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'chrome' : undefined })
const observed: Record<string, unknown> = {},
  failed: string[] = []
async function probe(name: string, fn: () => Promise<void>) {
  try {
    await fn()
    console.log('PASS', name)
  } catch (e) {
    failed.push(name)
    console.error('FAIL', name, String(e).slice(0, 320))
  }
}
const now = () => performance.now()
const p95 = (xs: number[]) => +[...xs].sort((a, b) => a - b)[Math.ceil(0.95 * xs.length) - 1].toFixed(2)
const chat = (i: number) => A + '/chats/c' + String(i).padStart(2, '0')
const client = async (id: string) => {
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  p.setDefaultTimeout(5000)
  const r = await p.request.post(base + '/demo/sessions', {
    headers: { Origin: origin, 'Idempotency-Key': crypto.randomUUID() },
    data: { profileId: id },
  })
  assert.equal(r.status(), 200)
  return p
}
async function clean() {
  await stop()
  await fresh()
  await start()
}
try {
  await clean()
  const m = await user('mark')
  await probe('30 previews and source replay', async () => {
    const check = async () => {
      const rows: Chat[] = await m.api(A + '/chats')
      assert.equal(rows.length, 30)
      let mismatches = 0
      for (const c of rows) {
        const list: Entry[] = await m.api(A + '/chats/' + c.chatId + '/messages')
        const last = list.at(-1)!
        if (c.lastText !== last.text || c.lastAt !== last.at || c.waiting !== (last.direction === 'in'))
          mismatches++
      }
      return mismatches
    }
    const counts = [await check()]
    const src = A + '/source/control'
    await m.api(src, { action: 'gap', chatId: 'c01' })
    await m.api(src, { action: 'sync' })
    counts.push(await check())
    const active = (await m.api(A + '/shifts/start', {})).id
    const c = (await m.api(A + '/chats'))[0]
    if (!c.shiftId) await m.api(chat(1) + '/claim', {}, c.assignmentVersion)
    else if (c.shiftId !== active)
      await m.api(
        chat(1) + '/transfer',
        { shiftId: active, note: 'Тест', reason: 'Тест' },
        c.assignmentVersion,
      )
    const v = (await m.api(A + '/chats'))[0].assignmentVersion
    await m.api(chat(1) + '/messages', { text: 'Новый ответ' }, v, 'POST', 202)
    await expect.poll(async () => (await m.api(A + '/chats'))[0].lastText).toBe('Новый ответ')
    await m.api(src, { action: 'sync' })
    await stop()
    await start()
    counts.push(await check())
    observed.mismatches = counts
    assert.deepEqual(counts, [0, 0, 0])
  })
  if (dataset === 'acceptance') {
    await probe('Mia projection', async () => {
      const data = new FormData()
      data.append('file', new Blob([fixture('01-sales-a.csv')]), 'sales.csv')
      const preview = await m.api(A + '/imports', data)
      await m.api(A + '/imports/' + preview.id + '/confirm', {}, 1)
      await m.api(A + '/ledger/s01/allocation', { userId: 'sasha', reason: 'Проверка' }, 1, 'PUT')
      const v = await user('mia'),
        n = await user('nika')
      const range = '?from=2026-12-17&to=2026-12-19'
      assert.equal((await v.api(A + '/statement' + range)).netMinor, 4000)
      assert.equal((await n.api(A + '/stats' + range + '&filter=sasha')).team.sasha, 2000)
      assert.equal((await m.api(A + '/statement' + range + '&filter=unassigned')).netMinor, 2000)
      const codes = []
      for (const path of ['/statement', '/stats', '/overview'])
        for (const q of [
          'filter=sasha',
          'filter=unassigned',
          'filter=unknown',
          'userId=lera',
          'search=s01',
        ]) {
          const r = await v.raw(A + path + range + '&' + q)
          codes.push(r.status)
        }
      observed.projection = codes
      assert.ok(codes.every((x) => x === 403))
    })
    await probe('shift ownership and boundaries', async () => {
      const s = await user('sasha'),
        l = await user('lera'),
        ss = await s.api(A + '/shifts/start', {}),
        ls = await l.api(A + '/shifts/start', {})
      const stats = async () => {
        const rows: Shift[] = await m.api(A + '/shifts')
        return [ss, ls].map((x) => rows.find((y) => y.id === x.id)!.transfers)
      }
      const x = chat(2)
      await s.api(x + '/claim', {}, 1)
      const results = [await stats()]
      for (let k = 0; k < 2; k++)
        await s.api(x + '/transfer', { shiftId: ls.id, note: 'Принять' }, 2, 'POST', 200, 'move-once')
      results.push(await stats())
      await l.api(x + '/release', { reason: 'Пауза' }, 3)
      await l.api(x + '/claim', {}, 4)
      results.push(await stats())
      await m.api(x + '/transfer', { shiftId: ss.id, note: 'Вернуть', reason: 'Контроль' }, 5)
      results.push(await stats())
      await s.api(A + '/shifts/' + ss.id + '/end', {}, 1)
      const next = await s.api(A + '/shifts/start', {})
      results.push(await stats())
      // Simulate pre-upgrade rows: history has actor, recipient, time and note only.
      await db.query(
        `update documents set payload=jsonb_set(payload,'{handovers}',(select jsonb_agg(item-'kind'-'fromShiftId' order by n) from jsonb_array_elements(payload->'handovers') with ordinality h(item,n))) where kind='chats' and id='c02' and account_id='studio-a'`,
      )
      const legacy = await stats()
      assert.deepEqual(legacy, [1, 0])
      const p = await client('mark')
      await p.goto(origin + '/shifts')
      await p.locator('.tabs button').filter({ hasText: 'Передачи' }).click()
      await expect(p.locator('.metrics .metric').last().locator('.value')).toHaveText('1')
      await expect
        .poll(async () =>
          (await p.locator('tbody td:last-child').allTextContents()).reduce((a, b) => a + Number(b), 0),
        )
        .toEqual(1)
      await p.close()
      observed.legacy = legacy
      observed.transfers = results
      assert.equal((await s.api(A + '/shifts')).find((x: Shift) => x.id === next.id).transfers, 0)
      assert.deepEqual(results, [
        [0, 0],
        [1, 0],
        [1, 0],
        [1, 0],
        [1, 0],
      ])
    })
    await probe('album review invalidation', async () => {
      const i = await user('ira'),
        v = await user('mia'),
        a: Album = (await i.api(A + '/albums'))[0]
      const path = A + '/posts',
        at = new Date(Date.now() + 60000).toISOString()
      const post = await i.api(path, {
        text: 'Кадры',
        albumId: a.id,
        albumVersion: a.version,
        scheduledAt: at,
      })
      const url = path + '/' + post.id
      await i.api(url + '/submit', { revision: 1 }, 1)
      const p = await client('mia')
      await p.goto(origin + '/calendar')
      await p.getByText('На согласовании', { exact: true }).first().click()
      await p.locator('.postrow').filter({ hasText: 'Кадры' }).click()
      await expect(p.locator('dialog img')).toHaveCount(a.fileIds.length)
      assert.deepEqual(
        await p
          .locator('dialog img')
          .evaluateAll((nodes) => nodes.map((el) => (el as HTMLImageElement).src.split('/').pop())),
        a.fileIds,
      )
      await p.getByRole('button', { name: 'Открыть фото 4', exact: true }).click()
      await expect(p.locator('.review-photo')).toBeVisible()
      await p.keyboard.press('Escape')
      await expect(p.locator('.review-photo')).toHaveCount(0)
      await expect(p.getByRole('button', { name: 'Открыть фото 4', exact: true })).toBeFocused()
      const count = await p.locator('dialog img').count()
      const edit = (version: number) =>
        i.api(
          A + '/albums/' + a.id,
          {
            name: a.name,
            fileIds: a.fileIds.slice(0, -version),
            priceMinor: a.priceMinor,
            minMinor: a.minMinor,
            coverId: a.fileIds[0],
          },
          version,
          'PUT',
        )
      await edit(1)
      const before: Post = (await v.api(path))[0]
      const old = await v.raw(url + '/review', { decision: 'approve', revision: 1 }, 2)
      observed.review = { count, state: before.state, revision: before.revision, status: old.status }
      assert.equal(count, 12)
      assert.equal(before.revision, 2)
      assert.equal(before.state, 'needsReview')
      assert.equal(old.status, 412)
      await expect(p.getByRole('button', { name: 'Утвердить' })).toHaveCount(0)
      await p.close()
      await i.api(url + '/submit', { revision: 2 }, before.version)
      const approved = await v.api(url + '/review', { decision: 'approve', revision: 2 }, before.version + 1)
      await edit(2)
      const next: Post = (await v.api(path))[0]
      assert.equal(next.revision, 3)
      assert.equal(next.state, 'needsReview')
      assert.ok(next.version > approved.version)
      const submitted = await i.api(url + '/submit', { revision: 3 }, next.version)
      const [race] = await Promise.all([
        v.raw(url + '/review', { decision: 'approve', revision: 3 }, submitted.version),
        edit(3),
      ])
      assert.ok([200, 412].includes(race.status))
      const latest: Post = (await v.api(path))[0]
      assert.equal(latest.revision, 4)
      assert.equal(latest.state, 'needsReview')
      const ready = await i.api(url + '/submit', { revision: 4 }, latest.version)
      await stop()
      await start({ TEST_CLOCK: new Date(Date.parse(at) + 1000).toISOString() })
      await v.api(url + '/review', { decision: 'approve', revision: 4 }, ready.version, 'POST', 422)
      await delay(1100)
      assert.equal((await v.api(path))[0].state, 'review')
      const updated = await i.api(
        url,
        {
          text: 'Свежие кадры',
          albumId: a.id,
          albumVersion: 4,
          scheduledAt: new Date(Date.parse(at) + 5000).toISOString(),
        },
        ready.version,
        'PUT',
      )
      await i.api(url + '/submit', { revision: 5 }, updated.version)
      await v.api(url + '/review', { decision: 'approve', revision: 5 }, updated.version + 1)
      for (let j = 0; j < 2; j++) {
        await stop()
        await start({ TEST_CLOCK: new Date(Date.parse(at) + 7000).toISOString() })
        await delay(1000)
      }
      const effects = (await m.api(A + '/executions')).filter(
        (e: { result: string }) => e.result === 'published',
      )
      assert.deepEqual(
        effects.map((e: { revision: number }) => e.revision),
        [5],
      )
      await edit(4)
      assert.equal((await v.api(path))[0].revision, 5)
      observed.published = effects.map((e: { revision: number }) => e.revision)
    })
    await clean()
    const owners = await Promise.all(['sasha', 'lera', 'mark'].map(user))
    const keys = owners.map((_, j) => chat(j + 1) + '/draft')
    for (const [i, o] of owners.entries()) {
      await o.api(A + '/shifts/start', {})
      await o.api(chat(i + 1) + '/claim', {}, 1)
    }
    await probe('3 concurrent clients', async () => {
      const times: number[] = [],
        errors: number[] = []
      await Promise.all(
        owners.map(async (o, i) => {
          for (let j = 1; j <= 25; j++) {
            const t = now()
            const r = await o.raw(keys[i], { text: 'bench-' + j }, j, 'PUT')
            if (r.status !== 200) errors.push(r.status)
            await r.arrayBuffer()
            if (j > 5) times.push(now() - t)
          }
        }),
      )
      observed.parallel = {
        clients: 3,
        requests: 75,
        warmup: 15,
        errors: errors.length,
        p95: p95(times),
        samples: times.map((x) => +x.toFixed(2)),
      }
      assert.deepEqual(errors, [])
    })
    await probe('independent database writes', async () => {
      const held = await db.connect()
      await held.query('begin')
      const lock = await held.query(
        "select id from documents where account_id='studio-a' and kind='drafts' and payload->>'chatId'='c01' for update",
      )
      assert.equal(lock.rowCount, 1)
      await held.query('select pg_advisory_xact_lock(41001)')
      const x = owners[0].raw(keys[0], { text: 'A' }, 26, 'PUT')
      let independent = false
      try {
        await expect
          .poll(async () =>
            Number(
              (
                await db.query(
                  "select count(*) n from pg_stat_activity where datname=current_database() and application_name='fandem-api' and wait_event_type='Lock'",
                )
              ).rows[0].n,
            ),
          )
          .toBeGreaterThan(0)
        const y = owners[1].raw(keys[1], { text: 'B' }, 26, 'PUT')
        independent = await Promise.race([y.then((r) => r.ok), delay(1000, false)])
      } finally {
        await held.query('rollback')
        held.release()
      }
      assert.ok((await x).ok)
      const race = await Promise.all(['X', 'Y'].map((text) => owners[0].raw(keys[0], { text }, 27, 'PUT')))
      observed.independent = independent
      observed.sameRecord = race.map((r) => r.status).sort()
      assert.deepEqual(observed.sameRecord, [200, 412])
      assert.equal(independent, true)
    })
    await probe('dispatch and sync benchmark', async () => {
      const p = await client('lera')
      await p.goto(origin + '/tasks')
      await expect(p.locator('h1')).toHaveText('Задачи')
      const sends: number[] = [],
        sync: number[] = []
      let changes = 0,
        reads = 0
      p.on('request', (r) => {
        if (r.method() === 'GET' && r.url().includes('/api/v1/')) reads++
      })
      const shift = owners[1]
      for (let j = 0; j < 13; j++) {
        let t = now()
        const cmd = await shift.api(chat(2) + '/messages', { text: 'Bench ' + j }, 2, 'POST', 202)
        if (j >= 3) sends.push(now() - t)
        while ((await shift.api(A + '/commands/' + cmd.commandId)).state !== 'confirmed') {
          assert.ok(now() - t < 7000)
          await delay(60)
        }
        const title = 'Проверить ' + j
        t = now()
        await owners[2].api(A + '/tasks', {
          title,
          userId: 'lera',
          done: false,
          dueAt: new Date().toISOString(),
        })
        await expect(p.getByText(title, { exact: true })).toBeVisible()
        if (j >= 3) sync.push(now() - t)
        changes++
      }
      const calls = (await owners[2].api(A + '/source')).calls
      observed.dispatch = {
        changes,
        reads,
        calls,
        duplicates: calls - changes,
        sendP95: p95(sends),
        syncP95: p95(sync),
        sends,
        sync,
      }
      assert.equal(calls, changes)
      await p.close()
    })
    await probe('typing and delayed responses', async () => {
      const s = owners[0],
        p = await client('sasha')
      await p.goto(origin + '/inbox?chat=c01')
      const input = p.locator('.composer textarea')
      await expect(input).toBeEnabled()
      let puts = 0,
        posts = 0
      await p.route('**/c01/draft', async (r) => {
        if (r.request().method() === 'PUT') {
          puts++
          const response = await r.fetch()
          await delay(55)
          await r.fulfill({ response })
        } else await r.continue()
      })
      await p.route('**/c01/messages', async (r) => {
        if (r.request().method() === 'POST') {
          posts++
          const response = await r.fetch()
          await delay(1100)
          await r.fulfill({ response })
        } else await r.continue()
      })
      await input.selectText()
      const text = '12345678901234567890',
        begin = now()
      await input.pressSequentially(text, { delay: 20 })
      await expect.poll(async () => (await s.api(keys[0])).text, { timeout: 8500 }).toBe(text)
      await delay(150)
      observed.typing = { puts, elapsedMs: Math.round(now() - begin) }
      const send = p.getByRole('button', { name: 'Отправить в демо' })
      const start = now()
      const req = p.waitForRequest((r) => r.url().endsWith('c01/messages') && r.method() === 'POST')
      await send.click()
      await req
      observed.clickToPostMs = Math.round(now() - start)
      if (await input.isVisible()) await input.fill('B')
      await delay(1750)
      observed.afterA = {
        field: await input.inputValue(),
        stored: (await s.api(keys[0])).text,
        posts,
        calls: (await owners[2].api(A + '/source')).calls,
      }
      await p.reload()
      await expect(input).toHaveValue('B')
      assert.deepEqual(observed.afterA, { field: 'B', stored: 'B', posts: 1, calls: 14 })
      assert.equal(puts - 1, 1)
      assert.equal((await s.api(chat(1) + '/messages')).filter((e: Entry) => e.text === text).length, 1)
      assert.equal(posts, 1)
      assert.equal((await owners[1].api(keys[0])).text, '')
      await p.close()
    })

    await probe('save A in flight, identical B, switch and duplicate click', async () => {
      const p = await client('sasha'),
        s = owners[0]
      await p.goto(origin + '/inbox?chat=c01')
      const input = p.locator('.composer textarea'),
        equal = 'Равные сообщения'
      let resume!: () => void,
        count = 0
      const hold = new Promise<void>((resolve) => {
        resume = resolve
      })
      await p.route('**/c01/draft', async (r) => {
        if (r.request().method() === 'PUT') {
          const response = await r.fetch()
          await hold
          await r.fulfill({ response })
        } else await r.continue()
      })
      p.on('request', (r) => {
        if (r.url().endsWith('c01/messages') && r.method() === 'POST') count++
      })
      await input.fill(equal)
      await p.locator('.send').evaluate((el: HTMLButtonElement) => {
        el.click()
        el.click()
      })
      await expect(input).toHaveValue('')
      await input.fill(equal)
      const contact = ((await s.api(A + '/chats')) as Chat[]).find((x) => x.chatId === 'c01')!
      await p.locator('.convo:not(.selected)').first().click()
      await expect(p.locator('.conversation')).not.toHaveAttribute('data-chat', 'c01')
      resume()
      await expect
        .poll(async () => (await s.api(chat(1) + '/messages')).filter((e: Entry) => e.text === equal).length)
        .toBe(1)
      await p.getByRole('button', { name: contact.displayName, exact: true }).click()
      await expect(input).toHaveValue(equal)
      await expect.poll(async () => (await s.api(keys[0])).text).toBe(equal)
      await p.reload()
      await expect(input).toHaveValue(equal)
      assert.equal(count, 1)
      observed.identical = { posts: count, restored: true }
      await p.close()
    })
    await probe('two tabs, failed save and unknown HTTP result', async () => {
      const p = await client('sasha'),
        other = await p.context().newPage(),
        s = owners[0]
      await Promise.all([p, other].map((t) => t.goto(origin + '/inbox?chat=c01')))
      const input = p.locator('.composer textarea'),
        second = other.locator('.composer textarea')
      await expect(second).toBeEnabled()
      await input.fill('Первая вкладка')
      await expect.poll(async () => (await s.api(keys[0])).text).toBe('Первая вкладка')
      await second.fill('Вторая вкладка')
      await expect(other.getByText('Черновик не сохранён', { exact: false }).first()).toBeVisible()
      await expect(second).toHaveValue('Вторая вкладка')
      assert.equal((await s.api(keys[0])).text, 'Первая вкладка')
      other.once('dialog', (d) => void d.accept())
      await other.getByRole('button', { name: 'Повторить', exact: true }).click()
      await expect.poll(async () => (await s.api(keys[0])).text).toBe('Вторая вкладка')
      await other.close()
      await p.reload()
      await expect(input).toHaveValue('Вторая вкладка')
      let sends = 0
      p.on('request', (r) => {
        if (r.url().endsWith('c01/messages') && r.method() === 'POST') sends++
      })
      await p.route(
        '**/c01/draft',
        async (r) => {
          await delay(400)
          await r.abort()
        },
        { times: 1 },
      )
      await input.fill('Не сохранено A')
      await p.locator('.send').click()
      await input.fill('Не сохранено B')
      await expect(p.getByText(/Не отправлено · Не сохранено A/)).toBeVisible()
      await expect(input).toHaveValue('Не сохранено B')
      await p.getByRole('button', { name: 'Повторить', exact: true }).click()
      await expect.poll(async () => (await s.api(keys[0])).text).toBe('Не сохранено B')
      assert.equal(sends, 0)
      await p.getByRole('button', { name: 'Вернуть в поле' }).click()
      await expect(input).toHaveValue('Не сохранено A\nНе сохранено B')
      await p.route('**/c01/messages', async (r) => {
        if (r.request().method() === 'POST') {
          await r.fetch()
          await r.abort()
        } else await r.continue()
      })
      await input.fill('Принято A')
      await p.locator('.send').click()
      await input.fill('Следующее B')
      await p.getByRole('button', { name: 'Проверить отправку' }).click()
      await expect.poll(async () => (await s.api(keys[0])).text).toBe('Следующее B')
      await expect
        .poll(
          async () =>
            (await s.api(chat(1) + '/messages')).filter((x: Entry) => x.text === 'Принято A').length,
        )
        .toBe(1)
      assert.equal(sends, 1)
      await expect(input).toHaveValue('Следующее B')
      observed.recovery = { conflict: true, failedSaves: 1, posts: sends }
      await p.close()
    })
    await probe('reader position and incoming messages', async () => {
      const op = owners[2],
        p = await client('sasha')
      const gap = async () => {
        await op.api(A + '/source/control', { action: 'gap', chatId: 'c01' })
        await op.api(A + '/source/control', { action: 'sync' })
      }
      for (let j = 0; j < 4; j++) await gap()
      await p.setViewportSize({ width: 1366, height: 625 })
      await p.goto(origin + '/inbox?chat=c01')
      const thread = p.locator('.thread')
      await expect.poll(() => thread.evaluate((n) => n.scrollTop)).toBeGreaterThan(50)
      await thread.evaluate((n) => {
        n.scrollTop = 0
      })
      await delay(150)
      const n = await thread.locator('article').count()
      await gap()
      await expect.poll(() => thread.locator('article').count()).toBeGreaterThan(n)
      assert.equal(await thread.evaluate((n) => n.scrollTop), 0)
      await thread.evaluate((n) => {
        n.scrollTop = n.scrollHeight
      })
      await delay(150)
      const n2 = await thread.locator('article').count()
      await gap()
      await expect.poll(() => thread.locator('article').count()).toBeGreaterThan(n2)
      await expect
        .poll(() => thread.evaluate((n) => n.scrollHeight - n.clientHeight - n.scrollTop))
        .toBeLessThan(3)
      observed.scroll = { reading: true, follow: true }
      await p.close()
    })
  }
} finally {
  await browser.close()
  await stop()
  await db.end()
  mkdirSync('evidence/revision', { recursive: true })
  writeFileSync(
    'evidence/revision/' + dataset + (process.argv.includes('--before') ? '-before' : '-after') + '.json',
    JSON.stringify({ dataset, observed, failed }, null, 2) + '\n',
  )
  console.log(JSON.stringify(observed, (k, v) => (k === 'samples' ? undefined : v)))
}
assert.deepEqual(failed, [])
