import { test } from 'node:test'
import assert from 'node:assert/strict'
import { capabilities, consume, execute, type Message, type Provider } from '../packages/domain/provider.ts'
import { setTimeout as delay } from 'node:timers/promises'
const key = { org: 'complex-id-42', account: 'external-901', channel: 'async' }
const cmd = { commandId: 'command#9', chatId: 'peer:91', text: 'hello' }
const m: Message = {
  ...cmd,
  seq: 1,
  direction: 'out',
  messageId: 'delivery:111',
  sentAt: new Date().toISOString(),
}
test('async provider: lost response followed by receipt only, revocation and no outbound operations on CSV', async () => {
  const log = new Map<string, Message>()
  const channel: Provider = {
    async send(input) {
      log.set(input.commandId, m)
      throw Error('CONNECTION_LOST')
    },
    async receipt(input) {
      return log.get(input.commandId) ?? null
    },
  }
  const opts = { allowed: capabilities('training') }
  await assert.rejects(execute(channel, key, 'send', cmd, opts), /LOST/)
  assert.deepEqual(await execute(channel, key, 'receipt', cmd, opts), m)
  for (const name of ['disconnected', 'none', 'csv'])
    await assert.rejects(execute(channel, key, 'send', cmd, { allowed: capabilities(name) }), /UNAVAILABLE/)
  assert.equal(log.size, 1)
  await assert.rejects(execute(channel, key, 'receipt', cmd, { allowed: [] }), /UNAVAILABLE/)
  const never: Provider = {
    receipt: async (_, signal) => {
      await delay(100, null, { signal })
      return null
    },
  }
  await assert.rejects(execute(never, key, 'receipt', cmd, { ...opts, timeout: 10 }), {
    name: 'TimeoutError',
  })
  await assert.rejects(execute(never, key, 'receipt', cmd, { ...opts, signal: AbortSignal.abort() }), {
    name: 'AbortError',
  })
})
test('out-of-order, duplicate change, gap and deletion', () => {
  const second = { ...m, seq: 2, messageId: 'a2' },
    last = { ...m, seq: 3, messageId: 'a3', deleted: true }
  const log: Message[] = []
  const apply = (item: Message) => log.push(item)
  assert.deepEqual(consume(0, [last, m, m], apply), { cursor: 1, gap: true })
  assert.deepEqual(consume(1, [last, second, m], apply), { cursor: 3, gap: false })
  assert.deepEqual(log, [m, second, last])
  assert.throws(() => consume(0, [m, { ...m, text: 'conflict' }], apply), /CONFLICT/)
})

test('conflicting sequence rejects the whole batch before applying any prefix in either order', () => {
  const next = { ...m, seq: 4, messageId: 'delivery:four' }
  const preceding = { ...m, seq: 3, messageId: 'delivery:three' }
  const replacements: Partial<Message>[] = [
    { commandId: 'command#10' },
    { commandId: undefined },
    { direction: 'in' },
    { sentAt: new Date(Date.parse(m.sentAt) + 1).toISOString() },
    { messageId: 'other' },
    { chatId: 'other' },
    { text: 'other' },
    { deleted: true },
  ]
  for (const change of replacements) {
    const other = { ...next, ...change }
    for (const pair of [
      [next, other],
      [other, next],
    ]) {
      const applied: Message[] = []
      let cursor = 2
      assert.throws(
        () => {
          cursor = consume(cursor, [preceding, ...pair], (e) => applied.push(e)).cursor
        },
        { message: 'CONFLICT' },
      )
      assert.deepEqual(applied, [])
      assert.equal(cursor, 2)
      // Conflicts beyond a gap or behind the current cursor are still malformed.
      for (const from of [1, 4])
        assert.throws(() => consume(from, pair, () => assert.fail()), { message: 'CONFLICT' })
    }
  }
  const applied: Message[] = []
  const apply = (e: Message) => applied.push(e)
  assert.deepEqual(consume(2, [next, { ...next }], apply), { cursor: 2, gap: true })
  assert.deepEqual(applied, [])
  assert.deepEqual(consume(2, [next, preceding, { ...next }], apply), { cursor: 4, gap: false })
  assert.deepEqual(consume(4, [next, preceding], apply), { cursor: 4, gap: false })
  assert.deepEqual(applied, [preceding, next])
})
