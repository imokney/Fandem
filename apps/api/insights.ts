import { now } from '../../db/connection.ts'
import type { SummaryData } from '../../packages/contracts/index.ts'
import { totals } from '../../packages/domain/finance.ts'
import { inPeriod, type Ctx, check } from './context.ts'
import { period } from './ledger.ts'
import { active } from './context.ts'
import { queue } from './inbox.ts'
const day = 86400000
export function insights(c: Ctx): SummaryData | undefined {
  if (!['overview', 'stats'].includes(c.op)) return
  const { u, d, q } = c,
    asOf = now()
  q.to ||= new Date(Date.parse(asOf.slice(0, 10)) + day).toISOString()
  q.from ||= new Date(Date.parse(q.to) - 7 * day).toISOString()
  const { from, to, rows } = period(c),
    len = Date.parse(to) - Date.parse(from)
  check(len > 0 && len <= day * 366, 'Выберите период не более года')
  const tasks = d.tasks.filter((t) => !t.done && t.userId === u.id).length
  const summary: SummaryData = { from, to, asOf, metrics: [] }
  const add = (code: string, label: string, value?: number, unit = 'count') =>
    summary.metrics.push({ code, label, unit, value })
  if (u.role === 'content') {
    add('albums', 'Альбомы', d.albums.length)
    add('review', 'На согласовании', d.posts.filter((x) => x.state === 'review').length)
    add('scheduled', 'В расписании', d.posts.filter((x) => x.state === 'scheduled').length)
    add('tasks', 'Задачи', tasks)
    return summary
  }
  if (u.role !== 'model') {
    const chats = c.lead || active(d, u.id) ? queue(c) : []
    summary.unread = chats.filter((x) => x.unread).length
    summary.waiting = chats.filter((x) => x.waiting).length
    if (u.role === 'operator') {
      add('own', 'Мои чаты', chats.filter((x) => x.ownerId === u.id).length)
      add('waiting', 'Ждут ответа', summary.waiting)
      add('free', 'Свободны', chats.filter((x) => !x.shiftId).length)
      add('tasks', 'Задачи', tasks)
      const own = rows.filter((x) => x.userId === u.id)
      add('earnings', 'Мои начисления', totals(own).earnings, 'USD')
      const starts = new Map(d.shifts.filter((s) => s.userId === u.id).map((s) => [s.id, s.startedAt]))
      const groups = new Map<string | undefined, typeof own>()
      for (const row of own) {
        const key = row.shiftId && starts.has(row.shiftId) ? row.shiftId : undefined
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key)!.push(row)
      }
      summary.earningsByShift = [...groups].map(([shiftId, entries]) => {
        const rates = new Set(entries.map((r) => r.bps))
        return {
          shiftId,
          startedAt: shiftId ? starts.get(shiftId) : undefined,
          bps: rates.size === 1 ? entries[0].bps : undefined,
          earningsMinor: totals(entries).earnings,
        }
      })
      return summary
    }
    const samples: number[] = []
    for (const ch of d.chats) {
      let first: number | undefined
      for (const m of d.messages
        .filter((m) => m.seq && m.chatId === ch.chatId)
        .sort((x, y) => x.seq! - y.seq!)) {
        if (m.direction === 'in') {
          first ??= Date.parse(m.at)
          continue
        }
        if (first !== undefined && inPeriod(m.at, q)) samples.push((Date.parse(m.at) - first) / 1000)
        first = undefined
      }
    }
    samples.sort((a, b) => a - b)
    const n = samples.length
    summary.sample = n
    if (n) summary.median = Math.round((samples[Math.floor(n / 2)] + samples[Math.floor((n - 1) / 2)]) / 2)
    const team: Record<string, number> = {}
    for (const r of rows) {
      const user = r.userId || 'unassigned'
      team[user] = (team[user] || 0) + r.amountMinor
    }
    summary.team = team
    summary.unassigned = rows.filter((x) => x.kind === 'sale' && !x.userId).length
  }
  const t = totals(rows)
  add('sale', 'Продажи', t.salesMinor, 'USD')
  add('count', 'Покупки', t.count)
  add('avg', 'Средний чек', t.average, 'USD')
  add('refund', 'Возвраты', t.refundsMinor, 'USD')
  add('net', 'До комиссий', t.netMinor, 'USD')
  const target = d.targets.find((x) => x.startAt === from && x.endAt === to)
  summary.target = target?.amountMinor
  summary.targetVersion = target?.version || 1
  const past = d.ledger.filter((x) =>
    inPeriod(x.occurredAt, { from: new Date(Date.parse(from) - len).toISOString(), to: from }),
  )
  const prev = totals(past)
  summary.previous = prev.netMinor
  summary.baseline = [prev.salesMinor, prev.count, prev.average || 0, prev.refundsMinor, prev.netMinor]
  summary.days = []
  summary.groups = {}
  for (let i = Date.parse(from.slice(0, 10)); i < Date.parse(to); i += day) {
    const date = new Date(i).toISOString().slice(0, 10)
    const bucket = totals(rows.filter((x) => x.occurredAt.startsWith(date)))
    const oldDate = new Date(i - len).toISOString().slice(0, 10)
    summary.days.push({
      date,
      net: bucket.netMinor,
      previous: totals(past.filter((x) => x.occurredAt.startsWith(oldDate))).netMinor,
      values: [bucket.salesMinor, bucket.count, bucket.average || 0, bucket.refundsMinor, bucket.netMinor],
    })
  }
  for (const r of rows) {
    const group = r.category || d.albums.find((m) => m.id === r.albumId)?.name || 'Без категории'
    summary.groups[group] = (summary.groups[group] || 0) + r.amountMinor
  }
  return summary
}
