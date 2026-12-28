import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join, resolve, dirname } from 'node:path'
import { mkdir, cp, writeFile, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import pg from 'pg'
import { lookup } from '../apps/api/replay.ts'
if (!process.env.TEST_DATABASE_URL) process.loadEnvFile('.env')
const url = new URL(process.env.TEST_DATABASE_URL!)
assert.match(url.pathname, /^\/fandem_test(_[a-z0-9]+)*$/)
assert.ok(!url.search && !url.hash && ['127.0.0.1', 'localhost'].includes(url.hostname))
const admin = new pg.Client({ connectionString: new URL('/postgres', url).href })
const source = '48d6e0bbaf6619047f5062f289d2d6b14a2d48d3'
const suffix = Date.now(),
  base = resolve('.local/upgrade-' + suffix)
await mkdir(base, { recursive: true })
const git = (...args: string[]) => execFileSync('git', args, { windowsHide: true, maxBuffer: 16384 * 1024 })
const paths = git('ls-tree', '-r', '--name-only', source, 'db', 'packages', 'package.json')
  .toString()
  .trim()
  .split('\n')
for (const p of paths) {
  const target = join(base, p)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, git('show', source + ':' + p))
}
for (const p of ['design/assets', 'fixtures'])
  await cp('spec/Fandem-MVP/' + p, join(base, 'spec/Fandem-MVP', p), { recursive: true })
assert.deepEqual(
  await readFile(join(base, 'db/migrations/001_core.sql')),
  git('show', 'HEAD:db/migrations/001_core.sql'),
)
const report = []
await admin.connect()
try {
  for (const dataset of ['acceptance', 'showcase']) {
    const name = 'fandem_test_upgrade_' + dataset + suffix,
      dest = name + '_rollback'
    const root = join(base, dataset),
      backup = root + '-copy'
    const env = {
      ...process.env,
      FD_STOPPED: 'yes',
      APP_MODE: 'local',
      DEMO_DATASET: dataset,
      DATABASE_URL: new URL('/' + name, url).href,
      MEDIA_ROOT: root,
    }
    const run = (cwd: string, ...args: string[]) =>
      execFileSync(process.execPath, args, {
        env,
        windowsHide: true,
        cwd,
        stdio: ['ignore', 'pipe', 'inherit'],
      })
    const state = async () => {
      const client = new pg.Client({ connectionString: env.DATABASE_URL })
      await client.connect()
      try {
        const hash = createHash('sha256')
        for (const q of [
          'select id,role,prefs from people order by id',
          'select account_id,kind,id,payload from documents order by 1,2,3',
          'select account_id,id,payload from ledger order by 1,2',
          'select * from grants order by account_id,user_id',
          'select snapshot from simulator',
        ])
          hash.update(JSON.stringify((await client.query(q)).rows))
        return hash.digest('hex')
      } finally {
        await client.end()
      }
    }
    await admin.query('create database ' + name)
    await admin.query('create database ' + dest)
    try {
      run(base, 'db/setup.ts')
      const old = new pg.Client({ connectionString: env.DATABASE_URL })
      await old.connect()
      try {
        await old.query(`insert into requests values ('fd','sasha','before-003','original','{"id":"task"}')`)
      } finally {
        await old.end()
      }
      const original = await state()
      run('.', 'ops/backup.ts', 'backup', backup)
      run('.', 'db/setup.ts')
      run('.', 'db/setup.ts')
      assert.equal(await state(), original)
      const pool = new pg.Pool({ connectionString: env.DATABASE_URL })
      const tx = await pool.connect()
      try {
        await tx.query("begin; set local fandem.org='fd'")
        const retry = (fingerprint = 'original') => lookup(tx, 'sasha', 'before-003', 'studio-a', fingerprint)
        await assert.rejects(retry('wrong'), { status: 409 })
        assert.deepEqual((await retry()).result, { id: 'task' })
        assert.deepEqual((await retry()).result, { id: 'task' })
        await tx.query(
          "update grants set version=version+2,updated_at=clock_timestamp() where user_id='sasha' and account_id='studio-a'",
        )
        await assert.rejects(retry(), { status: 409 })
      } finally {
        await tx.query('rollback')
        tx.release()
        await pool.end()
      }
      assert.throws(() =>
        execFileSync(process.execPath, ['db/setup.ts'], {
          env,
          windowsHide: true,
          cwd: base,
          stdio: 'ignore',
        }),
      )
      env.MEDIA_ROOT = root + '-restored'
      env.DATABASE_URL = new URL('/' + dest, url).href
      run('.', 'ops/backup.ts', 'restore', backup)
      run(base, 'db/setup.ts')
      assert.equal(await state(), original)
      report.push({
        source,
        dataset,
        original,
        legacyReplay: true,
        afterUpgrade: true,
        repeat: true,
        oldAppRefusesNewSchema: true,
        rollback: true,
      })
      console.log('PASS', dataset, 'upgrade, repeat, rollback', original)
    } finally {
      await admin.query('drop database ' + name)
      await admin.query('drop database ' + dest)
    }
  }
  await writeFile('.local/upgrade.json', JSON.stringify(report, null, 2))
} finally {
  await admin.end()
}
