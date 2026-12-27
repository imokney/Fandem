import { parse } from 'csv-parse/sync'
import type { LedgerRow } from '../contracts/types.ts'
export const commission = (amount: number, bps: number) =>
  Number((BigInt(amount) * BigInt(bps) + 5000n) / 10000n)
export function iso(value: string) {
  const m =
    /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(
      value,
    )
  if (
    !m ||
    !Number.isFinite(Date.parse(value)) ||
    !+m[2] ||
    +m[2] > 12 ||
    !+m[3] ||
    +m[3] > new Date(Date.UTC(+m[1], +m[2], 0)).getUTCDate()
  )
    return
  return new Date(value).toISOString()
}
const header = 'account,external_id,kind,parent_id,occurred_at,currency,amount_minor'
export function inspect(file: Buffer, account: string, ledger: LedgerRow[]) {
  const errors: { row: number; code: string }[] = [],
    rows: LedgerRow[] = [],
    seen = new Map(ledger.map((r) => [r.externalId, r])),
    line = new Map<string, number>()
  let duplicates = 0,
    records: string[][] = []
  try {
    records = parse(new TextDecoder('utf-8', { fatal: true }).decode(file), {
      bom: true,
      record_delimiter: ['\r\n', '\n'],
      relax_column_count: true,
    })
  } catch (e) {
    errors.push({ row: (e as { lines?: number }).lines || 1, code: 'CSV' })
  }
  if (records.shift()?.join(',') !== header) errors.push({ row: 1, code: 'HEADER' })
  if (!records.length || records.length > 10000) errors.push({ row: 1, code: 'SIZE' })
  else
    for (const [i, r] of records.entries()) {
      const row = i + 2,
        [a, id, kind, parent, date, currency, amount] = r,
        time = iso(date),
        n = Number(amount)
      const code =
        r.length !== 7
          ? 'COLUMNS'
          : a !== account
            ? 'ACCOUNT'
            : !/^[A-Za-z0-9._-]{1,128}$/.test(id)
              ? 'ID'
              : !time
                ? 'DATE'
                : currency !== 'USD'
                  ? 'CURRENCY'
                  : !/^-?\d+$/.test(amount) || Math.abs(n) > 1e9 || !n
                    ? 'AMOUNT'
                    : !((kind === 'sale' && n > 0 && !parent) || (kind === 'refund' && n < 0 && parent))
                      ? 'KIND'
                      : ''
      if (code) {
        errors.push({ row, code })
        continue
      }
      const old = seen.get(id)
      if (old) {
        if (
          old.amountMinor === n &&
          old.occurredAt === time &&
          old.kind === kind &&
          (old.parentId || '') === parent
        )
          duplicates++
        else errors.push({ row, code: 'DUPLICATE_EXTERNAL_ID' })
        continue
      }
      const x = {
        id,
        externalId: id,
        kind,
        parentId: parent || undefined,
        occurredAt: time!,
        currency,
        amountMinor: n,
        version: 1,
      }
      rows.push(x)
      seen.set(id, x)
      line.set(id, row)
    }
  const refunds = new Map<string, number>()
  for (const x of [...ledger, ...rows])
    if (x.kind === 'refund') {
      const key = x.parentId!,
        sale = seen.get(key),
        sum = (refunds.get(key) || 0) - x.amountMinor
      refunds.set(key, sum)
      if (
        line.has(x.id) &&
        (!sale || sale.kind !== 'sale' || sale.occurredAt > x.occurredAt || sum > sale.amountMinor)
      )
        errors.push({ row: line.get(x.id)!, code: 'REFUND' })
    }
  return {
    rows,
    errors,
    total: records.length,
    accepted: errors.length ? 0 : rows.length,
    duplicates,
    amountMinor: errors.length ? 0 : rows.reduce((n, x) => n + x.amountMinor, 0),
  }
}
export function distribute(rows: LedgerRow[], sale: LedgerRow) {
  let amount = sale.amountMinor,
    prev = commission(amount, sale.bps || 0)
  sale.earningsMinor = prev
  for (const x of rows
    .filter((x) => x.parentId === sale.id)
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id))) {
    amount += x.amountMinor
    const next = commission(amount, sale.bps || 0)
    Object.assign(x, {
      userId: sale.userId,
      bps: sale.bps,
      shiftId: sale.shiftId,
      sourceId: sale.sourceId,
      earningsMinor: next - prev,
    })
    prev = next
  }
}
export function totals(rows: LedgerRow[]) {
  let salesMinor = 0,
    refundsMinor = 0,
    count = 0,
    earnings = 0
  for (const x of rows) {
    if (x.kind === 'sale') {
      salesMinor += x.amountMinor
      count++
    } else refundsMinor -= x.amountMinor
    earnings += x.earningsMinor || 0
  }
  return {
    salesMinor,
    refundsMinor,
    netMinor: salesMinor - refundsMinor,
    count,
    earnings,
    average: count ? Math.round(salesMinor / count) : undefined,
  }
}
export const ratio = (n: number, d: number) => (d ? Math.round((n * 10000) / d) : undefined)
