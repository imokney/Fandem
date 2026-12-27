import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { localStorage, s3Storage } from '../db/storage.ts'
test('private storage contract with local disk and loopback S3 protocol fixture', async () => {
  const objects = new Map<string, Buffer>()
  const service = createServer(async (req, res) => {
    const key = req.url!.split('?')[0]
    if (!req.headers.authorization?.startsWith('AWS4-HMAC-SHA256')) return res.writeHead(403).end()
    if (req.method === 'HEAD') return res.writeHead(200).end()
    if (req.method === 'PUT') {
      if (objects.has(key) && req.headers['if-none-match'] === '*') return res.writeHead(412).end()
      const parts: Buffer[] = []
      for await (const part of req) parts.push(part)
      objects.set(key, Buffer.concat(parts))
      return res.writeHead(200).end()
    }
    if (req.method === 'DELETE') {
      objects.delete(key)
      return res.writeHead(204).end()
    }
    const b = objects.get(key)
    if (!b) return res.writeHead(404).end()
    res.writeHead(200, { 'Content-Length': b.length })
    res.end(b)
  })
  service.listen(0, '127.0.0.1')
  await once(service, 'listening')
  try {
    const addr = service.address()
    assert.ok(addr && typeof addr !== 'string')
    const root = await mkdtemp(join(tmpdir(), 'fd-storage-'))
    const sample = randomBytes(128)
    for (const target of [
      localStorage(root),
      s3Storage('http://127.0.0.1:' + addr.port, 'fd-staging', 'local', randomBytes(20).toString('hex')),
    ]) {
      const key = 'agency/model/id'
      await target.ready()
      await target.put(key, sample)
      assert.deepEqual(await target.read(key), sample)
      await assert.rejects(target.put(key, sample))
      await assert.rejects(async () => target.read('other/model/id'))
      await assert.rejects(async () => target.read('../id'))
      await target.remove(key)
      await assert.rejects(async () => target.read(key))
    }
    assert.equal(objects.size, 0)
  } finally {
    service.closeAllConnections()
    service.close()
  }
})
