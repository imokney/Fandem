// Isolated production-mode startup on local PostgreSQL. No DNS, SMTP or HTTP.
import { strict as assert } from 'node:assert'
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import pg from 'pg'
if (!process.env.TEST_DATABASE_URL) process.loadEnvFile('.env')
const url = new URL(process.env.TEST_DATABASE_URL!)
assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname) && !url.search && !url.hash)
assert.match(url.pathname, /^\/fandem_test(_[a-z0-9]+)*$/)
const name = 'fandem_production_test_' + randomBytes(8).toString('hex')
const cfg: NodeJS.ProcessEnv = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(([k]) => /^(PATH|SYSTEMROOT|TEMP|TMP|HOME)$/i.test(k)),
  ),
  APP_MODE: 'production',
  APP_ORIGIN: 'https://test.invalid',
  MEDIA_ROOT: resolve('.local', name, 'media'),
  DATABASE_URL: new URL('/' + name, url).href,
  MFA_KEY: randomBytes(32).toString('hex'),
}
function child(args: string[], options: NodeJS.ProcessEnv = {}, success = true) {
  const result = spawnSync(process.execPath, args, {
    env: { ...cfg, ...options },
    windowsHide: true,
    encoding: 'utf8',
  })
  assert.equal(result.status, success ? 0 : 1, args[0])
  for (const secret of [cfg.MFA_KEY!, cfg.DATABASE_URL!])
    assert.ok(!(result.stdout + result.stderr).includes(secret))
}
child(['db/runtime.ts'])
for (const bad of [
  { DEMO_LOGIN: 'true' },
  { DEMO_DATASET: 'showcase' },
  { TEST_CLOCK: '2025-01-01' },
  { PAUSE_WORKER: '1' },
  { APP_ORIGIN: 'http://test.invalid' },
  { APP_ORIGIN: 'https://localhost', IN_CONTAINER: '1' },
  { TRUSTED_PROXY: '0.0.0.0/0' },
  { APP_MODE: 'local' },
  { APP_MODE: 'staging' },
  { DATABASE_URL: url.href },
  { MFA_KEY: '' },
  { MAIL_DIR: 'staging' },
  { S3_ENDPOINT: 'http://example.test' },
  { S3_BUCKET: 'fd-production' },
  { S3_SECRET_KEY: 'orphan' },
  { S3_REGION: 'us-west-1' },
  { MEDIA_ROOT: 'staging' },
  { SMTP_ENABLED: 'true' },
])
  child(['db/runtime.ts'], bad, false)
const privateDir = resolve('.local', name, 'settings')
mkdirSync(privateDir, { recursive: true })
const shared = 'S3_ENDPOINT=https://s3.example.test\nS3_BUCKET=fd-production\nS3_REGION=us-west-1\n'
const app = 'S3_ACCESS_KEY=app\nS3_SECRET_KEY=' + cfg.MFA_KEY + '\n'
const archive = 'S3_ACCESS_KEY=backup\nS3_SECRET_KEY=synthetic-backup\n'
function preflight(media: string, transport: string, storage: string, valid = false) {
  for (const [file, text] of Object.entries({ media, transport, storage }))
    writeFileSync(resolve(privateDir, file + '.env'), text, { mode: 0o600 })
  child(['ops/check-storage.ts'], { PILOT_DIR: privateDir }, valid)
}
preflight('', '', '', true)
preflight(shared, app, archive, true)
preflight('', shared + app, '')
preflight(shared, app, '')
preflight(shared, app, app)
preflight(shared, app, archive.replace('backup', 'app'))
preflight(shared, app, archive.replace('synthetic-backup', cfg.MFA_KEY!))
for (const field of ['S3_BUCKET', 'S3_ENDPOINT', 'S3_REGION'])
  preflight(shared, app, archive + field + '=other\n')
preflight(shared, app, archive + 'S3_ACCESS_KEY=duplicate\n')
preflight(shared.replace('production', 'staging'), app, archive)
console.log('PASS disk, S3, split targets, credentials and preflight redaction')
const admin = new pg.Client({ connectionString: new URL('/postgres', url).href })
await admin.connect()
try {
  await admin.query('create database ' + name)
  const check = new pg.Client({ connectionString: cfg.DATABASE_URL })
  try {
    child(['db/setup.ts', 'migrate'])
    child(['db/setup.ts', 'seed'])
    child(['db/setup.ts', 'migrate'], { MFA_KEY: randomBytes(32).toString('hex') }, false)
    await check.connect()
    for (const table of ['people', 'logins', 'organizations', 'accounts', 'documents', 'ledger'])
      assert.equal((await check.query('select 1 from ' + table)).rowCount, 0)
    for (const address of ['first@example.test', 'second@example.test'])
      child(['apps/api/bootstrap.ts', address], {}, false)
    assert.equal(
      (await check.query("select 1 from invitations where delivery='failed' and revoked is null")).rowCount,
      1,
    )
    assert.equal((await check.query('select 1 from logins')).rowCount, 0)
    console.log('PASS production configuration, clean repeated startup, guard and disabled mail')
  } finally {
    await check.end()
    await admin.query('drop database ' + name)
  }
} finally {
  await admin.end()
}
