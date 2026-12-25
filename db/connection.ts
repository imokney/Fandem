import pg from 'pg'
import { createHash, randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
export const id = () => randomUUID() as string
export const hash = (s: string | Buffer) => createHash('sha256').update(s).digest('hex')
export const env = process.env,
  media = resolve(env.MEDIA_ROOT || '.local/media'),
  dataset = env.DEMO_DATASET || 'acceptance'
if (!['acceptance', 'showcase'].includes(dataset)) throw Error('Проверьте DATABASE_URL и DEMO_DATASET')
if (
  (env.TEST_CLOCK || env.TEST_PAUSE_SEND || env.TEST_PAUSE_PROJECTION) &&
  !new URL(env.DATABASE_URL!).pathname.startsWith('/fandem_test')
)
  throw Error('Только тестовая база')
export const now = () => new Date(env.TEST_CLOCK || Date.now()).toISOString()
export const pool = new pg.Pool({
  application_name: 'fandem-api',
  connectionString: env.DATABASE_URL,
  connectionTimeoutMillis: 2400,
  max: 16,
})
pool.on('error', () => console.error('database disconnected'))
export type Tx = pg.PoolClient
export async function transaction<T>(work: (db: Tx) => Promise<T>, write = true, draftKey?: string) {
  const db = await pool.connect()
  try {
    await db.query(write ? 'begin' : 'begin isolation level repeatable read read only')
    // Draft transactions share a barrier with each other. Only their own logical
    // key is exclusive, including on first insert. Cross-document commands
    // acquire the write side before reading ownership, grants or draft versions.
    if (write && draftKey) {
      await db.query('select pg_advisory_xact_lock_shared(41001)')
      await db.query('select pg_advisory_xact_lock(hashtextextended($1, 41))', [draftKey])
    } else if (write) await db.query('select pg_advisory_xact_lock(41001)')
    const r = await work(db)
    await db.query('commit')
    return r
  } catch (e) {
    await db.query('rollback').catch(() => {})
    throw e
  } finally {
    db.release()
  }
}
