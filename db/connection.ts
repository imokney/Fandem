import { dataset, network } from './runtime.ts'
export { dataset }
import pg from 'pg'
import { createHash, randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
export const id = () => randomUUID() as string
export const hash = (s: string | Buffer) => createHash('sha256').update(s).digest('hex')
export const env = process.env,
  media = resolve(env.MEDIA_ROOT || '.local/media')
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
export async function transaction<T>(
  work: (db: Tx) => Promise<T>,
  write = true,
  draftKey?: string,
  independent = false,
  scope?: string | { token: string },
) {
  const db = await pool.connect()
  try {
    await db.query(write ? 'begin' : 'begin isolation level repeatable read read only')
    // Cross-document commands acquire their existing lock first. Draft-only
    // writes never queue behind it. Send, automation and save serialize on
    // the same account/chat key, including a not-yet-created draft.
    const org = !network
      ? 'fd'
      : typeof scope === 'string'
        ? scope
        : scope
          ? (
              await db.query('select org_id from login_sessions where token=$1 and expires>now()', [
                hash(scope.token),
              ])
            ).rows[0]?.org_id
          : ''
    await db.query("select set_config('fandem.org',$1,true)", [org || ''])
    if (write && !independent) {
      if (!network) await db.query('select pg_advisory_xact_lock(41001)')
      else if (org) await db.query('select pg_advisory_xact_lock(hashtextextended($1,41001))', [org])
    }
    if (write && draftKey)
      await db.query('select pg_advisory_xact_lock(hashtextextended($1, 41))', [
        network ? JSON.stringify([org, draftKey]) : draftKey,
      ])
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
