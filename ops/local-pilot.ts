import { spawn, execFileSync } from 'node:child_process'
import { resolve, join } from 'node:path'
import { once } from 'node:events'
import pg from 'pg'
if (!process.env.TEST_DATABASE_URL) process.loadEnvFile('.env')
const u = new URL(process.env.TEST_DATABASE_URL!)
if (
  !['127.0.0.1', 'localhost'].includes(u.hostname) ||
  u.search ||
  u.hash ||
  !/^\/fandem_test(_[a-z0-9]+)*$/.test(u.pathname)
)
  throw Error('Local PostgreSQL test cluster required')
const dir = resolve('.local/staging-native'),
  key = (name: string) => join(dir, 'keys', name)
const env: NodeJS.ProcessEnv = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      ([k]) =>
        !/^(TEST_|DEMO_|APP_|SMTP_|S3_|IN_CONTAINER|DATABASE_|MFA_|PAUSE_|TRUSTED_PROXY|MEDIA_|MAIL_|BACKUP_|API_HOST)/.test(
          k,
        ),
    ),
  ),
  WEB_ROOT: process.env.WEB_ROOT || 'apps/web/dist',
  APP_MODE: 'staging',
  APP_ORIGIN: 'https://127.0.0.1:8443',
  TLS_PORT: '8443',
  PORT: '4288',
  PILOT_DIR: dir,
  MEDIA_ROOT: join(dir, 'media'),
  MAIL_DIR: join(dir, 'mail'),
  MFA_KEY_FILE: key('mfa'),
  METRICS_DIR: join(dir, 'metrics'),
  TLS_CERT: key('tls.pem'),
  TLS_KEY: key('tls.key'),
  TRUSTED_PROXY: '127.0.0.1',
}
const args = process.argv.slice(2)
execFileSync(process.execPath, ['ops/init-pilot.ts', '--native'], { env, windowsHide: true })
const db = new pg.Client({ connectionString: new URL('/postgres', u).href })
await db.connect()
try {
  if (!(await db.query("select 1 from pg_database where datname='fandem_staging_native'")).rowCount)
    await db.query('create database fandem_staging_native')
} finally {
  await db.end()
}
env.DATABASE_URL = new URL('/fandem_staging_native', u).href
if (args[0] === 'bootstrap')
  execFileSync(process.execPath, ['apps/api/bootstrap.ts', args[1]], {
    env,
    windowsHide: true,
    stdio: 'inherit',
  })
else {
  const children = ['apps/api/main.ts', 'ops/gateway.ts'].map((file) =>
    spawn(process.execPath, [file], { env, windowsHide: true, stdio: 'inherit' }),
  )
  const stop = () =>
    children.forEach((child) => {
      if (child.exitCode === null && !child.killed) child.kill()
    })
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
  const [code] = await Promise.race(children.map((c) => once(c, 'exit')))
  stop()
  process.exitCode = code || 0
}
