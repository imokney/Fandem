import { execFileSync } from 'node:child_process'
import { startS3 } from './s3-service.ts'
import { ui } from '../packages/contracts/index.ts'
import sharp from 'sharp'
import { cpus, totalmem } from 'node:os'
import { chromium, expect, type Page } from '@playwright/test'
import pg from 'pg'
import { generate } from 'selfsigned'
import { Secret, TOTP } from 'otpauth'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { createServer } from 'node:https'
import { request } from 'node:http'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
if (!process.env.TEST_DATABASE_URL) process.loadEnvFile('.env')
const url = new URL(process.env.TEST_DATABASE_URL!)
if (
  url.search ||
  url.hash ||
  !['127.0.0.1', 'localhost'].includes(url.hostname) ||
  !/^\/fandem_test(_[a-z0-9]+)*$/.test(url.pathname)
)
  throw Error('Local test database required')
const suffix = Date.now().toString(),
  name = 'fandem_staging_test_' + suffix,
  root = resolve('.local/staging-' + suffix),
  mail = resolve(root, 'mail')
const host = '127.0.0.1',
  port = Number(process.env.FD_PILOT_PORT || 4297),
  origin = 'https://' + host + ':' + port,
  base = origin + '/api/v1'
const native = new URL('/postgres', url)
const admin = new pg.Client({ connectionString: native.href })
await admin.connect()
await admin.query('create database ' + name)
url.pathname = '/' + name
const db = new pg.Pool({ connectionString: url.href })
const env: NodeJS.ProcessEnv = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      ([k]) =>
        !/^(TEST_|DEMO_|APP_|SMTP_|S3_|IN_CONTAINER|DATABASE_|MFA_|PAUSE_|TRUSTED_PROXY|MEDIA_|MAIL_)/.test(
          k,
        ),
    ),
  ),
  PORT: String(port - 1),
  APP_MODE: 'staging',
  APP_ORIGIN: origin,
  METRICS_DIR: resolve(root, 'metrics'),
  BACKUP_DIR: resolve(root, 'copies'),
  MAIL_DIR: mail,
  MEDIA_ROOT: resolve(root, 'media'),
  DATABASE_URL: url.href,
  MFA_KEY: randomBytes(32).toString('hex'),
  LOG_LEVEL: 'silent',
}
const password = randomBytes(16).toString('hex')
const owner = 'owner@example.test'
const run = (file: string, args: string[] = []) =>
  spawn(process.execPath, [file, ...args], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
const boot = async () => {
  const p = run('apps/api/bootstrap.ts', [owner])
  let error = ''
  p.stderr.on('data', (s) => (error += s))
  const [code] = await once(p, 'exit')
  if (code && !error.includes('Приглашение уже выдано')) throw Error('Bootstrap failed ' + error.slice(-400))
  return code
}
const keys = await generate([{ name: 'commonName', value: host }], {
  keySize: 2048,
  algorithm: 'sha256',
  extensions: [{ name: 'subjectAltName', altNames: [{ type: 7, ip: host }] }],
})
const proxy = createServer({ cert: keys.cert, key: keys.private }, (req, res) => {
  const upstream = request(
    { hostname: host, port: port - 1, method: req.method, path: req.url, headers: req.headers },
    (reply) => {
      res.writeHead(reply.statusCode!, reply.headers)
      reply.pipe(res)
      reply.on('error', () => res.destroy())
    },
  )
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502)
    res.end()
  })
  res.on('close', () => upstream.destroy())
  req.pipe(upstream)
})
proxy.listen(port, host)
await once(proxy, 'listening')
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'chrome' : undefined })
const errors: string[] = []
const page = async () => {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 1440, height: 900 },
  })
  const p = await context.newPage()
  p.setDefaultTimeout(7500)
  p.on('pageerror', (e) => {
    errors.push(e.name)
    console.error(e.message.slice(0, 120))
  })
  p.on('response', (r) => {
    if (r.status() >= 400 && !(r.status() === 401 && r.url() === base + '/me'))
      console.log('HTTP', r.status(), new URL(r.url()).pathname)
  })
  return p
}
const [lead, sasha, lera] = await Promise.all([page(), page(), page()])
let api: ReturnType<typeof run> | undefined
async function start() {
  const child = run('apps/api/main.ts')
  api = child
  child.stderr.on('data', (s) => console.error(s.toString().slice(-460)))
  await expect
    .poll(async () => (await lead.request.get(base + '/ready').catch(() => undefined))?.status(), {
      timeout: 18000,
    })
    .toBe(200)
}
async function stop() {
  if (api && api.exitCode === null && !api.killed) {
    api.kill()
    await once(api, 'exit')
  }
}
async function link(email: string, except = '') {
  for (let i = 0; i < 60; i++) {
    const files = await readdir(mail)
    for (const f of files) {
      const letter = JSON.parse(await readFile(resolve(mail, f), 'utf8'))
      const target = letter.text.split('\n')[1] as string
      if (letter.to === email && target !== except && target.startsWith(origin + '/')) return target
    }
    await delay(50)
  }
  throw Error('No matching message')
}
const btn = (p: Page, title: string) => p.getByRole('button', { name: title, exact: true }).first().click()
const input = (p: Page, k: string, v: string) =>
  p
    .locator('[name="' + k + '"]')
    .first()
    .fill(v)
const nav = (p: Page, title: string) =>
  p.locator('.nav').getByRole('button', { name: title, exact: true }).click()
