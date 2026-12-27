import { totals } from '../../packages/domain/finance.ts'
import type * as D from '../../packages/contracts/types.ts'
import { id, now } from '../../db/connection.ts'
import type { Chat, Data } from '../../db/store.ts'
import {
  active,
  allow,
  check,
  found,
  history,
  match,
  member,
  notify,
  inPeriod,
  csv,
  type Ctx,
} from './context.ts'
export const canChat = (r: string) => ['owner', 'manager', 'operator'].includes(r)
export const owners = (c: Ctx) =>
  c.members.filter((m) => m.granted && ['owner', 'manager'].includes(m.role)).map((m) => m.id)
export function assignment(d: Data, chat: Chat, actor: string, note: string, to?: D.Shift) {
  for (const cmd of d.commands)
    if (cmd.chatId === chat.chatId && cmd.state === 'queued') {
      cmd.state = 'blocked'
      cmd.version++
    }
  const fromShiftId = chat.shiftId
  const kind = !to
    ? 'release'
    : !fromShiftId && to.userId === actor
      ? 'claim'
      : d.shifts.some((s) => s.id === fromShiftId && s.userId === actor)
        ? 'transfer'
        : 'reassign'
  chat.handovers.unshift({ kind, fromShiftId, actor, at: now(), to: to?.userId, note })
  chat.shiftId = to?.id
  chat.assignmentVersion++
  if (to) notify(d, to.userId, 'chat', chat.chatId, 'Вам назначен чат')
  return { chatId: chat.chatId, shiftId: chat.shiftId, assignmentVersion: chat.assignmentVersion }
}
export function end(c: Pick<Ctx, 'd' | 'u'>, s: D.Shift) {
  for (const ch of c.d.chats.filter((x) => x.shiftId === s.id)) assignment(c.d, ch, c.u.id, 'Смена закрыта')
  s.state = 'closed'
  s.endedAt = now()
  s.version++
  return s
}
export function rate(d: Data, userId: string, at: string) {
  return (
    d.rates
      .filter((x) => x.userId === userId && x.startsAt <= at)
      .sort((a, b) => b.startsAt.localeCompare(a.startsAt))[0]?.bps || 0
  )
}
// Use the same projection at close and when reopening the report. Later refunds
// and reconciled messages must be reflected without mutating the stored shift.
function shiftView({ d, u }: Ctx, s: D.Shift): D.Shift {
  const own = s.userId === u.id
  const allowed = own || u.role === 'owner'
  const rows = allowed ? d.ledger.filter((r) => r.shiftId === s.id && r.userId === s.userId) : []
  const amounts = totals(rows)
  let summary: D.Shift['summary']
  const rates = new Set(rows.filter((r) => r.kind === 'sale').map((r) => r.bps))
  if (own && s.state === 'closed') {
    summary = {
      salesMinor: amounts.salesMinor,
      refundsMinor: amounts.refundsMinor,
      netMinor: amounts.netMinor,
      salesCount: amounts.count,
      commissionBps: rates.size === 1 ? [...rates][0] : undefined,
    }
  }
  return {
    ...s,
    summary,
    chatIds: d.chats.filter((ch) => ch.shiftId === s.id).map((ch) => ch.chatId),
    bps: rates.size
      ? rates.size === 1
        ? [...rates][0]
        : undefined
      : allowed
        ? rate(d, s.userId, s.startedAt || now())
        : undefined,
    earningsMinor: allowed ? amounts.earnings : undefined,
    transfers: d.chats
      .flatMap((x) =>
        x.handovers.filter((h, i) => {
          // Legacy rows are newest first. The next older recipient tells
          // whether the actor really held the chat before this change.
          const earlier = x.handovers[i + 1]
          return !!h.kind || !earlier || earlier.to === h.actor
        }),
      )
      .filter((h) =>
        h.kind
          ? h.kind === 'transfer' && h.fromShiftId === s.id
          : h.to &&
            h.to !== h.actor &&
            h.actor === s.userId &&
            s.startedAt &&
            h.at >= s.startedAt &&
            (!s.endedAt || s.endedAt > h.at),
      ).length,
  }
}
export async function work(c: Ctx) {
  const { d, op, u, lead, p, body, version, db, a, q } = c
  const user = u.id
  if (op === 'members') {
    const shared = await db.query<{ user_id: string; name: string }>(
      'select g.user_id, a.name from grants g join accounts a on a.org_id=g.org_id and a.id=g.account_id join grants viewer on viewer.account_id=a.id and viewer.org_id=a.org_id where g.enabled and viewer.enabled and viewer.user_id=$1 and a.org_id=active_org() order by a.id',
      [user],
    )
    return c.members
      .filter((m) => m.granted || u.role === 'owner')
      .map((m) => {
        const openShiftId = active(d, m.id)?.id
        return {
          ...m,
          accountNames: shared.rows.filter((row) => row.user_id === m.id).map((row) => row.name),
          openShiftId,
          taskCount: d.tasks.filter((t) => t.userId === m.id && !t.done).length,
          chatCount: openShiftId ? d.chats.filter((x) => x.shiftId === openShiftId).length : 0,
          bps: u.role === 'owner' ? rate(d, m.id, now()) : undefined,
        }
      })
  }
  if (op === 'grant') {
    const m = found(c.members.find((x) => x.id === p.userId)),
      b = body<D.GrantInput>()
    allow(!['owner', 'model'].includes(m.role))
    check(b.reason.trim())
    match(m.grantVersion, version)
    const s = active(d, m.id)
    if (!b.enabled) {
      if (s) end(c, s)
      for (const t of d.tasks)
        if (t.userId === m.id && !t.done) {
          t.needsAssignment = true
          t.version++
        }
      for (const j of d.jobs)
        if (j.userId === m.id && j.state === 'scheduled') {
          j.state = 'review'
          const x = [...d.posts, ...d.campaigns].find((x) => x.id === j.objectId)
          if (x) {
            x.state = 'needsReview'
            x.version++
          }
        }
      for (const r of d.rules)
        if (r.userId === m.id) {
          r.enabled = false
          r.version++
        }
    }
    history(d, 'grant', { ...b, userId: m.id, actor: user })
    await db.query(
      'update grants set enabled=$1,version=version+1,updated_at=now() where org_id=active_org() and account_id=$2 and user_id=$3',
      [b.enabled, a, m.id],
    )
    return { enabled: b.enabled, userId: m.id, version: version + 1 }
  }
  if (op === 'setRate') {
    const m = member(c, p.userId),
      b = body<D.SetRateInput>()
    const startsAt = new Date(b.startsAt).toISOString()
    check(
      startsAt > now() && !d.rates.some((r) => r.userId === m.id && r.startsAt === startsAt),
      'Нужна новая будущая дата',
    )
    const r = { ...b, startsAt, userId: m.id, version: d.rates.filter((x) => x.userId === m.id).length + 1 }
    d.rates.push(r)
    return r
  }
  if (op === 'shifts') return d.shifts.filter((s) => lead || s.userId === user).map((s) => shiftView(c, s))
  if (op === 'scheduleShift') {
    const b = body<D.ScheduleShiftInput>(),
      m = member(c, b.userId)
    allow(canChat(m.role))
    const start = new Date(b.startAt).toISOString(),
      end = new Date(b.endAt).toISOString()
    check(start < end, 'Проверьте начало и конец')
    check(
      !d.shifts.some(
        (s) => s.userId === m.id && s.scheduledStart && s.scheduledStart < end && s.scheduledEnd! > start,
      ),
      'Смена пересекается с другой',
      409,
    )
    const s = {
      id: id(),
      userId: m.id,
      scheduledStart: start,
      scheduledEnd: end,
      state: 'planned',
      version: 1,
      sentCount: 0,
    }
    d.shifts.push(s)
    return s
  }
  if (op === 'startShift') {
    const opened = active(d, user)
    if (opened) return opened
    const sid = body<D.StartShiftInput>().shiftId
    if (sid) {
      const s = found(d.shifts.find((s) => s.id === sid && s.userId === user && s.state === 'planned'))
      check(s.scheduledStart! <= now() && s.scheduledEnd! > now(), 'Вне времени смены')
      s.state = 'open'
      s.version++
      s.startedAt = now()
      return s
    }
    const s = { id: id(), userId: user, startedAt: now(), state: 'open', version: 1, sentCount: 0 }
    d.shifts.push(s)
    return s
  }
  if (op === 'endShift') {
    const s = found(d.shifts.find((s) => s.id === p.shiftId && s.userId === user))
    match(s.version, version)
    check(s.state === 'open', 'Смена закрыта', 409)
    return shiftView(c, end(c, s))
  }
  if (op === 'tasks')
    return d.tasks
      .filter(
        (t) => (lead || t.userId === user) && (!t.fanId || (canChat(u.role) && !!(lead || active(d, user)))),
      )
      .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
  if (op === 'createTask' || op === 'editTask') {
    const b = body<D.CreateTaskInput>(),
      m = member(c, b.userId)
    allow(lead || m.id === user)
    if (b.fanId) {
      allow(canChat(m.role) && canChat(u.role) && (lead || active(d, user)))
      found(d.fans.find((x) => x.id === b.fanId))
    }
    check(b.title.trim())
    const old =
      op === 'editTask' ? found(d.tasks.find((t) => t.id === p.taskId && (lead || t.userId === user))) : null
    if (old) {
      match(old.version, version)
      if (old.fanId) allow(lead || active(d, user))
    }
    const t = {
      ...b,
      dueAt: new Date(b.dueAt).toISOString(),
      id: old?.id || id(),
      version: (old?.version || 0) + 1,
    }
    if (old) d.tasks[d.tasks.indexOf(old)] = t
    else d.tasks.push(t)
    notify(d, m.id, 'task', t.id, t.done ? 'Задача выполнена' : old ? 'Задача обновлена' : 'Новая задача')
    c.audience = [m.id, ...owners(c), ...(old ? [old.userId] : [])]
    return t
  }
  if (op === 'templates')
    return d.templates
      .filter((t) => t.scope === 'shared' || t.userId === user)
      .map(({ userId: _uid, ...t }) => t)
  if (op === 'createTemplate' || op === 'editTemplate') {
    const b = body<D.CreateTemplateInput>()
    allow(b.scope === 'personal' || u.role !== 'operator')
    check(['shared', 'personal'].includes(b.scope) && b.name.trim() && b.text.trim())
    const old =
      op === 'editTemplate'
        ? found(d.templates.find((t) => t.id === p.templateId && (t.scope === 'shared' || t.userId === user)))
        : null
    if (old) {
      allow(old.scope === b.scope)
      match(old.version, version)
    }
    const t = { ...b, id: old?.id || id(), version: (old?.version || 0) + 1 }
    if (old) Object.assign(old, t)
    else d.templates.push({ ...t, userId: user })
    if (t.scope === 'personal') c.audience = [user]
    return t
  }
  if (op === 'audit' || op === 'auditCsv') {
    const rows = (
      await db.query<D.AuditEvent>(
        `select id::text,at,actor as "actorId",action,object_id as "objectId",outcome,request_id as "requestId" from events where org_id=active_org() and account_id=$1 and action not in ('saveDraft','readChat') order by id desc`,
        [a],
      )
    ).rows.filter(
      (r) =>
        inPeriod(new Date(r.at).toISOString(), q) &&
        (!q.actor || q.actor === r.actorId) &&
        (!q.filter || q.filter === r.action) &&
        (!q.object || q.object === r.objectId) &&
        (u.role === 'owner' ||
          ![
            'allocate',
            'commitCsv',
            'previewCsv',
            'setRate',
            'attribute',
            'training.sale',
            'training.refund',
            'manual.sale',
            'manual.refund',
          ].includes(r.action)),
    )
    return op === 'audit'
      ? rows
      : csv([
          ['UTC', 'actor', 'action', 'object', 'outcome', 'requestId'],
          ...rows.map((r) => [
            new Date(r.at).toISOString(),
            r.actorId,
            r.action,
            r.objectId,
            r.outcome,
            r.requestId,
          ]),
        ])
  }
}
