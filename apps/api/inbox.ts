import type * as D from '../../packages/contracts/types.ts'
import { id } from '../../db/connection.ts'
import type { Data, Chat } from '../../db/store.ts'
import { active, allow, check, found, history, match, csv, type Ctx } from './context.ts'
import { assignment } from './work.ts'
export function contact(d: Data, fanId: string) {
  const { optOut: _o, available: _v, ...f } = found(d.fans.find((x) => x.id === fanId))
  const rows = d.ledger.filter((x) => x.fanId === fanId)
  return {
    ...f,
    paidMinor: rows.reduce((n, r) => n + r.amountMinor, 0),
    purchases: rows.filter((r) => r.kind === 'sale').length,
  }
}
export function owned(c: Ctx, ch: Chat) {
  const s = active(c.d, c.u.id)
  allow(s && s.id === ch.shiftId)
  return s!
}
export function entries(d: Data, ch: Chat) {
  return d.messages.filter((m) => m.chatId === ch.chatId).sort((a, b) => (a.seq || 0) - (b.seq || 0))
}
export function queue(c: Ctx) {
  const { d, u } = c
  const operators = d.shifts
    .filter((s) => s.state === 'open')
    .map((s) => ({ shiftId: s.id, name: found(c.members.find((m) => m.id === s.userId)).name }))
  return d.chats.map((ch) => {
    const msgs = entries(d, ch).filter((x) => x.kind === 'message'),
      last = msgs.at(-1)!,
      lastIncoming = msgs.findLast((x) => x.direction === 'in')!.seq!,
      f = contact(d, ch.fanId)
    const cmd = d.commands.findLast(
      (x) => x.chatId === ch.chatId && x.userId === u.id && x.state !== 'confirmed' && x.state !== 'blocked',
    )
    const pending = cmd
      ? { commandId: cmd.commandId, state: cmd.state, version: cmd.version, calls: cmd.calls }
      : undefined
    return {
      chatId: ch.chatId,
      fanId: ch.fanId,
      assignmentVersion: ch.assignmentVersion,
      shiftId: ch.shiftId,
      handovers: ch.handovers,
      operators,
      ownerId: d.shifts.find((s) => s.id === ch.shiftId)?.userId,
      displayName: f.displayName,
      unread: (ch.reads[u.id] || 0) < lastIncoming,
      waiting: last.direction === 'in',
      lastSeq: last.seq!,
      lastIncoming,
      lastText: last.text,
      lastAt: last.at,
      pending,
      contact: f,
    }
  })
}
export function inbox(c: Ctx) {
  const { d, p, u, version, op, body, lead } = c,
    user = u.id
  if (op === 'chats') return queue(c)
  if (op === 'fans') return d.fans.map((x) => contact(d, x.id))
  if (op === 'fansCsv')
    return csv([
      ['id', 'name', 'vip', 'tags'],
      ...d.fans.map((f) => [f.id, f.displayName, String(f.vip), f.tags.join(', ')]),
    ])
  if (p.fanId) {
    const f = found(d.fans.find((x) => x.id === p.fanId))
    if (op === 'fan') return contact(d, f.id)
    if (!lead) owned(c, found(d.chats.find((x) => x.fanId === f.id)))
    if (op === 'editFan') {
      match(f.version, version)
      const b = body<D.EditFanInput>()
      f.tags = [...new Set(b.tags.map((t) => t.trim()).filter(Boolean))]
      f.vip = b.vip
      f.version++
      return contact(d, f.id)
    }
    if (op === 'saveNote') {
      match(f.note?.version || 1, version)
      const note = { text: body<D.SaveNoteInput>().text, version: version + 1 }
      check(note.text.trim())
      history(d, 'note', { note, user, fanId: f.id })
      f.note = note
      return note
    }
  }
  if (!p.chatId) return
  const ch = found(d.chats.find((x) => x.chatId === p.chatId)),
    s = active(d, user)
  if (op === 'history')
    return d.messages
      .filter((m) => m.chatId === ch.chatId)
      .sort((a, b) => (a.seq && b.seq ? a.seq - b.seq : 0))
  if (op === 'claim') {
    allow(s)
    match(ch.assignmentVersion, version)
    check(!ch.shiftId, 'У чата уже есть ответственный', 409, 'ALREADY_ASSIGNED')
    return assignment(d, ch, user, 'Чат принят', s)
  }
  if (op === 'release' || op === 'transfer') {
    match(ch.assignmentVersion, version)
    const b = body<D.TransferInput>()
    if (!ch.shiftId || ch.shiftId !== s?.id) allow(lead && b.reason?.trim())
    if (op === 'release') {
      check(b.reason && b.reason.trim())
      return assignment(d, ch, user, b.reason)
    }
    const to = found(d.shifts.find((x) => x.state === 'open' && x.id === b.shiftId))
    check(to.id !== ch.shiftId && b.note.trim(), 'Укажите другого сотрудника и комментарий')
    return assignment(d, ch, user, b.note + (b.reason && b.reason !== b.note ? ' · ' + b.reason : ''), to)
  }
  if (op === 'readChat') {
    const seq = body<D.ReadChatInput>().seq
    found(entries(d, ch).find((x) => x.seq === seq && x.direction === 'in'))
    ch.reads[user] = Math.max(seq, ch.reads[user] || 0)
    c.audience = [user]
    return { chatId: ch.chatId, seq: ch.reads[user] }
  }
  if (op === 'draft' || op === 'saveDraft') {
    const old = d.drafts.find((x) => x.chatId === ch.chatId && x.userId === user)
    if (op === 'draft') return { text: old?.text || '', version: old?.version || 1 }
    owned(c, ch)
    match(old?.version || 1, version)
    const r = { text: body<D.SaveDraftInput>().text, version: version + 1 }
    if (old) Object.assign(old, r)
    else d.drafts.push({ ...r, userId: user, chatId: ch.chatId })
    c.audience = []
    return r
  }
  if (op === 'send') {
    const s = owned(c, ch)
    match(ch.assignmentVersion, version)
    const text = body<D.SendInput>().text
    check(text.trim())
    check(d.source[0].state === 'online', 'Нет связи. Сохраните черновик.', 503)
    check(
      !d.commands.some((x) => x.chatId === ch.chatId && ['queued', 'unknown', 'review'].includes(x.state)),
      'Дождитесь сверки предыдущей отправки',
      409,
    )
    const cmd = { commandId: id(), version: 1, state: 'queued' as const, calls: 0 }
    d.commands.push({
      ...cmd,
      userId: user,
      shiftId: s.id,
      chatId: ch.chatId,
      text,
      assignmentVersion: version,
      requestId: c.requestId,
    })
    c.object = cmd.commandId
    return cmd
  }
}
