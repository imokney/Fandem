import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { S3Client, CreateBucketCommand, ListObjectsV2Command } from '@aws-sdk/client-s3'

// Dedicated HTTP service with a fresh in-memory store. Never use a configured endpoint.
export async function startS3() {
  const host = '127.0.0.1'
  const probe = createServer().listen(0, host)
  await once(probe, 'listening')
  const address = probe.address()
  if (!address || typeof address === 'string') throw Error('S3 test port')
  const { port } = address
  probe.close()
  await once(probe, 'close')
  const server = spawn(
    process.env.FD_S3_PYTHON || 'python',
    ['-m', 'moto.server', '-H', host, '-p', String(port)],
    { windowsHide: true, stdio: 'ignore' },
  )
  await once(server, 'spawn')
  const credentials = () => ({
    S3_ACCESS_KEY: randomBytes(10).toString('hex'),
    S3_SECRET_KEY: randomBytes(24).toString('hex'),
  })
  const app = credentials(),
    maintenance = credentials()
  const S3_ENDPOINT = 'http://' + host + ':' + port
  const S3_REGION = 'us-east-1'
  const S3_BUCKET = 'fd-staging-' + randomBytes(8).toString('hex')
  const destination = S3_BUCKET + '-restore'
  const client = new S3Client({
    region: S3_REGION,
    endpoint: S3_ENDPOINT,
    forcePathStyle: true,
    maxAttempts: 1,
    credentials: { accessKeyId: maintenance.S3_ACCESS_KEY, secretAccessKey: maintenance.S3_SECRET_KEY },
  })
  async function stop() {
    client.destroy()
    if (server.exitCode === null && server.signalCode === null) {
      const exit = once(server, 'exit')
      server.kill()
      await exit
    }
  }
  async function count(Bucket: string) {
    return (await client.send(new ListObjectsV2Command({ Bucket }))).KeyCount
  }
  try {
    for (let i = 0; ; i++) {
      if (server.exitCode !== null || i === 150) throw Error('Install moto[server] and set FD_S3_PYTHON')
      if (
        await fetch(S3_ENDPOINT, { signal: AbortSignal.timeout(1000) }).then(
          async (r) => {
            await r.body?.cancel()
            return r.ok
          },
          () => false,
        )
      )
        break
      await delay(100)
    }
    for (const Bucket of [S3_BUCKET, destination]) await client.send(new CreateBucketCommand({ Bucket }))
    return { app: { S3_ENDPOINT, S3_REGION, S3_BUCKET, ...app }, maintenance, destination, count, stop }
  } catch (e) {
    await stop()
    throw e
  }
}
