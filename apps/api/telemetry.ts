import { writeFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
export const stats = { requests: 0, errors: 0, streams: 0, closed: 0, workerErrors: 0 }
const latencies: number[] = []
export function measure(ms: number, status: number) {
  stats.requests++
  if (status >= 500) stats.errors++
  latencies.push(ms)
  if (latencies.length > 500) latencies.shift()
}
export function collect(dir: string) {
  const dest = join(dir, 'api.json')
  const timer = setInterval(async () => {
    const values = latencies.slice().sort((a, b) => a - b)
    const data = JSON.stringify({
      ...stats,
      at: Date.now(),
      p95: values[Math.ceil(0.95 * values.length) - 1] || 0,
    })
    try {
      await writeFile(dest + '.tmp', data, { mode: 0o600 })
      await rename(dest + '.tmp', dest)
    } catch {
      console.error('telemetry unavailable')
    }
  }, 5000)
  timer.unref()
}
