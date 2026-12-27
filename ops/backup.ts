import { execFileSync } from 'node:child_process'
import { cp, mkdir, readFile, writeFile, readdir, access } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { createHash } from 'node:crypto'
import pg from 'pg'
const [action, folder] = process.argv.slice(2)
if (
  !['backup', 'restore'].includes(action) ||
  !folder ||
  !process.env.MEDIA_ROOT ||
  !process.env.DATABASE_URL ||
  process.env.FD_STOPPED !== 'yes'
)
  throw Error('Остановите API, укажите FD_STOPPED=yes, DATABASE_URL и MEDIA_ROOT')
const url = new URL(process.env.DATABASE_URL),
  root = resolve(process.env.MEDIA_ROOT),
  dir = resolve(folder),
  file = join(dir, 'db.dump')
if (
  dir === root ||
  dir.startsWith(root + sep) ||
  root.startsWith(dir + sep) ||
  !['127.0.0.1', 'localhost'].includes(url.hostname)
)
  throw Error('Нужны отдельные каталоги и локальная база')
const db = new pg.Client({ connectionString: url.href })
const env = {
  ...process.env,
  PGHOST: url.hostname,
  PGPORT: url.port || '5432',
  PGUSER: decodeURIComponent(url.username),
  PGPASSWORD: decodeURIComponent(url.password),
  PGDATABASE: url.pathname.slice(1),
}
const pgRun = (app: string, opts: string[]) =>
  execFileSync(app, opts, { env, windowsHide: true, stdio: 'pipe' })
const digest = async (path: string) =>
  createHash('sha256')
    .update(await readFile(path))
    .digest('hex')
async function hashes() {
  const out: Record<string, string> = {}
  for (const f of (await readdir(dir, { recursive: true, withFileTypes: true })).filter(
    (x) => x.isFile() && x.name !== 'manifest.json',
  )) {
    const filename = join(f.parentPath, f.name)
    out[filename.slice(dir.length + 1).replaceAll('\\', '/')] = await digest(filename)
  }
  return out
}
async function metrics() {
  return (
    await db.query(
      `select (select max(version) from schema_migrations) as schema,(select count(*) from documents where kind='chats') as chats,(select count(*) from ledger) as ledger,(select sum(amount_minor) from ledger) as total,(select max(version) from people) as preference,(select count(*) from calls) as calls,(select count(*) from documents where kind='effects') as effects, (select count(*) from documents where kind='chats' and payload ? 'shiftId') as assignments`,
    )
  ).rows[0]
}
await db.connect()
try {
  if (action === 'backup') {
    await mkdir(dir)
    pgRun('pg_dump', ['-Fc', '--no-owner', '-f', file])
    pgRun('pg_restore', ['-l', file])
    await cp(root, join(dir, 'media'), { recursive: true })
    const manifest = {
      build: process.env.BUILD_ID || JSON.parse(await readFile('package.json', 'utf8')).version,
      database: url.pathname,
      metrics: await metrics(),
      hashes: await hashes(),
    }
    await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2))
    console.log('Backup', manifest.metrics, Object.keys(manifest.hashes).length, 'files')
  } else {
    const m = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'))
    if (
      m.database === url.pathname ||
      (await db.query("select * from pg_tables where schemaname='public'")).rowCount ||
      (await access(root)
        .then(() => true)
        .catch(() => false))
    )
      throw Error('Нужны новая пустая БД и новый путь файлов')
    const files = await hashes()
    if (
      Object.keys(files).length !== Object.keys(m.hashes).length ||
      Object.keys(files).some((k) => files[k] !== m.hashes[k])
    )
      throw Error('Контрольные суммы не совпали')
    pgRun('pg_restore', ['-1', '--no-owner', '--no-privileges', '-d', env.PGDATABASE, file])
    await db.query('delete from sessions')
    if ((await db.query("select to_regclass('login_sessions') exists")).rows[0].exists)
      await db.query(
        'delete from login_sessions;delete from challenges;update invitations set revoked=now() where redeemed is null',
      )
    await cp(join(dir, 'media'), root, { recursive: true, errorOnExist: true, force: false })
    for (const f of Object.keys(files).filter((k) => k.startsWith('media/')))
      if ((await digest(join(root, f.slice(6)))) !== files[f]) throw Error('Файл повреждён')
    const actual = await metrics()
    if (JSON.stringify(actual) !== JSON.stringify(m.metrics)) throw Error('Проверка данных не прошла')
    console.log('Verified restore', actual, Object.keys(files).length, 'files. Sessions invalidated.')
  }
} finally {
  await db.end()
}
