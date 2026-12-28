import { event, allow } from './context.ts'
import type { Tx } from '../../db/connection.ts'
import { load, snapshot, save, type Row } from '../../db/store.ts'
import { field, type Session } from './access.ts'
import { network } from '../../db/runtime.ts'
import { inspect, distribute, totals, ratio } from '../../packages/domain/finance.ts'
import type * as D from '../../packages/contracts/types.ts'
import { id, now, hash } from '../../db/connection.ts'
import { csv, member, found, history, check, match, inPeriod, type Ctx } from './context.ts'
import { rate, owners } from './work.ts'
export function period(c: Ctx) {
  const from = c.q.from || '0001-01-01T00:00:00.000Z',
    to = c.q.to || '9999-12-31T23:59:59.999Z'
  const rows = c.d.ledger.filter(
    (x) =>
      (!c.q.search || x.externalId.toLowerCase().includes(c.q.search.toLowerCase())) &&
      inPeriod(x.occurredAt, c.q) &&
      (!c.q.filter ||
        x.kind === c.q.filter ||
        x.albumId === c.q.filter ||
        x.userId === c.q.filter ||
        (c.q.filter === 'unassigned' && !x.userId)),
  )
  return { from, to, rows }
}
export async function finance(c: Ctx) {
  const { d, op, p, version, body, u, db, a } = c
  if (op === 'ledger' || op === 'ledgerCsv' || op === 'statement') {
    const { from, to, rows } = period(c)
    if (op === 'statement') {
      const { salesMinor, refundsMinor, netMinor } = totals(rows)
      return { from, to, currency: 'USD', salesMinor, refundsMinor, netMinor }
    }
    if (op === 'ledgerCsv')
      return csv([
        [
          'external_id',
          'kind',
          'occurred_at',
          'currency',
          'amount_minor',
          'parent_id',
          'user',
          'earnings_minor',
          'source',
        ],
        ...rows.map((r) => [
          r.externalId,
          r.kind,
          r.occurredAt,
          r.currency,
          r.amountMinor,
          r.parentId,
          r.userId,
          r.earningsMinor,
          r.sourceId,
        ]),
      ])
    return rows.map(({ fanId: _f, category: _g, ...r }) => r)
  }
  if (op === 'imports')
    return d.imports.map(({ userId: _u, fingerprint: _p, expiresAt: _e, ...r }) => r).reverse()
  if (op === 'previewCsv') {
    const file = found(c.file),
      fingerprint = hash(file)
    const { rows, ...summary } = inspect(file, a, d.ledger)
    const rec = { ...summary, id: id(), version: 1, expiresAt: new Date(Date.now() + 1800000).toISOString() }
    const { amountMinor: _amount, ...rest } = rec
    d.imports.push({
      ...rest,
      state: rec.errors.length ? 'invalid' : 'preview',
      userId: u.id,
      fingerprint,
      errorCount: rec.errors.length,
    })
    history(d, 'csv', { id: rec.id, file: file.toString('base64'), rows })
    return rec
  }
  if (op === 'commitCsv') {
    const imp = found(d.imports.find((x) => x.id === p.importId && x.userId === u.id))
    match(imp.version, version)
    check(imp.state === 'preview' && Date.parse(imp.expiresAt) > Date.now(), 'Проверьте файл заново')
    const file = Buffer.from(
      (
        await db.query(
          "select payload->'record'->>'file' as data from documents where org_id=active_org() and account_id=$1 and kind='history' and payload->>'kind'='csv' and payload->'record'->>'id'=$2",
          [a, imp.id],
        )
      ).rows[0].data,
      'base64',
    )
    const r = inspect(file, a, d.ledger)
    check(
      hash(file) === imp.fingerprint &&
        !r.errors.length &&
        imp.accepted === r.accepted &&
        imp.duplicates === r.duplicates,
      'Состав партии изменился. Загрузите файл заново.',
      409,
      'PREVIEW_CHANGED',
    )
    d.ledger.push(...r.rows.map((row) => (network ? { ...row, provenance: 'csv' } : row)))
    for (const sid of new Set(r.rows.map((x) => x.parentId).filter(Boolean))) {
      const sale = found(d.ledger.find((x) => x.id === sid))
      history(d, 'refund', { sale, refunds: r.rows.filter((r) => r.parentId === sale.id) })
      distribute(d.ledger, sale)
      sale.version++
    }
    imp.state = 'committed'
    imp.version++
    const { userId: _u, fingerprint: _p, expiresAt: _e, ...result } = imp
    return result
  }
  if (op === 'attribute' || op === 'allocate') {
    const s = found(d.ledger.find((x) => x.kind === 'sale' && x.id === p.saleId))
    match(s.version, version)
    const b = body<D.AllocateInput & D.AttributeInput>()
    check(b.reason.trim())
    history(d, op, {
      actor: u.id,
      reason: b.reason,
      old: [s, ...d.ledger.filter((x) => x.parentId === s.id)],
    })
    if (op === 'allocate') {
      const m = member(c, b.userId)
      if (b.shiftId)
        found(
          d.shifts.find(
            (x) =>
              x.id === b.shiftId &&
              x.userId === m.id &&
              x.startedAt &&
              x.startedAt <= s.occurredAt &&
              s.occurredAt < (x.endedAt || now()),
          ),
        )
      s.userId = m.id
      s.shiftId = b.shiftId
      s.bps = rate(d, m.id, s.occurredAt)
    } else s.sourceId = found(d.sources.find((x) => x.id === b.sourceId)).id
    s.version++
    distribute(d.ledger, s)
    return { saleId: s.id, userId: s.userId, sourceId: s.sourceId, shiftId: s.shiftId, version: s.version }
  }
  if (op === 'target') {
    const b = body<D.TargetInput>(),
      startAt = new Date(b.startAt).toISOString(),
      endAt = new Date(b.endAt).toISOString()
    check(startAt < endAt)
    const old = d.targets.find((x) => x.startAt === startAt && x.endAt === endAt)
    match(old?.version || 1, version)
    const r = { ...b, startAt, endAt, version: version + 1 }
    if (old) Object.assign(old, r)
    else d.targets.push(r)
    return r
  }
  if (op === 'addSource') {
    const b = body<D.AddSourceInput>(),
      alias = b.alias.toLowerCase()
    check(b.name.trim() && /^[a-z0-9_-]+$/.test(alias), 'Псевдоним из латинских букв, цифр, - или _')
    check(!d.sources.some((x) => x.alias === alias), 'Псевдоним занят', 409)
    const s = {
      id: id(),
      name: b.name,
      alias,
      clicks: 0,
      subscriptions: 0,
      costMinor: 0,
      netMinor: 0,
      version: 1,
    }
    d.sources.push(s)
    return s
  }
  if (op === 'track') {
    const b = body<D.TrackInput>(),
      s = found(d.sources.find((x) => x.id === p.sourceId)),
      at = new Date(b.at).toISOString()
    const old = d.tracks.find((x) => x.eventId === b.eventId)
    const event = { sourceId: s.id, at, kind: b.kind, eventId: b.eventId }
    if (old) {
      check(
        old.kind === b.kind &&
          old.sourceId === s.id &&
          old.at === at &&
          old.clickId === b.clickId &&
          old.amountMinor === b.amountMinor,
        'Конфликт события',
        409,
      )
      return event
    }
    if (b.kind === 'subscription') {
      const click = found(
        d.tracks.find((x) => x.eventId === b.clickId && x.kind === 'click' && x.sourceId === s.id),
      )
      check(
        click.at <= at && !d.tracks.some((x) => x.kind === 'subscription' && x.clickId === b.clickId),
        'Переход уже учтён или позже подписки',
        409,
      )
    }
    check((b.kind === 'cost') === !!b.amountMinor && (b.kind === 'subscription') === !!b.clickId)
    d.tracks.push({ ...b, ...event })
    return event
  }
  if (op === 'sources')
    return d.sources.map((s) => {
      const tracks = d.tracks.filter((x) => x.sourceId === s.id),
        inRange = tracks.filter((x) => inPeriod(x.at, c.q))
      const ids = inRange.filter((x) => x.kind === 'click').map((x) => x.eventId)
      const converted = tracks
        .filter((x) => x.clickId && ids.includes(x.clickId) && (!c.q.to || x.at < c.q.to))
        .map((x) => x.clickId)
      const costMinor = inRange.reduce((n, x) => n + (x.amountMinor || 0), 0),
        netMinor = totals(period(c).rows.filter((x) => x.sourceId === s.id)).netMinor
      c.audience = owners(c)
      return {
        ...s,
        clicks: ids.length,
        clickIds: ids.filter((i) => !converted.includes(i)),
        subscriptions: converted.length,
        costMinor,
        netMinor,
        conversionBps: ratio(converted.length, ids.length),
        roiBps: ratio(netMinor - costMinor, costMinor),
      }
    })
}