const pilot = async (p: Page, action: string, data: object = {}, status = 200) => {
  const r = await p.request.post(base + '/pilot/' + action, { headers: { Origin: origin }, data })
  if (r.status() !== status) console.error(action, r.status(), (await r.json()).message)
  expect(r.status()).toBe(status)
  return (await r.json()).data
}
const me = async (p: Page) => (await (await p.request.get(base + '/me')).json()).data
const enroll = async (p: Page, email: string, user: string) => {
  await p.goto(await link(email))
  await input(p, 'email', email)
  await input(p, 'name', user)
  await input(p, 'password', password)
  await btn(p, 'Принять приглашение')
}
const invite = async (email: string, rate: number) => {
  await btn(lead, 'Пригласить')
  await input(lead, 'email', email)
  await input(lead, 'rate', String(rate))
  await btn(lead, 'Отправить приглашение')
  await expect(lead.locator('dialog')).toHaveCount(0)
  await expect(lead.getByText(email, { exact: true })).toBeVisible()
}
const useS3 = process.argv.includes('--s3')
let s3: Awaited<ReturnType<typeof startS3>> | undefined
const report: Record<string, unknown> = { backend: useS3 ? 'Moto S3' : 'disk' }
const encoder = process.env.FD_FFMPEG
const frames: { file: string; at: number }[] = []
let endSegment: (() => Promise<void>) | undefined
async function focus(p?: Page) {
  if (!encoder) return
  if (endSegment) await endSegment()
  endSegment = undefined
  if (!p) return
  const cdp = await p.context().newCDPSession(p)
  const pending: Promise<void>[] = []
  cdp.on('Page.screencastFrame', ({ data, sessionId }) => {
    const file = 'video' + frames.length + '.jpg'
    frames.push({ file, at: Date.now() })
    pending.push(writeFile(resolve(root, file), Buffer.from(data, 'base64')))
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
  })
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90 })
  endSegment = async () => {
    await delay(700)
    await cdp.send('Page.stopScreencast')
    await cdp.detach()
    await Promise.all(pending)
  }
}
async function encode() {
  if (!encoder) return
  await focus()
  const manifest = []
  for (let i = 0, t = frames[0].at; t < frames.at(-1)!.at + 1200; t += 40) {
    while (i + 1 < frames.length && frames[i + 1].at <= t) i++
    manifest.push("file '" + frames[i].file + "'")
  }
  await writeFile(resolve(root, 'frames.txt'), manifest.join('\n') + '\n')
  execFileSync(
    encoder,
    [
      '-loglevel',
      'error',
      '-y',
      '-f',
      'concat',
      '-safe',
      '1',
      '-i',
      'frames.txt',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '19',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      resolve('.local/Fandem-0.2.mp4'),
    ],
    { cwd: root, windowsHide: true },
  )
}
const visual = async (p: Page, screen: string) => {
  await p.emulateMedia({ reducedMotion: 'reduce' })
  for (const theme of ['light', 'dark']) {
    await p.evaluate((t) => {
      document.documentElement.dataset.theme = t
    }, theme)
    for (const [width, height] of [
      [320, 720],
      [390, 844],
      [768, 1024],
      [1366, 768],
      [1440, 900],
      [1920, 1080],
    ]) {
      await p.setViewportSize({ width, height })
      await p.evaluate(
        () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
      )
      const overflow = await p.evaluate(() =>
        Array.from(
          document.querySelectorAll<HTMLElement>(
            '.fd-entry,.workspace,.content,.page,.card,dialog,.fd-person',
          ),
        )
          .filter((x) => x.scrollWidth > x.clientWidth + 3 && x.clientWidth)
          .map((x) => x.className),
      )
      if (overflow.length) console.log('layout', screen, theme, width, overflow)
      await p.screenshot({
        path: resolve(root, screen + '-' + theme + '-' + width + '.png'),
        animations: 'disabled',
      })
      checks.push({ screen, theme, width, height, overflow })
    }
  }
  await p.setViewportSize({ width: 1440, height: 900 })
  await p.evaluate(() => {
    document.documentElement.dataset.theme = 'light'
  })
  await p.emulateMedia({ reducedMotion: 'no-preference' })
}
const checks: { screen: string; theme: string; width: number; height: number; overflow: string[] }[] = []
try {
  if (useS3) {
    s3 = await startS3()
    Object.assign(env, s3.app)
  }
  await mkdir(root, { recursive: true })
  await mkdir(env.METRICS_DIR!)
  await mkdir(env.BACKUP_DIR!)
  expect((await Promise.all([boot(), boot()])).sort()).toEqual([0, 1])
  await start()
  expect((await db.query('select * from organizations')).rowCount).toBe(0)
  expect((await lead.request.get(base + '/demo/profiles')).status()).toBe(404)
  await lead.goto(origin)
  await expect(lead.getByText('Вход в Fandem')).toBeVisible()
  await lead.screenshot({ path: '.local/pilot-login.png' })
  if (process.env.FD_PILOT_VISUAL) await visual(lead, 'login')
  await enroll(lead, owner, 'Анна')
  const secret = await lead.locator('[data-setup]').innerText()
  const totp = new TOTP({ secret: Secret.fromBase32(secret) })
  expect((await lead.request.get(base + '/me')).status()).toBe(401)
  await input(lead, 'code', totp.generate())
  await btn(lead, 'Подтвердить')
  await expect(lead.locator('.fd-codes code')).toHaveCount(8)
  const codes = await lead.locator('.fd-codes code').allInnerTexts()
  await btn(lead, 'Коды сохранены')
  await expect(lead.getByText('Создайте агентство')).toBeVisible()
  await input(lead, 'name', 'Север')
  await btn(lead, 'Создать агентство')
  await expect(lead.getByText('Добавьте первую модель')).toBeVisible()
  await input(lead, 'name', 'Модель A')
  await btn(lead, 'Создать аккаунт')
  await nav(lead, 'Аккаунты')
  await btn(lead, 'Добавить модель')
  await input(lead, 'name', 'Модель B')
  await btn(lead, 'Сохранить')
  await expect(lead.getByText('Модель B', { exact: true })).toBeVisible()
  const org = (await me(lead)).organization as string
  await pilot(lead, 'createAccount', { org, name: 'Модель C', channel: 'csv' })
  await nav(lead, 'Команда')
  const se = 'sasha@example.test',
    le = 'lera@example.test'
  await focus(lead)
  await invite(se, 5)
  await invite(le, 10)
  await delay(400)
  await lead.screenshot({ path: '.local/pilot-team.png' })
  await focus()
  if (process.env.FD_PILOT_VISUAL) await visual(lead, 'team')
  await Promise.all([enroll(sasha, se, 'Саша'), enroll(lera, le, 'Лера')])
  for (const p of [sasha, lera]) {
    await expect(p.locator('.nav')).toBeVisible()
    const view = await me(p)
    expect(view.accounts.map((x: { id: string }) => x.id)).toEqual(['model-1'])
    expect(view.role).toBe('operator')
    expect(view.organization).toBe(org)
    expect((await p.request.get(base + '/org/' + org + '/accounts/model-2/source')).status()).toBe(404)
  }
  console.log('PASS enrollment, HTTPS, MFA, agency, models and two employees')
  report.onboarding = { sessions: 3, accounts: 3, agency: 'Север', recovery: codes.length }
  const orgApi = base + '/org/' + org,
    acct = orgApi + '/accounts/model-1'
  const read = async (p: Page, path: string) => {
    const r = await p.request.get(acct + path)
    expect(r.status(), path).toBe(200)
    return (await r.json()).data
  }
  const post = async (p: Page, path: string, data: object = {}, v = 1, key: string = crypto.randomUUID()) =>
    p.request.post(acct + path, {
      data,
      headers: { Origin: origin, 'If-Match': '"' + v + '"', 'Idempotency-Key': key },
    })
  const personalize = async (p: Page, preset: string, theme: string) => {
    await btn(p, 'Настроить интерфейс')
    await p.locator('.presets button').filter({ hasText: preset }).click()
    await btn(p, theme)
    await btn(p, 'Готово')
    const cfg = async () => (await (await p.request.get(orgApi + '/me/preferences')).json()).data.config
    await expect.poll(async () => (await cfg()).mode).toBe(preset === 'Фокус' ? 0 : 2)
    await expect.poll(async () => (await cfg()).theme).toBe(theme === 'Тёмная' ? 'dark' : 'light')
    await p.reload()
    await expect(p.locator('html')).toHaveAttribute('data-theme', theme === 'Тёмная' ? 'dark' : 'light')
    await btn(p, 'Начать смену')
    await expect(p.locator('.convos .convo')).toHaveCount(12)
  }
  await focus(sasha)
  await Promise.all([personalize(sasha, 'Фокус', 'Тёмная'), personalize(lera, 'Максимум', 'Светлая')])
  const image = async (i: number) =>
    sharp({ create: { width: 360, height: 200, channels: 3, background: { r: i, g: 50, b: 230 } } })
      .png()
      .toBuffer()
  const upload = async (p: Page, path: string, i: number, expected = 200) => {
    const r = await p.request.post(path + '/files', {
      multipart: { file: { name: 'training.png', mimeType: 'image/png', buffer: await image(i) } },
      headers: { Origin: origin, 'Idempotency-Key': crypto.randomUUID() },
    })
    expect(r.status(), 'file upload').toBe(expected)
    return (await r.json()).data?.id as string
  }
  const file = await upload(lead, acct, 1)
  const fileUrl = acct + '/files/' + file
  expect((await sasha.request.get(fileUrl)).status()).toBe(200)
  expect((await sasha.request.get(fileUrl + '?preview=1')).headers()['content-type']).toContain('image/webp')
  const firstKey = crypto.randomUUID()
  const race = await Promise.all([
    post(sasha, '/chats/c01/claim', {}, 1, firstKey),
    post(lera, '/chats/c01/claim'),
  ])
  expect(race.map((r) => r.status()).sort()).toEqual([200, 412])
  const chat = race[0].ok() ? 'c01' : 'c02'
  if (chat === 'c02') expect((await post(sasha, '/chats/c02/claim')).status()).toBe(200)
  const chatUrl = '/chats/' + chat
  for (const p of [sasha, lera])
    await p
      .locator('.convos')
      .getByRole('button', { name: chat === 'c01' ? 'Алекс' : 'Дана', exact: true })
      .click()
  const privateText = 'Только мой черновик!'
  let drafts = 0
  sasha.on('request', (r) => {
    if (r.url().endsWith(chatUrl + '/draft') && r.method() === 'PUT') drafts++
  })
  await sasha.locator('#message').pressSequentially(privateText, { delay: 16 })
  await expect.poll(async () => (await read(sasha, chatUrl + '/draft')).text).toBe(privateText)
  expect(drafts).toBe(1)
  await btn(sasha, 'Передать чат')
  await sasha.locator('dialog textarea').fill('Нужна подборка')
  await btn(sasha, 'Передать')
  await expect(lera.getByText('Для команды · Нужна подборка')).toBeVisible()
  expect((await read(lera, chatUrl + '/draft')).text).toBe('')
  expect(JSON.stringify(await read(lera, '/chats'))).not.toContain(privateText)
  const reply = 'Добрый день! Уже выбираю фотографии.',
    next = 'Подготовила второе сообщение'
  await focus(lera)
  const box = lera.locator('#message')
  await box.fill(reply)
  const dispatched = lera.waitForRequest(
    (r) => r.method() === 'POST' && r.url() === acct + chatUrl + '/messages',
  )
  await btn(lera, 'Отправить в учебный канал')
  await expect(box).toHaveValue('')
  await box.fill(next)
  await expect(lera.locator('.thread .bubble').getByText(reply, { exact: true })).toHaveCount(1)
  await expect.poll(async () => (await read(lera, chatUrl + '/draft')).text).toBe(next)
  await expect(box).toHaveValue(next)
  expect((await db.query('select * from provider_receipts')).rowCount).toBe(1)
  const submission = await dispatched
  const sendKey = submission.headers()['idempotency-key']
  const changeOther = async (accounts: string[]) =>
    pilot(lead, 'member', {
      org,
      id: (await me(lera)).id,
      role: 'operator',
      accounts,
      denied: [],
      reason: 'Смена второй карточки',
      active: true,
    })
  await changeOther(['model-1', 'model-2'])
  await changeOther(['model-1'])
  const retried = await lera.request.post(submission.url(), {
    headers: { Origin: origin, 'Idempotency-Key': sendKey, 'If-Match': submission.headers()['if-match'] },
    data: submission.postDataJSON(),
  })
  expect(retried.status()).toBe(202)
  const receipt = (await read(lera, chatUrl + '/draft?submission=' + sendKey)).receipt
  expect(receipt.commandId).toBe((await retried.json()).data.commandId)
  expect(
    (
      await db.query(
        "select count(*)::int as n from documents where kind='commands' and org_id=$1 and account_id='model-1'",
        [org],
      )
    ).rows[0].n,
  ).toBe(1)
  await lera.screenshot({ path: '.local/pilot-chat.png' })
  console.log('PASS presets, race, single draft save, transfer, receipt and new draft')
  const sid = (await read(lera, '/shifts'))[0].id as string
  const leraId = (await me(lera)).id as string,
    sashaId = (await me(sasha)).id as string
  const money = async (refund: boolean, value: string, external: string) => {
    await btn(lead, 'Учебная операция')
    if (refund) await lead.locator('dialog select').first().selectOption('Refund')
    else await lead.locator('[name=shiftId]').selectOption(sid)
    await input(lead, 'amount', value)
    await input(lead, 'externalId', external)
    await btn(lead, 'Провести операцию')
    await expect(lead.locator('dialog')).toHaveCount(0)
    await expect(lead.getByText(external, { exact: true }).first()).toBeVisible()
  }
  await focus(lead)
  await nav(lead, 'Финансы')
  await money(false, '40', 'sale40')
  expect(
    (
      await post(lead, '/members/' + leraId + '/rates', {
        bps: 2500,
        startsAt: new Date(Date.now() + 1600).toISOString(),
      })
    ).status(),
  ).toBe(200)
  await delay(1650)
  await money(true, '10', 'refund10')
  await pilot(lead, 'trainingRefund', {
    org,
    id: 'model-1',
    externalId: 'refund10',
    amountMinor: 1000,
    parentId: 'sale40',
  })
  await pilot(
    lead,
    'trainingRefund',
    { org, id: 'model-1', externalId: 'refund11', amountMinor: 3001, parentId: 'sale40' },
    409,
  )
  const ledger = await read(lead, '/ledger')
  expect(ledger).toHaveLength(2)
  expect(ledger.map((r: { earningsMinor: number }) => r.earningsMinor)).toEqual([400, -100])
  const csv = [
    'account,external_id,kind,parent_id,occurred_at,currency,amount_minor',
    ...ledger.map(
      (r: { id: string; kind: string; parentId?: string; occurredAt: string; amountMinor: number }) =>
        ['model-1', r.id, r.kind, r.parentId || '', r.occurredAt, 'USD', r.amountMinor].join(','),
    ),
  ].join('\n')
  const preview = await lead.request.post(acct + '/imports', {
    multipart: { file: { name: 'check.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) } },
    headers: { Origin: origin, 'Idempotency-Key': crypto.randomUUID() },
  })
  const rec = (await preview.json()).data
  expect(rec.duplicates).toBe(2)
  expect((await post(lead, '/imports/' + rec.id + '/confirm', {}, rec.version)).status()).toBe(200)
  expect((await read(lead, '/ledger')).length).toBe(2)
  await focus(lera)
  await nav(lera, 'Смены')
  lera.once('dialog', (d) => d.accept())
  await btn(lera, 'Завершить смену')
  const result = lera.getByRole('dialog', { name: 'Итоги смены' })
  await expect(result.locator('.shift-money dd')).toHaveText(['$30', '$3'])
  await expect(result.locator('.shift-stats dd').first()).toHaveText('1')
  await delay(1350)
  await lera.screenshot({ path: '.local/pilot-shift.png' })
  await encode()
  await lera.keyboard.press('Escape')
  await btn(lera, 'Итоги')
  await expect(result.locator('.shift-money dd')).toHaveText(['$30', '$3'])
  console.log('PASS sale, changed rate, partial refund, CSV replay, net $30 and commission $3')
  report.shift = {
    claim: race.map((r) => r.status()).sort(),
    draftWrites: drafts,
    visibleOtherDraft: false,
    receipts: 1,
    net: 3000,
    earnings: 300,
    duplicates: rec.duplicates,
  }
  expect((await post(sasha, '/chats/c03/claim')).status()).toBe(200)
  await btn(sasha, 'Даниэль')
  await expect(sasha.locator('#message')).toBeEnabled()
  await nav(lead, 'Команда')
  await lead.locator('.fd-person').filter({ hasText: 'Саша' }).getByText('Изменить доступ').click()
  await lead.locator('input[name=accounts][value=model-1]').uncheck()
  await input(lead, 'reason', 'Завершение назначения')
  await btn(lead, 'Сохранить')
  await expect(sasha.getByText('Нет доступных аккаунтов')).toBeVisible()
  expect((await post(sasha, '/chats/c01/claim', {}, 1, firstKey)).status()).toBe(404)
  expect((await read(lead, '/chats')).find((c: { chatId: string }) => c.chatId === 'c03').shiftId).toBeFalsy()
  expect((await read(lead, '/shifts')).find((x: { userId: string }) => x.userId === sashaId).state).toBe(
    'closed',
  )
  expect((await me(lera)).accounts).toHaveLength(1)
  console.log('PASS live revocation and stale command denial')
  for (const path of [fileUrl, fileUrl + '?preview=1', acct + '/events', acct + '/fans'])
    expect((await sasha.request.get(path)).status()).toBe(404)
  const files = [file]
  for (let i = 2; i <= 12; i++) files.push(await upload(lead, acct, i))
  const album = (n: number) => ({
    name: 'Север · серия',
    fileIds: files.slice(0, n),
    priceMinor: 2400,
    minMinor: 1900,
    coverId: files[0],
  })
  const albumId = (await (await post(lead, '/albums', album(12))).json()).data.id as string
  const headers = (v = 1, key: string = crypto.randomUUID()) => ({
    Origin: origin,
    'If-Match': '"' + v + '"',
    'Idempotency-Key': key,
  })
  const change = async (v: number, n: number) =>
    expect(
      (await lead.request.put(acct + '/albums/' + albumId, { headers: headers(v), data: album(n) })).status(),
    ).toBe(200)
  const story = {
    albumId,
    albumVersion: 1,
    scheduledAt: new Date(Date.now() + 6500).toISOString(),
    text: 'Публикация Севера',
  }
  const storyId = (await (await post(lead, '/posts', story)).json()).data.id as string
  const submit = async (revision: number, v: number) =>
    expect((await post(lead, '/posts/' + storyId + '/submit', { revision }, v)).status()).toBe(200)
  const approve = async (revision: number, v: number, status = 200) =>
    expect(
      (await post(lead, '/posts/' + storyId + '/review', { revision, decision: 'approve' }, v)).status(),
    ).toBe(status)
  await submit(1, 1)
  await change(1, 11)
  await approve(1, 2, 412)
  await change(2, 12)
  await submit(3, 4)
  await approve(3, 5)
  await change(3, 11)
  const jobs = async () =>
    (
      await db.query(
        "select payload->>'state' state from documents where org_id=$1 and kind='jobs' and payload->>'objectId'=$2 order by created_at",
        [org, storyId],
      )
    ).rows.map((r) => r.state)
  expect(await jobs()).toEqual(['cancelled'])
  await submit(4, 7)
  await approve(4, 8)
  const csvOnly = orgApi + '/accounts/model-3'
  for (const path of ['/shifts/start', '/source/control'])
    expect([403, 404]).toContain(
      (await lead.request.post(csvOnly + path, { headers: headers(), data: {} })).status(),
    )
  const manual = await pilot(lead, 'manualSale', {
    org,
    id: 'model-3',
    externalId: 'sale40',
    amountMinor: 250,
  })
  expect(manual.provenance).toBe('manual')
  if (process.env.FD_PILOT_VISUAL) {
    for (const section of ui.navigation) {
      await lead.goto(origin + section.route)
      await expect(lead.locator('main[data-view="' + section.id + '"]')).toBeVisible()
      await delay(400)
      if (['accounts', 'settings', 'money'].includes(section.id)) await visual(lead, section.id)
      else await lead.screenshot({ path: resolve(root, section.id + '.png'), animations: 'disabled' })
    }
    expect(checks.filter((c) => c.overflow.length)).toEqual([])
    report.visual = { sections: ui.navigation.length, checks }
    console.log('Visual', checks.length, 'at', root)
  }
  const other = await page(),
    later = await page()
  const address = 'content@example.test'
  const issue = async (email: string, role = 'content') => {
    const { delivery } = await pilot(lead, 'invite', {
      org,
      email,
      role,
      accounts: ['model-1'],
      denied: ['upload'],
    })
    expect(delivery).toBe('captured')
    const invite = (
      await db.query('select id from invitations where email=$1 and org_id=$2 and revoked is null', [
        email,
        org,
      ])
    ).rows[0]
    const letter = JSON.parse(await readFile(resolve(mail, invite.id + '.json'), 'utf8'))
    return { id: invite.id as string, token: letter.text.split('#')[1].split('\n')[0] as string }
  }
  const first = await issue(address)
  const accept = { email: address, name: 'Контент', password }
  await db.query("update invitations set expires=now()-interval '1 minute' where id=$1", [first.id])
  await pilot(other, 'redeem', { ...accept, token: first.token }, 409)
  await pilot(lead, 'resend', { org, id: first.id })
  const second = await link(address, origin + '/invite#' + first.token)
  await pilot(other, 'redeem', { ...accept, token: first.token }, 409)
  const secondId = (
    await db.query('select id from invitations where email=$1 and revoked is null', [address])
  ).rows[0].id
  await pilot(lead, 'cancelInvite', { org, id: secondId })
  await pilot(other, 'redeem', { ...accept, token: second.split('#')[1] }, 409)
  const third = await issue(address)
  const pair = await Promise.all(
    [other, later].map((p) =>
      p.request.post(base + '/pilot/redeem', {
        headers: { Origin: origin },
        data: { ...accept, token: third.token },
      }),
    ),
  )
  expect(pair.map((r) => r.status()).sort()).toEqual([200, 409])
  const content = pair[0].ok() ? other : later
  const backup = content === later ? other : later
  expect((await me(content)).denied).toEqual(['upload'])
  expect((await db.query('select * from logins where email=$1', [address])).rowCount).toBe(1)
  const challenge = await pilot(backup, 'login', { email: owner, password })
  await pilot(backup, 'factor', { challenge: challenge.challenge, code: codes[0] })
  expect((await pilot(lead, 'profile')).devices).toHaveLength(2)
  await pilot(lead, 'disconnect', { org, id: 'others' })
  expect(await me(backup)).toBeUndefined()
  const again = await pilot(backup, 'login', { email: owner, password })
  await pilot(backup, 'factor', { challenge: again.challenge, code: codes[0] }, 401)
  await pilot(backup, 'factor', { challenge: again.challenge, code: codes[1] })
  await pilot(backup, 'logout')
  const unknown = await pilot(backup, 'forgot', { email: 'absent@example.test' })
  expect(await pilot(backup, 'forgot', { email: address })).toEqual(unknown)
  const resetLink = await link(address, origin + '/invite#' + first.token)
  const resetId = (await db.query("select id from invitations where email=$1 and purpose='reset'", [address]))
    .rows[0].id
  expect(resetLink.startsWith(origin)).toBeTruthy()
  await expect.poll(async () => (await readdir(mail)).includes(resetId + '.json')).toBe(true)
  const reset = JSON.parse(await readFile(resolve(mail, resetId + '.json'), 'utf8')).text.split(
    '\n',
  )[1] as string
  const newPass = randomBytes(16).toString('hex')
  await backup.goto(reset)
  await input(backup, 'email', address)
  await input(backup, 'password', newPass)
  await btn(backup, 'Сохранить пароль')
  await expect(backup.getByText('Пароль обновлён. Войдите снова.')).toBeVisible()
  expect(await me(content)).toBeUndefined()
  await pilot(content, 'reset', { email: address, password, token: reset.split('#')[1] }, 409)
  await pilot(content, 'login', { email: address, password }, 401)
  await pilot(content, 'login', { email: address, password: newPass })
  await pilot(content, 'password', { org, password: newPass, next: password })
  await pilot(content, 'disconnect', { org, id: 'all' })
  expect(await me(content)).toBeUndefined()
  expect(
    (
      await lead.request.post(base + '/pilot/createOrg', {
        headers: { Origin: 'https://example.test' },
        data: { org, name: 'bad', timezone: 'UTC' },
      })
    ).status(),
  ).toBe(403)
  console.log(
    'PASS expiry, revoke, reissue, concurrent redemption, recovery replay, devices and password reset',
  )
  report.identity = {
    parallel: pair.map((r) => r.status()).sort(),
    replayedCode: 401,
    expired: 409,
    resetReplay: 409,
    wrongOrigin: 403,
  }
  const model = await page(),
    manager = await page()
  const join = async (p: Page, email: string, role: string) => {
    const inv = await issue(email, role)
    const r = await pilot(p, 'redeem', { email, token: inv.token, password, name: role })
    if (r.challenge) {
      expect(await me(p)).toBeUndefined()
      await pilot(p, 'factor', {
        challenge: r.challenge,
        code: new TOTP({ secret: Secret.fromBase32(r.setup) }).generate(),
      })
    }
    expect((await me(p)).role).toBe(role)
  }
  await join(model, 'model@example.test', 'model')
  await join(manager, 'manager@example.test', 'manager')
  expect((await model.request.get(acct + '/chats')).status()).toBe(403)
  expect((await manager.request.get(acct + '/ledger/export')).status()).toBe(403)
  await pilot(content, 'login', { email: address, password })
  await upload(content, acct, 100, 403)
  const updatedMember = {
    org,
    id: (await me(content)).id,
    role: 'operator',
    accounts: ['model-1'],
    denied: ['send'],
    reason: 'Ограничить отправку',
    active: true,
  }
  await pilot(lead, 'member', updatedMember)
  expect(await me(content)).toBeUndefined()
  await pilot(content, 'login', { email: address, password })
  expect((await me(content)).role).toBe('operator')
  expect((await post(content, '/shifts/start')).status()).toBe(200)
  expect((await post(content, '/chats/c04/claim')).status()).toBe(200)
  expect((await post(content, '/chats/c04/messages', { text: 'Запрещено' }, 2)).status()).toBe(403)
  await pilot(lead, 'member', { ...updatedMember, active: false })
  expect(await me(content)).toBeUndefined()
  await pilot(lead, 'member', { ...updatedMember, role: 'content', denied: ['upload'] })
  await pilot(content, 'login', { email: address, password })
  expect((await me(content)).accounts).toHaveLength(1)
  await pilot(content, 'logout')
  await expect.poll(jobs, { timeout: 14000 }).toEqual(['cancelled', 'done'])
  const published = (await read(lead, '/posts'))[0]
  expect(published.state).toBe('published')
  expect(published.fileIds.length).toBe(11)
  report.publication = { files: 11, previous: 'cancelled', state: published.state }
  console.log('PASS five roles, scoped media, 12 to 11 attachments, approval and cancellation')
  await lead.goto('about:blank')
  await pilot(lead, 'createOrg', { org, name: 'Юг', timezone: 'UTC' })
  const south = (await me(lead)).organization as string
  expect(south).not.toBe(org)
  const southApi = base + '/org/' + south + '/accounts/model-1'
  await pilot(lead, 'createAccount', { org: south, name: 'Другая модель', channel: 'training' })
  await pilot(lead, 'createAccount', { org: south, name: 'Архив', channel: 'none' })
  await pilot(lead, 'account', { org: south, id: 'model-2', archive: true })
  console.log('south created')
  const y = await upload(lead, southApi, 222)
  // Force the local metadata identifiers to collide. Each object retains its own physical key.
  await db.query(
    "update documents set id=$1,payload=jsonb_set(payload,'{id}',to_jsonb($1::text)) where org_id=$2 and kind='files' and id=$3",
    [file, south, y],
  )
  const sameKey = crypto.randomUUID()
  const task = async (path: string, title: string) =>
    lead.request.post(path + '/tasks', {
      headers: headers(1, sameKey),
      data: {
        title,
        done: false,
        userId: (await me(lead)).id,
        dueAt: new Date(Date.now() + 3600000).toISOString(),
      },
    })
  expect((await task(southApi, 'Только Юг')).status()).toBe(200)
  for (const path of [
    fileUrl,
    fileUrl + '?preview=1',
    acct + '/fans/export',
    acct + '/chats',
    acct + '/ledger/export',
    acct + '/audit',
    acct + '/events',
  ])
    expect((await lead.request.get(path)).status()).toBe(403)
  expect((await (await lead.request.get(southApi + '/files/' + file)).body()).equals(await image(222))).toBe(
    true,
  )
  expect(await (await lead.request.get(southApi + '/ledger/export')).text()).not.toContain('sale40')
  expect(await (await lead.request.get(southApi + '/chats')).text()).not.toContain(reply)
  console.log('overlapping file verified')
  const extra = await page()
  await pilot(lead, 'invite', { org: south, email: le, role: 'content', accounts: ['model-1'] })
  const invitation = (await db.query('select id from invitations where org_id=$1 and email=$2', [south, le]))
    .rows[0]
  const token = JSON.parse(await readFile(resolve(mail, invitation.id + '.json'), 'utf8'))
    .text.split('#')[1]
    .split('\n')[0]
  await pilot(extra, 'redeem', { token, email: le, password })
  expect((await me(extra)).id).toBe(leraId)
  expect((await me(extra)).role).toBe('content')
  expect((await me(lera)).role).toBe('operator')
  await lead.goto(origin + '/tasks')
  await expect(lead.getByText('Только Юг', { exact: true })).toBeVisible()
  await btn(lead, 'Агентство и профиль')
  await lead.locator('.pop button').filter({ hasText: 'Север' }).click()
  await expect.poll(async () => (await me(lead))?.organization).toBe(org)
  expect((await task(acct, 'Только Север')).status()).toBe(200)
  expect(JSON.stringify(await read(lead, '/tasks'))).not.toContain('Только Юг')
  expect((await (await lead.request.get(fileUrl)).body()).equals(await image(1))).toBeTruthy()
  expect((await lead.request.get(southApi + '/files/' + file)).status()).toBe(403)
  const blocker = await db.connect()
  await blocker.query('begin')
  await blocker.query('select pg_advisory_xact_lock(hashtextextended($1,41001))', [org])
  try {
    const r = await extra.request.put(base + '/org/' + south + '/me/preferences', {
      headers: headers(
        (await (await extra.request.get(base + '/org/' + south + '/me/preferences')).json()).data.version,
      ),
      data: (await (await extra.request.get(base + '/org/' + south + '/me/preferences')).json()).data.config,
      timeout: 3000,
    })
    expect(r.status()).toBe(200)
  } finally {
    await blocker.query('rollback')
    blocker.release()
  }
  report.isolation = {
    agencies: 2,
    localIds: ['model-1', 'c01', 'file', 'task key'],
    membership: ['operator', 'content'],
    otherAgencyWrite: true,
  }
  console.log('PASS overlapping IDs, distinct scopes, switching and separate transaction locks')
  // Long, synthetic history on a different thread from the joint shift.
  await db.query(
    `insert into documents(org_id,account_id,kind,id,payload,author)
    select $1,'model-1','messages','archive-'||i,jsonb_build_object('id','archive-'||i,
    'kind','message','seq',i-230,'chatId','c12','direction','in','text','История '||i,'at',now(),'receivedAt',now()),$2
    from generate_series(1,212) i`,
    [org, (await me(lead)).id],
  )
  await lead.goto(origin + '/inbox?chat=c12')
  const history = lead.locator('.thread article')
  await expect(history).toHaveCount(50)
  const newest = await history.last().getAttribute('data-message')
  for (const n of [100, 150, 150, 150]) {
    const older = lead.getByRole('button', { name: 'Ранние сообщения' })
    await older.scrollIntoViewIfNeeded()
    const first = await history.first().getAttribute('data-message')
    const anchor = lead.locator('[data-message="' + first + '"]')
    const top = async () => anchor.evaluate((el) => el.getBoundingClientRect().top)
    const y = await top()
    await older.click()
    await expect(history.first()).not.toHaveAttribute('data-message', first!)
    await expect(history).toHaveCount(n)
    await expect.poll(async () => Math.abs((await top()) - y)).toBeLessThan(2)
  }
  await expect(history.first()).toHaveAttribute('data-message', 'archive-1')
  await btn(lead, 'Следующие сообщения')
  await expect(history.first()).toHaveAttribute('data-message', 'archive-51')
  await btn(lead, 'К последним сообщениям')
  await expect(history).toHaveCount(50)
  await expect(history.last()).toHaveAttribute('data-message', newest!)
  report.history = { entries: 213, limit: 150, anchorErrorPxBelow: 2, returned: true }
  console.log('PASS bounded history and stable scroll')
  // Load test uses individual cookie jars with real logins, separate from the three interactive windows.
  await lead.goto('about:blank')
  const actors = []
  for (let i = 0; i < 10; i++) {
    const o = i % 2 ? south : org,
      p = await page(),
      email = 'load' + i + '@example.test'
    if (i > 0) await pilot(lead, 'switch', { org: i % 2 ? org : south, id: o })
    await pilot(lead, 'invite', { org: o, email, role: 'operator', accounts: ['model-1'] })
    const dest = await link(email)
    await pilot(p, 'redeem', { email, token: dest.split('#')[1], password, name: 'Сотрудник ' + i })
    const path = i % 2 ? southApi : acct
    expect((await p.request.post(path + '/shifts/start', { headers: headers(), data: {} })).status()).toBe(
      200,
    )
    actors.push({ p, path })
  }
  await pilot(lead, 'switch', { org: south, id: org })
  const startTime = performance.now(),
    latency: number[] = []
  await Promise.all(
    actors.map(async ({ p, path }) => {
      for (let i = 0; i < 15; i++) {
        const start = performance.now(),
          r = await p.request.get(path + '/chats')
        expect(r.status()).toBe(200)
        const list = (await r.json()).data
        expect(list.length).toBe(12)
        if (path === southApi) expect(JSON.stringify(list)).not.toContain(reply)
        latency.push(performance.now() - start)
      }
    }),
  )
  latency.sort((a, b) => a - b)
  report.load = {
    cpu: cpus()[0].model,
    logical: cpus().length,
    ramGiB: Math.round(totalmem() / 2 ** 30),
    users: 10,
    agencies: 2,
    operations: latency.length,
    ms: Math.round(performance.now() - startTime),
    p50: Math.round(latency[74]),
    p95: Math.round(latency[142]),
    errors: 0,
  }
  console.log('PASS 10 operators', report.load)
  // A grant change in model-1 must not erase the task or its receipt in model-2.
  const worker = actors[4].p,
    peer = actors[2].p
  const operatorId = (await me(worker)).id
  const reason = 'Private change 7391'
  const access = (both: boolean) =>
    pilot(lead, 'member', {
      org,
      id: operatorId,
      role: 'operator',
      active: true,
      reason,
      denied: [],
      accounts: both ? ['model-1', 'model-2'] : ['model-2'],
    })
  await access(true)
  const taskKey = crypto.randomUUID()
  const bCard = orgApi + '/accounts/model-2'
  const data = {
    title: 'Keep this task on B',
    done: false,
    userId: operatorId,
    dueAt: new Date(Date.now() + 3600000).toISOString(),
  }
  const create = (account: string, key: string, title = data.title) =>
    worker.request.post(account + '/tasks', { headers: headers(1, key), data: { ...data, title } })
  const originalTask = (await (await create(bCard, taskKey)).json()).data
  expect(originalTask.id).toBeTruthy()
  const oldKey = crypto.randomUUID()
  const originalA = (await (await create(acct, oldKey)).json()).data
  const channel = await peer.context().newCDPSession(peer)
  await channel.send('Network.enable')
  const frames: string[] = []
  channel.on('Network.eventSourceMessageReceived', (e) => {
    if (e.eventName === 'changed') frames.push(e.data)
  })
  await peer.goto(origin + '/inbox?chat=c05')
  const thread = peer.locator('.conversation[data-chat="c05"]')
  await expect(thread).toBeVisible()
  let navigations = 0
  peer.on('framenavigated', (frame) => {
    if (frame === peer.mainFrame()) navigations++
  })
  const times: number[] = []
  const repeats = 20
  for (let i = 0; i < repeats; i++) {
    if (i) await access(true)
    const shift = await post(worker, '/shifts/start')
    expect(shift.status()).toBe(200)
    const { id: shiftId } = (await shift.json()).data
    const conversation = (await read(worker, '/chats')).find((x: { chatId: string }) => x.chatId === 'c05')
    const claim = await post(worker, '/chats/c05/claim', {}, conversation.assignmentVersion)
    expect(claim.status()).toBe(200)
    await expect(thread).toHaveAttribute('data-owner', shiftId)
    const offset = frames.length
    const started = performance.now()
    await access(false)
    if (i === 0) {
      const repeat = await create(bCard, taskKey)
      expect(repeat.status()).toBe(200)
      expect((await repeat.json()).data).toEqual(originalTask)
    }
    await peer.locator('.conversation[data-chat="c05"][data-owner=""]').waitFor({ timeout: 4000 })
    times.push(Math.round(performance.now() - started))
    expect(
      frames
        .slice(offset)
        .map((x) => JSON.parse(x))
        .filter((x) => x.reason === 'queue.changed'),
    ).toEqual([{ accountId: 'model-1', objectId: 'model-1', reason: 'queue.changed' }])
    expect(frames.slice(offset).join('')).not.toContain(reason)
    await expect(peer.locator('.convo.selected')).toContainText('Без оператора')
    if (!i) {
      const denied = await create(acct, oldKey)
      expect(denied.status()).toBe(404)
      expect(await denied.text()).not.toContain(originalA.id)
    }
    if (i === 1) {
      expect((await create(bCard, taskKey, 'Changed body')).status()).toBe(409)
    }
  }
  expect(navigations).toBe(0)
  await btn(peer, 'Взять чат')
  await expect(peer.locator('#message')).toBeEnabled()
  expect((await read(peer, '/chats')).find((x: { chatId: string }) => x.chatId === 'c05').ownerId).toBe(
    (await me(peer)).id,
  )
  const p95 = [...times].sort((a, b) => a - b)[Math.ceil(0.95 * repeats) - 1]
  expect(p95).toBeLessThanOrEqual(2000)
  report.release = { ms: times, p95, navigations, claimed: true, privateReasonHidden: true }
  console.log('PASS SSE revoke to visible release', report.release)
  await access(true)
  const stale = await create(acct, oldKey)
  expect(stale.status()).toBe(409)
  expect(await stale.text()).not.toContain(originalA.id)
  const independent = await create(acct, taskKey, 'Separate A')
  expect(independent.status()).toBe(200)
  expect((await independent.json()).data.id).not.toBe(originalTask.id)
  const counts = async () =>
    (
      await db.query(
        `select
    count(*) filter(where kind='tasks' and payload->>'title'=$2)::int tasks,
    count(*) filter(where kind='notices' and payload->>'kind'='task' and payload->>'userId'=$3)::int notices
    from documents where org_id=$1 and account_id='model-2'`,
        [org, data.title, operatorId],
      )
    ).rows[0]
  expect(await counts()).toEqual({ tasks: 1, notices: 1 })
  await peer.goto('about:blank')
  await stop()
  await start()
  expect((await (await create(bCard, taskKey)).json()).data).toEqual(originalTask)
  expect(await counts()).toEqual({ tasks: 1, notices: 1 })
  report.idempotency = {
    ...(await counts()),
    sameKeyAcrossAccounts: true,
    replayedAfterRestart: true,
    revoked: 404,
    stale: 409,
  }
  console.log('PASS per-account idempotency', report.idempotency)
  expect((await read(lera, '/shifts'))[0].earningsMinor).toBe(300)
  expect((await db.query('select * from provider_receipts')).rowCount).toBe(1)
  expect(await jobs()).toEqual(['cancelled', 'done'])
  const cert = resolve(root, 'test.pem'),
    check = resolve(root, 'check.json')
  await writeFile(cert, keys.cert, { mode: 0o600 })
  await writeFile(check, JSON.stringify({ email: 'load0@example.test', password, account: 'model-1' }), {
    mode: 0o600,
  })
  const smoke = spawn(process.execPath, ['ops/smoke.mjs'], {
    windowsHide: true,
    env: { ...env, NODE_EXTRA_CA_CERTS: cert, CANARY_FILE: check },
    stdio: 'inherit',
  })
  expect((await once(smoke, 'exit'))[0]).toBe(0)
  report.smoke = { ready: true, login: true, sse: true, preferences: true, source: true, logout: true }
  const copy = name + '_restored',
    dest = resolve(root, 'copies', 'encrypted'),
    restored = resolve(root, 'restored')
  await admin.query('create database ' + copy)
  const keyBackup = randomBytes(32).toString('hex')
  const original = env.DATABASE_URL
  async function vault(op: string, invalid = false) {
    const store = spawn(process.execPath, ['ops/vault.ts', op, dest], {
      windowsHide: true,
      env: {
        ...env,
        ...s3?.maintenance,
        BACKUP_KEY: invalid ? keyBackup.slice(1) : keyBackup,
        FD_STOPPED: 'yes',
      },
    })
    let output = ''
    store.stdout.on('data', (s) => (output += s))
    store.stderr.on('data', (s) => {
      if (!invalid) console.error(s.toString().slice(-350))
    })
    expect((await once(store, 'exit'))[0]).toBe(invalid ? 1 : 0)
    if (!invalid) return JSON.parse(output.trim().split('\n').at(-1)!)
  }
  try {
    const watch = async (config: NodeJS.ProcessEnv = env) => {
      const p = spawn(process.execPath, ['ops/watch.ts'], { env: config, windowsHide: true })
      let output = ''
      p.stdout.on('data', (s) => (output += s))
      p.stderr.on('data', (s) => console.log(s.toString().slice(-150)))
      await once(p, 'exit')
      return JSON.parse(output.trim())
    }
    await vault('backup', true)
    await writeFile(resolve(env.BACKUP_DIR!, 'failed'), 'failed')
    const down = new URL(env.DATABASE_URL!)
    down.port = '1'
    const faults = await watch({ ...env, DATABASE_URL: down.href })
    expect(faults.alarms).toContain('database')
    expect(faults.alarms).toContain('backup-failed')
    if (s3) {
      expect(await s3.count(s3.app.S3_BUCKET)).toBe(13)
      expect(await s3.count(s3.destination)).toBe(0)
    }
    report.backup = await vault('backup')
    expect(report.backup).toMatchObject({ files: 13, backup: true })
    await delay(5500)
    const recovered = await watch()
    expect(recovered.alarms).toEqual([])
    expect(await readFile(resolve(env.METRICS_DIR!, 'alerts.jsonl'), 'utf8')).toContain('recovered')
    report.monitoring = { faults: faults.alarms, recovered: recovered.alarms, received: true }
    await stop()
    env.DATABASE_URL = new URL('/' + copy, url).href
    env.MEDIA_ROOT = restored
    if (s3) {
      env.FD_EMPTY_BUCKET = s3.app.S3_BUCKET
      await vault('restore', true)
      env.FD_EMPTY_BUCKET = env.S3_BUCKET = s3.destination
    }
    report.restore = await vault('restore')
    expect(report.restore).toMatchObject({ files: 13, restored: true, permissions: true })
    if (s3) expect(await s3.count(s3.destination)).toBe(13)
    await start()
    expect(await me(lead)).toBeUndefined()
    await pilot(lera, 'login', { email: le, password })
    expect((await read(lera, '/shifts'))[0].earningsMinor).toBe(300)
    expect((await (await lera.request.get(fileUrl)).body()).equals(await image(1))).toBeTruthy()
    await pilot(sasha, 'login', { email: se, password })
    expect((await me(sasha)).id).toBe(sashaId)
    for (const path of [fileUrl, fileUrl + '?preview=1'])
      expect((await sasha.request.get(path)).status()).toBe(404)
    report.media = { emptyDestination: true, checksums: 13, allowed: 200, revoked: 404, previewRevoked: 404 }
    const verify = new pg.Client({ connectionString: env.DATABASE_URL })
    await verify.connect()
    try {
      expect(
        (
          await verify.query("select count(*)::int n from documents where org_id=$1 and kind='effects'", [
            org,
          ])
        ).rows[0].n,
      ).toBe(1)
      expect((await verify.query('select * from provider_receipts')).rowCount).toBe(1)
    } finally {
      await verify.end()
    }
    console.log('PASS encrypted restore', report.restore)
  } finally {
    env.DATABASE_URL = original
    await stop()
    await admin.query('drop database ' + copy)
  }
  expect(errors).toEqual([])
  await writeFile(
    useS3 ? '.local/pilot-s3-results.json' : '.local/pilot-results.json',
    JSON.stringify(report, null, 2),
  )
} catch (e) {
  for (const p of [lead, sasha, lera])
    console.log(
      new URL(p.url()).pathname,
      (await p.locator('h1,h2,[role=alert]').allTextContents()).slice(-6),
    )
  for (const [i, p] of [lead, sasha, lera].entries())
    if (['/team', '/money', '/shifts', '/inbox'].includes(new URL(p.url()).pathname))
      await p.screenshot({ path: '.local/pilot-error' + i + '.png', timeout: 1500 }).catch(() => {})
  throw e
} finally {
  await s3?.stop()
  await browser.close()
  proxy.closeAllConnections()
  proxy.close()
  await stop()
  await db.end()
  await admin.query('drop database ' + name)
  await admin.end()
}
