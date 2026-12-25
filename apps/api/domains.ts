import type { Ctx } from './context.ts'
import { work } from './work.ts'
import { source } from './source.ts'
import { inbox } from './inbox.ts'
import { studio } from './studio.ts'
import { planning } from './planning.ts'
import { finance } from './ledger.ts'
import { insights } from './insights.ts'
export async function domain(c: Ctx) {
  return (
    (await source(c)) ??
    (await work(c)) ??
    inbox(c) ??
    (await studio(c)) ??
    planning(c) ??
    (await finance(c)) ??
    insights(c)
  )
}
