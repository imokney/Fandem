import { stats } from './telemetry.ts'
import { execute, capabilities, type Provider } from '../../packages/domain/provider.ts'
import { network } from '../../db/runtime.ts'
import { settle, trainingTick } from './training.ts'
import type { Session } from './access.ts'
import {
  accounts,
  createSandbox,
  UnknownResult,
  type Account,
  type ChatPort,
} from '../../packages/demo-source/adapter.mts'
import { now, transaction, id, env, type Tx, pool } from '../../db/connection.ts'
import { load, save, snapshot, type Data } from '../../db/store.ts'
import type * as D from '../../packages/contracts/types.ts'
import { active, allow, found, event, type Ctx } from './context.ts'
import { planTick } from './planning.ts'
import { demo } from './identity.ts'
type Command = Data['commands'][number]
export function demoProvider(port: ChatPort): Provider {
  return {
    chats: async () => ({ items: port.list().map((c) => ({ chatId: c.id })) }),
    history: async ({ chatId }) => ({ items: port.history(chatId) }),
    changes: async ({ after }) => ({ items: port.changesSince(after) }),
    receipt: async ({ commandId }) => port.receipt(commandId),
    send: async (cmd) => port.send(cmd),
  }
}
export function status(d: Data, lead = true) {
  const { gap: _gap, ...s } = d.source[0]
  return {
    ...s,
    oldestJobAt: lead
      ? d.jobs
          .filter((j) => j.state === 'scheduled')
          .map((j) => j.scheduledAt)
          .sort()[0]
      : undefined,
    unknownCount: d.commands.filter((x) => x.state === 'unknown' || x.state === 'review').length,
    paused: lead ? s.paused : undefined,
    loseNext: lead ? s.loseNext : undefined,
    calls: lead ? s.calls : undefined,
  }
}
async function provider(db: Tx) {
  const raw = (await db.query("select snapshot::text raw from simulator where org_id='fd' for update"))
    .rows[0]?.raw
  if (!raw) throw Error('BAD_SNAPSHOT')
  return createSandbox(raw)
}
export async function checkSnapshot() {
  await transaction(async (db) => {
    try {
      await provider(db)
    } catch (e) {
      if (!(
        e instanceof SyntaxError ||
        e instanceof TypeError ||
        (e instanceof Error && e.message === 'BAD_SNAPSHOT')
      ))
        throw e
      for (const a of accounts) {
        const d = await load(db, a, false),
          before = snapshot(d)
        d.source[0].state = 'error'
        await save(db, a, d, before, 'worker')
        await event(db, a, 'worker', 'snapshotError', a, id(), ['mark', 'nika'], 'error')
      }
    }
  })
}
function ingest(d: Data, port: ChatPort) {
  const s = d.source[0]
  let rows
  try {
    rows = port.changesSince(s.lastSeq)
  } catch {
    rows = port.changesSince(0)
    s.lastSeq = 0
  }
  for (const m of rows) {
    if (m.seq !== s.lastSeq + 1) {
      s.state = 'error'
      return
    }
    const old = d.messages.find((x) => x.seq === m.seq || x.id === m.messageId)
    if (old && (old.text !== m.text || old.seq !== m.seq || old.chatId !== m.chatId)) {
      s.state = 'error'
      return
    }
    if (!old)
      d.messages.push({
        id: m.messageId,
        kind: 'message',
        seq: m.seq,
        direction: m.direction,
        at: m.sentAt,
        text: m.text,
        chatId: m.chatId,
        commandId: m.commandId,
        receivedAt: now(),
      })
    s.lastSeq = m.seq
  }
  s.state = 'online'
  s.lastSyncAt = now()
  delete s.gap
}
function reconcile(port: ChatPort, d: Data, cmd: Command) {
  const m = port.receipt(cmd.commandId)
  if (!m || m.chatId !== cmd.chatId || m.text !== cmd.text) {
    cmd.state = 'review'
    cmd.version++
    return
  }
  ingest(d, port)
  if (d.source[0].state === 'error') {
    cmd.state = 'review'
    return
  }
  cmd.messageId = m.messageId
  cmd.version++
  cmd.state = 'confirmed'
  const shift = found(d.shifts.find((s) => s.id === cmd.shiftId))
  shift.sentCount++
}
export async function source(c: Ctx) {
  const { d, a, db, op, p, lead, u } = c,
    s = d.source[0]
  if (op === 'sourceStatus') {
    const result = status(d, lead)
    if (!lead)
      result.unknownCount = d.commands.filter(
        (x) => x.userId === u.id && ['unknown', 'review'].includes(x.state),
      ).length
    return result
  }
  if (p.commandId) {
    const cmd = found(d.commands.find((x) => x.commandId === p.commandId && (lead || x.userId === u.id)))
    if (
      op === 'reconcile' &&
      ['unknown', 'review'].includes(cmd.state) &&
      !s.paused &&
      s.state === 'online'
    ) {
      if (network) await settle(db, { org: (u as Session).org!, account: a, channel: 'training' }, d, cmd)
      else reconcile((await provider(db)).channel(a as Account), d, cmd)
    }
    const { state, version, commandId, messageId, calls } = cmd
    return { state, version, commandId, messageId, calls }
  }
  if (op !== 'sourceControl') return
  allow(demo())
  const b = c.body<D.SourceControlInput>()
  if (['connect', 'sync', 'disconnect', 'gap'].includes(b.action)) {
    c.audience = c.members.filter((m) => m.granted).map((m) => m.id)
    c.object = a
  }
  switch (b.action) {
    case 'disconnect':
      s.state = 'offline'
      break
    case 'connect':
    case 'sync': {
      const box = await provider(db)
      ingest(d, box.channel(a as Account))
      break
    }
    case 'gap': {
      found(d.chats.find((x) => x.chatId === b.chatId))
      const box = await provider(db)
      const gap = box.simulateGap(a as Account, b.chatId)
      s.gap = Math.min(...gap.map((m) => m.seq))
      s.state = 'stale'
      await db.query("update simulator set snapshot=$1 where org_id='fd'", [box.save()])
      break
    }
    case 'loseNextResponse':
      s.loseNext = true
      break
    case 'pauseReconcile':
      s.paused = true
      break
    case 'resumeReconcile':
      s.paused = false
      break
    default:
      return
  }
  return status(d)
}
async function tick(db: Tx, a: Account) {
  const d = await load(db, a, false),
    s = d.source[0],
    before = snapshot(d)
  const grants = (await db.query('select user_id from grants where enabled and account_id=$1', [a])).rows.map(
    (x) => x.user_id as string,
  )
  if (s.state === 'stale' && s.gap && !s.paused) ingest(d, (await provider(db)).channel(a))
  const cmd = d.commands.find(
    (x) => x.state === 'queued' || (x.state === 'unknown' && !s.paused && !env.TEST_PAUSE_PROJECTION),
  )
  if (cmd && s.state === 'online') {
    const ch = found(d.chats.find((x) => x.chatId === cmd.chatId)),
      box = await provider(db),
      port = box.channel(a)
    if (cmd.state === 'unknown') reconcile(port, d, cmd)
    else if (
      !grants.includes(cmd.userId) ||
      active(d, cmd.userId)?.id !== cmd.shiftId ||
      ch.shiftId !== cmd.shiftId ||
      ch.assignmentVersion !== cmd.assignmentVersion
    ) {
      cmd.state = 'blocked'
      cmd.version++
    } else if (!env.TEST_PAUSE_SEND) {
      const receipt = port.receipt(cmd.commandId)
      if (!receipt) {
        if (s.loseNext) box.loseNextResponse(a)
        let lost = false
        try {
          await execute(
            demoProvider(port),
            { org: 'fd', account: a, channel: 'demo' },
            'send',
            { commandId: cmd.commandId, chatId: cmd.chatId, text: cmd.text },
            { allowed: capabilities('demo') },
          )
        } catch (e) {
          if (!(e instanceof UnknownResult)) throw e
          lost = true
        }
        await db.query("insert into calls(org_id,account_id,command_id,lost) values('fd',$1,$2,$3)", [
          a,
          cmd.commandId,
          lost,
        ])
        await db.query("update simulator set snapshot=$1 where org_id='fd'", [box.save()])
        s.loseNext = false
        s.calls = (s.calls || 0) + 1
      }
      cmd.calls = 1
      cmd.state = 'unknown'
      cmd.version++
    }
  }
  if (await save(db, a, d, before, 'worker')) {
    await event(
      db,
      a,
      'worker',
      cmd?.state || 'sync',
      cmd?.commandId || a,
      cmd?.requestId || id(),
      cmd ? [cmd.userId, ...grants.filter((u) => ['mark', 'nika'].includes(u))] : grants,
    )
    if (cmd?.state === 'confirmed')
      await event(
        db,
        a,
        'worker',
        'refresh',
        a,
        id(),
        d.shifts.filter((s) => s.state === 'open' && s.userId !== cmd.userId).map((s) => s.userId),
      )
  }
}
export let heartbeat = Date.now()
export function worker() {
  let busy = false,
    round = 0
  const timer = setInterval(async () => {
    if (busy) return
    busy = true
    try {
      const pending = await pool.query(
        `select distinct org_id,account_id from documents where (kind='commands' and payload->>'state' in ('queued','unknown')) or (kind='source' and payload->>'state'='stale')`,
      )
      if (network) await Promise.all(pending.rows.map((r) => trainingTick(r.org_id, r.account_id)))
      else
        for (const a of accounts)
          if (pending.rows.some((r) => r.account_id === a)) await transaction((db) => tick(db, a))
      if (++round % 4 === 0) await planTick()
      heartbeat = Date.now()
    } catch (e) {
      stats.workerErrors++
      console.error('worker', (e as Error).name)
    } finally {
      busy = false
    }
  }, 180)
  return timer.unref()
}