export async function trainingFact(
  db: Tx,
  s: Session,
  a: string,
  b: Record<string, unknown>,
  refund: boolean,
  training: boolean,
) {
  const d = await load(db, a, true, ['rates', 'shifts']),
    prev = snapshot(d)
  const provenance = training ? 'training' : 'manual',
    kind = refund ? 'refund' : 'sale'
  const externalId = field(b.externalId, 128),
    n = Number(b.amountMinor)
  check(
    /^[A-Za-z0-9._-]+$/.test(externalId) && Number.isSafeInteger(n) && n > 0 && n <= 1e9,
    'Проверьте ID и сумму',
  )
  const old = d.ledger.find((r) => r.externalId === externalId)
  if (old) {
    check(
      old.kind === kind &&
        old.provenance === provenance &&
        old.amountMinor === (refund ? -n : n) &&
        (refund ? old.parentId === b.parentId : old.shiftId === (b.shiftId || undefined)),
      'Другая операция с таким ID',
      409,
    )
    return old
  }
  const row: Row = {
    id: externalId,
    externalId,
    provenance,
    kind,
    currency: 'USD',
    occurredAt: now(),
    amountMinor: refund ? -n : n,
    version: 1,
  }
  if (refund) {
    const sale = found(d.ledger.find((r) => r.id === b.parentId && r.kind === 'sale'))
    allow(sale.provenance === provenance)
    check(
      n <=
        sale.amountMinor +
          d.ledger.filter((r) => r.parentId === sale.id).reduce((a, r) => a + r.amountMinor, 0),
      'Возврат превышает остаток',
      409,
    )
    row.parentId = sale.id
    d.ledger.push(row)
    sale.version++
    distribute(d.ledger, sale)
  } else {
    if (training || b.shiftId) {
      const shift = found(d.shifts.find((x) => x.id === b.shiftId && x.state === 'open'))
      row.userId = shift.userId
      row.shiftId = shift.id
      row.bps = rate(d, shift.userId, row.occurredAt)
    }
    d.ledger.push(row)
    distribute(d.ledger, row)
  }
  await save(db, a, d, prev, s.id)
  await event(db, a, s.id, provenance + '.' + kind, row.id, id(), row.userId ? [s.id, row.userId] : [s.id])
  return row
}
