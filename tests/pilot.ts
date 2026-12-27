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
  !['127.0.0.1', 'localhost', 'postgres'].includes(url.hostname) ||
  !url.pathname.startsWith('/fandem_test')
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
const report: Record<string, unknown> = {}
try {
  await mkdir(root, { recursive: true })
  expect((await Promise.all([boot(), boot()])).sort()).toEqual([0, 1])
  await start()
  expect((await db.query('select * from organizations')).rowCount).toBe(0)
  expect((await lead.request.get(base + '/demo/profiles')).status()).toBe(404)
  await lead.goto(origin)
  await expect(lead.getByText('Вход в Fandem')).toBeVisible()
  await lead.screenshot({ path: '.local/pilot-login.png' })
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
  await invite(se, 5)
  await invite(le, 10)
  await delay(400)
  await lead.screenshot({ path: '.local/pilot-team.png' })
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
  await Promise.all([personalize(sasha, 'Фокус', 'Тёмная'), personalize(lera, 'Максимум', 'Светлая')])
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
  const box = lera.locator('#message')
  await box.fill(reply)
  await btn(lera, 'Отправить в учебный канал')
  await expect(box).toHaveValue('')
  await box.fill(next)
  await expect(lera.locator('.thread .bubble').getByText(reply, { exact: true })).toHaveCount(1)
  await expect.poll(async () => (await read(lera, chatUrl + '/draft')).text).toBe(next)
  await expect(box).toHaveValue(next)
  expect((await db.query('select * from provider_receipts')).rowCount).toBe(1)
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
  await nav(lera, 'Смены')
  lera.once('dialog', (d) => d.accept())
  await btn(lera, 'Завершить смену')
  const result = lera.getByRole('dialog', { name: 'Итоги смены' })
  await expect(result.locator('.shift-money dd')).toHaveText(['$30', '$3'])
  await expect(result.locator('.shift-stats dd').first()).toHaveText('1')
  await delay(1350)
  await lera.screenshot({ path: '.local/pilot-shift.png' })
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
  expect(errors).toEqual([])
  await writeFile('.local/pilot-results.json', JSON.stringify(report, null, 2))
} catch (e) {
  for (const p of [lead, sasha, lera])
    console.log(
      new URL(p.url()).pathname,
      (await p.locator('h1,h2,[role=alert]').allTextContents()).slice(-6),
    )
  for (const [i, p] of [lead, sasha, lera].entries())
    if (['/team', '/money', '/shifts', '/inbox'].includes(new URL(p.url()).pathname))
      await p.screenshot({ path: '.local/pilot-error' + i + '.png' })
  throw e
} finally {
  await browser.close()
  proxy.closeAllConnections()
  proxy.close()
  await stop()
  await db.end()
  await admin.query('drop database ' + name)
  await admin.end()
}
