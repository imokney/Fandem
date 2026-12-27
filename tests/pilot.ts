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
