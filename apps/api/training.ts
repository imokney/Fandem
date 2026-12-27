import { type Tx, now, id, transaction } from '../../db/connection.ts'
import { load, save, snapshot, type Data } from '../../db/store.ts'
import { active, event, found } from './context.ts'
import {
  execute,
  capabilities,
  consume,
  type Provider,
  type Message,
  type Binding,
} from '../../packages/domain/provider.ts'
type Command = Data['commands'][number]
export function training(db: Tx, a: string, d: Data): Provider {
  const receipt = async ({ commandId }: { commandId: string }) =>
    (
      await db.query<{ entry: Message }>(
        'select entry from provider_receipts where org_id=active_org() and account_id=$1 and command_id=$2',
        [a, commandId],
      )
    ).rows[0]?.entry ?? null
  const messages = (): Message[] =>
    d.messages
      .filter((m) => m.seq && m.direction && m.kind === 'message')
      .map((m) => ({
        chatId: m.chatId,
        seq: m.seq!,
        messageId: m.id,
        direction: m.direction as 'in' | 'out',
        text: m.text || '',
        commandId: m.commandId,
        sentAt: m.at,
      }))
  return {
    receipt,
    chats: async () => ({ items: d.chats.map((c) => ({ chatId: c.chatId })) }),
    history: async ({ chatId }) => ({ items: messages().filter((m) => m.chatId === chatId) }),
    changes: async ({ after }) => ({ items: messages().filter((m) => m.seq > after) }),
    send: async ({ commandId, chatId, text }) => {
      const old = await receipt({ commandId })
      if (old) return old
      const entry: Message = {
        messageId: id(),
        sentAt: now(),
        direction: 'out',
        chatId,
        text,
        commandId,
        seq: d.source[0].lastSeq + 1,
      }
      await db.query('insert into provider_receipts values(active_org(),$1,$2,$3)', [a, commandId, entry])
      return entry
    },
  }
}
export async function settle(
  db: Tx,
  key: Binding,
  d: Data,
  cmd: Command,
  source = training(db, key.account, d),
) {
  const s = d.source[0]
  const m = await execute(
    source,
    key,
    'receipt',
    { commandId: cmd.commandId },
    { allowed: capabilities(key.channel) },
  )
  cmd.version++
  cmd.state = 'review'
  if (
    !m ||
    m.commandId !== cmd.commandId ||
    m.chatId !== cmd.chatId ||
    m.text !== cmd.text ||
    m.direction !== 'out' ||
    m.deleted
  )
    return
  const result = consume(s.lastSeq, [m], (x) =>
    d.messages.push({
      id: x.messageId,
      at: x.sentAt,
      receivedAt: now(),
      seq: x.seq,
      kind: 'message',
      chatId: x.chatId,
      direction: x.direction,
      text: x.text,
      commandId: x.commandId,
    }),
  )
  if (result.gap || !d.messages.some((x) => x.commandId === m.commandId && x.id === m.messageId)) return
  s.lastSeq = result.cursor
  s.lastSyncAt = now()
  cmd.messageId = m.messageId
  cmd.state = 'confirmed'
  const shift = found(d.shifts.find((x) => x.id === cmd.shiftId))
  shift.sentCount++
}
export async function trainingTick(org: string, a: string) {
  await transaction(
    async (db) => {
      const d = await load(db, a, false, ['chats', 'messages', 'commands', 'shifts', 'source'])
      const before = snapshot(d),
        s = d.source[0]
      const channel = (
        await db.query('select channel from accounts where org_id=active_org() and id=$1 and not archived', [
          a,
        ])
      ).rows[0]?.channel
      const key = { org, account: a, channel }
      const cmd =
        d.commands.find((c) => c.state === 'unknown') || d.commands.find((c) => c.state === 'queued')
      if (!cmd) return
      const users = (
        await db.query(
          'select p.id,p.role,p.denied from people p join grants g on g.org_id=p.org_id and g.user_id=p.id where p.org_id=active_org() and g.account_id=$1 and g.enabled and p.active',
          [a],
        )
      ).rows
      const user = users.find((r) => r.id === cmd.userId),
        ch = d.chats.find((x) => x.chatId === cmd.chatId)
      if (cmd.state === 'unknown') {
        if (channel === 'training') await settle(db, key, d, cmd)
        else {
          cmd.state = 'review'
          cmd.version++
        }
      } else if (
        channel !== 'training' ||
        s.state !== 'online' ||
        !user ||
        user.denied.includes('send') ||
        !['owner', 'manager', 'operator'].includes(user.role) ||
        active(d, cmd.userId)?.id !== cmd.shiftId ||
        ch?.shiftId !== cmd.shiftId ||
        ch.assignmentVersion !== cmd.assignmentVersion
      ) {
        cmd.state = 'blocked'
        cmd.version++
      } else {
        await execute(
          training(db, a, d),
          key,
          'send',
          { chatId: cmd.chatId, text: cmd.text, commandId: cmd.commandId },
          { allowed: capabilities(channel) },
        )
        cmd.state = 'unknown'
        cmd.calls = 1
        cmd.version++
        s.calls = (s.calls || 0) + 1
      }
      await save(db, a, d, before, 'worker')
      await event(
        db,
        a,
        'worker',
        cmd.state,
        cmd.commandId,
        cmd.requestId,
        users.filter((x) => ['owner', 'manager'].includes(x.role) || x.id === cmd.userId).map((x) => x.id),
      )
      if (String(cmd.state) === 'confirmed')
        await event(
          db,
          a,
          'worker',
          'refresh',
          a,
          id(),
          d.shifts.filter((x) => x.state === 'open' && x.userId !== cmd.userId).map((x) => x.userId),
        )
    },
    true,
    undefined,
    false,
    org,
  )
}
