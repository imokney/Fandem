import { statfs, stat, readdir, readFile, writeFile, appendFile } from 'node:fs/promises'
import { join } from 'node:path'
import { request } from 'node:http'
import { pool, media, env } from '../db/connection.ts'
import { origin } from '../db/runtime.ts'
const dir = env.METRICS_DIR!,
  copies = env.BACKUP_DIR!
if (!dir || !copies) throw Error('Missing monitoring directories')
const read = async (name: string) =>
  JSON.parse(await readFile(join(dir, name + '.json'), 'utf8').catch(() => '{}'))
const alarms: string[] = []
const api = await read('api'),
  previous = await read('watch')
const now = Date.now()
if (!api.at || now - api.at > 30000) alarms.push('telemetry')
if (api.errors > (previous.api?.errors || 0) || api.workerErrors > (previous.api?.workerErrors || 0))
  alarms.push('errors')
if (api.p95 > 2000) alarms.push('slow')
if (api.closed - (previous.api?.closed || 0) > 10) alarms.push('sse')
const ready = await new Promise<boolean>((resolve) => {
  const r = request(
    {
      hostname: env.API_HOST || '127.0.0.1',
      port: Number(env.PORT || 4173),
      path: '/api/v1/ready',
      headers: { Host: origin.host },
    },
    (r) => {
      r.resume()
      resolve(r.statusCode === 200)
    },
  )
  r.on('error', () => resolve(false))
  r.setTimeout(4000, () => r.destroy())
  r.end()
})
if (!ready) alarms.push('unavailable')
let lag = 0
try {
  const metrics = await pool.query(
    "select min(payload->>'scheduledAt') due from documents where kind='jobs' and payload->>'state'='scheduled'",
  )
  lag = Math.max(0, now - (Date.parse(metrics.rows[0].due) || now))
  if (lag > 60000) alarms.push('jobs')
} catch {
  alarms.push('database')
} finally {
  await pool.end()
}
const disk = await statfs(media)
const free = disk.bavail * disk.bsize
if (free < disk.blocks * disk.bsize * 0.1) alarms.push('disk')
let last = 0
for (const f of await readdir(copies)) {
  const info = await stat(join(copies, f, 'manifest.enc')).catch(() => null)
  if (info?.isFile()) last = Math.max(last, info.mtimeMs)
}
if (!last || now - last > 26 * 3600000) alarms.push('backup-age')
const failed = await stat(join(copies, 'failed')).catch(() => null)
if (failed && failed.mtimeMs > last) alarms.push('backup-failed')
const summary = { at: now, api, lag, free, last, ready, alarms }
await writeFile(join(dir, 'watch.json'), JSON.stringify(summary))
if (alarms.length || previous.alarms?.length)
  await appendFile(
    join(dir, 'alerts.jsonl'),
    JSON.stringify({ at: now, alarms, status: alarms.length ? 'alert' : 'recovered' }) + '\n',
  )
console.log(JSON.stringify(summary))
if (alarms.length) process.exitCode = 1
