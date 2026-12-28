import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { readFile, mkdir, writeFile, rename, stat, unlink, mkdtemp, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { pipeline } from 'node:stream/promises'
import { pool, media, env, hash } from '../db/connection.ts'
import { network, mode } from '../db/runtime.ts'
import { storage } from '../db/storage.ts'
const [op, dest] = process.argv.slice(2)
if (!network || !['backup', 'restore'].includes(op) || !dest)
  throw Error('Use backup or restore in a dedicated environment')
const dir = resolve(dest)
const raw = env.BACKUP_KEY_FILE ? (await readFile(env.BACKUP_KEY_FILE, 'utf8')).trim() : env.BACKUP_KEY
if (!raw || !/^[a-f0-9]{64}$/i.test(raw) || raw === env.MFA_KEY)
  throw Error('Independent BACKUP_KEY required')
const key = Buffer.from(raw, 'hex')
const url = new URL(env.DATABASE_URL!)
const pgEnv = {
  ...env,
  PGHOST: url.hostname,
  PGPORT: url.port || '5432',
  PGUSER: decodeURIComponent(url.username),
  PGPASSWORD: decodeURIComponent(url.password),
  PGDATABASE: url.pathname.slice(1),
}
const pg = (binary: string, args: string[]) =>
  execFileSync(binary, args, { env: pgEnv, windowsHide: true, stdio: 'ignore' })
function seal(bytes: Buffer, context: string) {
  const iv = randomBytes(12),
    c = createCipheriv('aes-256-gcm', key, iv)
  c.setAAD(Buffer.from(context))
  return Buffer.concat([iv, c.update(bytes), c.final(), c.getAuthTag()])
}
function open(bytes: Buffer, context: string) {
  const d = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
  d.setAAD(Buffer.from(context))
  d.setAuthTag(bytes.subarray(-16))
  return Buffer.concat([d.update(bytes.subarray(12, -16)), d.final()])
}
const temp = await mkdtemp(join(tmpdir(), 'fandem-')),
  dump = join(temp, 'dump')
const db = await pool.connect(),
  start = Date.now()
const catalog = async () =>
  (
    await db.query<{ path: string; checksum: string }>(
      "select payload->>'path' path,payload->>'checksum' checksum from documents where kind='files' order by org_id,account_id,id",
    )
  ).rows
const metrics = async () =>
  (
    await db.query(`select (select max(version) from schema_migrations) as schema,
 (select count(*) from documents where kind='effects') effects,(select sum(amount_minor) from ledger) total,
 (select count(*) from provider_receipts) receipts,
 (select count(*) from login_sessions) sessions,
 (select count(*) from documents where kind='jobs' and payload->>'state'='scheduled') jobs`)
  ).rows[0]
const permissions = async () =>
  hash(
    JSON.stringify(
      (
        await db.query(
          'select p.org_id,p.id,p.role,p.active,p.denied,g.account_id,g.enabled from people p left join grants g on g.org_id=p.org_id and g.user_id=p.id order by p.org_id,p.id,g.account_id',
        )
      ).rows,
    ),
  )
const digest = async (path: string) => {
  const h = createHash('sha256')
  for await (const part of createReadStream(path)) h.update(part)
  return h.digest('hex')
}
const manifest = join(dir, 'manifest.enc'),
  payload = join(dir, 'postgres.enc')
let bytes = 0
try {
  if (op === 'backup') {
    await mkdir(dir, { mode: 0o700 })
    await db.query('begin isolation level repeatable read read only')
    const snapshot = (await db.query('select pg_export_snapshot() id')).rows[0].id
    const files = await catalog(),
      stats = await metrics(),
      access = await permissions()
    pg('pg_dump', ['--snapshot=' + snapshot, '-Fc', '--no-owner', '-f', dump])
    await db.query('commit')
    pg('pg_restore', ['-l', dump])
    const iv = randomBytes(12),
      cipher = createCipheriv('aes-256-gcm', key, iv)
    await pipeline(createReadStream(dump), cipher, createWriteStream(payload, { flags: 'wx', mode: 0o600 }))
    bytes += (await stat(payload)).size
    for (const f of files) {
      const b = await storage.read(f.path)
      if (hash(b) !== f.checksum) throw Error('Media integrity failure')
      const sealed = seal(b, f.path)
      await writeFile(join(dir, hash(f.path) + '.enc'), sealed, { mode: 0o600, flag: 'wx' })
      bytes += sealed.length
    }
    const info = {
      mode,
      db: url.pathname,
      at: new Date().toISOString(),
      build: env.BUILD_ID,
      stats,
      access,
      files,
      iv: iv.toString('hex'),
      tag: cipher.getAuthTag().toString('hex'),
      checksum: await digest(dump),
      bytes,
    }
    const body = seal(Buffer.from(JSON.stringify(info)), 'Fandem backup 1')
    await writeFile(manifest + '.partial', body, { flag: 'wx', mode: 0o600 })
    await rename(manifest + '.partial', manifest)
    console.log(JSON.stringify({ backup: true, bytes, files: files.length, ms: Date.now() - start }))
  } else {
    const data = JSON.parse(open(await readFile(manifest), 'Fandem backup 1').toString())
    if (
      data.mode !== mode ||
      data.db === url.pathname ||
      (await db.query("select * from pg_tables where schemaname='public'")).rowCount ||
      env.FD_STOPPED !== 'yes'
    )
      throw Error('Only restore offline into a new empty database')
    if (!env.S3_ENDPOINT) await mkdir(media, { mode: 0o700 })
    else if (env.FD_EMPTY_BUCKET !== env.S3_BUCKET || !(await storage.emptyBucket?.()))
      throw Error('Use a new private bucket')
    const dec = createDecipheriv('aes-256-gcm', key, Buffer.from(data.iv, 'hex'))
    dec.setAuthTag(Buffer.from(data.tag, 'hex'))
    await pipeline(createReadStream(payload), dec, createWriteStream(dump, { flags: 'wx', mode: 0o600 }))
    if ((await digest(dump)) !== data.checksum) throw Error('Database integrity failure')
    pg('pg_restore', ['-l', dump])
    for (const f of data.files) {
      const b = open(await readFile(join(dir, hash(f.path) + '.enc')), f.path)
      if (hash(b) !== f.checksum) throw Error('Backup integrity failure')
      await storage.put(f.path, b)
      if (hash(await storage.read(f.path)) !== f.checksum) throw Error('Restored object mismatch')
    }
    pg('pg_restore', ['-1', '--no-owner', '--no-privileges', '-d', pgEnv.PGDATABASE, dump])
    await db.query('begin')
    await db.query(
      'delete from login_sessions;delete from sessions;delete from challenges;update invitations set revoked=now() where revoked is null and redeemed is null',
    )
    if (
      (
        await db.query('select * from environment_guard where storage_id=$1', [
          hash(env.MFA_KEY! + ':' + mode),
        ])
      ).rowCount !== 1
    )
      throw Error('Different environment key')
    if (
      JSON.stringify(await catalog()) !== JSON.stringify(data.files) ||
      (await permissions()) !== data.access ||
      JSON.stringify(await metrics()) !== JSON.stringify({ ...data.stats, sessions: '0' })
    )
      throw Error('Restored data mismatch')
    await db.query('commit')
    console.log(
      JSON.stringify({
        restored: true,
        permissions: true,
        bytes: data.bytes,
        files: data.files.length,
        ms: Date.now() - start,
        stats: await metrics(),
      }),
    )
  }
} finally {
  await db.query('rollback').catch(() => {})
  db.release()
  await pool.end()
  await unlink(dump).catch(() => {})
  await rmdir(temp).catch(() => {})
}
