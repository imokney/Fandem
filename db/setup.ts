import { network } from './runtime.ts'
import { readdir, readFile, mkdir, access, constants } from 'node:fs/promises'
import { media, transaction, pool, dataset, hash } from './connection.ts'
import { seed } from './seeds/index.ts'
export async function setup(migrateOnly = false) {
  if (!process.env.DATABASE_URL) throw Error('DATABASE_URL не задан')
  await mkdir(media, { recursive: true })
  await access(media, constants.R_OK | constants.W_OK)
  await transaction(async (db) => {
    await db.query('select pg_advisory_xact_lock(41003)')
    await db.query(
      'create table if not exists schema_migrations(version int primary key, checksum text not null, at timestamptz default now())',
    )
    const applied = await db.query('select * from schema_migrations order by version')
    const files = (await readdir('db/migrations')).filter((f) => f.endsWith('.sql')).sort()
    if (applied.rowCount! > files.length) throw Error('База новее приложения')
    for (const [i, f] of files.entries()) {
      const sql = await readFile('db/migrations/' + f, 'utf8')
      const version = i + 1,
        checksum = hash(sql.replaceAll('\r\n', '\n'))
      if (parseInt(f) !== version) throw Error('Нарушена последовательность миграций')
      if (applied.rows[i]) {
        if (applied.rows[i].checksum !== checksum || applied.rows[i].version !== version)
          throw Error('Изменена миграция ' + f)
        continue
      }
      await db.query(sql)
      await db.query('insert into schema_migrations(version,checksum) values($1,$2)', [version, checksum])
      console.log('migration', f)
    }
    const storage = network ? hash(process.env.MFA_KEY! + ':' + dataset) : 'local'
    await db.query(
      'insert into environment_guard(environment,storage_id) values($1,$2) on conflict do nothing',
      [dataset, storage],
    )
    if (
      !(
        await db.query('select 1 from environment_guard where environment=$1 and storage_id=$2', [
          dataset,
          storage,
        ])
      ).rowCount
    )
      throw Error('Несовместимые ключи или окружение')
    const row = (
      await db.query('select dataset from organizations order by (dataset<>$1) desc limit 1', [dataset])
    ).rows[0]
    if (row && row.dataset !== dataset) throw Error('Другой набор данных. Создайте отдельную базу и том.')
    if (!network && !row && !migrateOnly) await seed(db)
  })
}
if (import.meta.main) {
  try {
    await setup(process.argv[2] === 'migrate')
  } finally {
    await pool.end()
  }
}
