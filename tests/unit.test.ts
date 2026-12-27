import { test } from 'node:test'
import assert from 'node:assert/strict'
import { commission, inspect, iso, totals, distribute } from '../packages/domain/finance.ts'
import { csv } from '../apps/api/context.ts'
import type { LedgerRow } from '../packages/contracts/types.ts'
const header = 'account,external_id,kind,parent_id,occurred_at,currency,amount_minor\r\n'
const check = (s: string) => inspect(Buffer.from('\uFEFF' + header + s), 'studio-a', [])
const sale = 'studio-a,"x",sale,,2026-12-17T09:10:01Z,USD,15'
test('FD-T30 строгая дата, валюта, знак, тип и родитель', () => {
  assert.equal(iso('2026-02-29T23:59:00Z'), undefined)
  for (const row of [
    sale.replace('USD', 'EUR'),
    sale.replace(',15', ',-1'),
    sale.replace(',15', ',1e2'),
    sale.replace('17T', '32T'),
    sale.replace('Z', ''),
    sale.replace('sale,,', 'refund,b,').replace(',15', ',-1'),
  ])
    assert.equal(check(row).errors[0].row, 2)
  assert.equal(check(sale + '\r\n' + sale).duplicates, 1)
})
test('FD-T32 остаток, округление и порядок родителей', () => {
  const r = 'studio-a,r,refund,x,2026-12-18T00:00:00Z,USD,-5'
  const parsed = check(r + '\n' + sale)
  assert.deepEqual(parsed.errors, [])
  const rows: LedgerRow[] = parsed.rows
  rows[1].bps = 1000
  distribute(rows, rows[1])
  assert.equal(totals(rows).earnings, 1)
  assert.equal(check(r.replace('-5', '-16') + '\n' + sale).accepted, 0)
  assert.deepEqual(
    [15, 10, 0].map((x) => commission(x, 1000)),
    [2, 1, 0],
  )
})
test('FD-T33 формулы остаются текстом, отрицательные центы остаются числами', () => {
  assert.equal(
    csv([['  =1', '@test', -10]])
      .toString()
      .slice(1),
    '"\'  =1","\'@test",-10',
  )
})
