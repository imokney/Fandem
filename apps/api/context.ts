import type { Tx } from '../../db/connection.ts'
import { id, now } from '../../db/connection.ts'
import type { Data } from '../../db/store.ts'
import type { DemoIdentity, Member } from '../../packages/contracts/types.ts'
import type { Account } from '../../packages/demo-source/adapter.mts'
export class Problem extends Error {
  status: number
  code: string
  currentVersion?: number
  constructor(status: number, message: string, code = 'INVALID', current?: number) {
    super(message)
    this.status = status
    this.code = code
    this.currentVersion = current
  }
}
export function check(
  value: unknown,
  message = 'Проверьте поля формы',
  status = 422,
  code = 'INVALID',
): asserts value {
  if (!value) throw new Problem(status, message, code)
}
export function allow(value: unknown) {
  check(value, 'Нет доступа к действию', 403, 'FORBIDDEN')
}
export function found<T>(x: T | undefined | null) {
  check(x != null, 'Объект не найден', 404, 'NOT_FOUND')
  return x
}
export function match(version: number, expected: number) {
  if (version !== expected)
    throw new Problem(412, 'Данные уже изменены. Проверьте текущую версию.', 'STALE_VERSION', version)
}
export type Params = Record<string, string>
export type Ctx = {
  db: Tx
  op: string
  a: Account
  u: DemoIdentity
  d: Data
  p: Params
  q: Params
  version: number
  requestId: string
  body: <T>() => T
  file?: Buffer
  members: Member[]
  lead: boolean
  audience?: string[]
  object?: string
}
export const active = (d: Data, userId: string) =>
  d.shifts.find((s) => s.state === 'open' && s.userId === userId)
export const member = (c: Ctx, userId: string) => found(c.members.find((m) => m.id === userId && m.granted))
export const history = (d: Data, kind: string, record: unknown) =>
  d.history.push({ kind, id: id(), record: structuredClone(record), at: now() })
export function notify(d: Data, userId: string, kind: string, objectId: string, title: string) {
  d.notices.push({
    id: id(),
    userId,
    kind,
    accountId: d.source[0].accountId,
    objectId,
    title,
    read: false,
    createdAt: now(),
    version: 1,
  })
}
export async function event(
  db: Tx,
  a: string,
  actor: string,
  action: string,
  object: string,
  request: string,
  audience?: string[],
  outcome = 'ok',
) {
  await db.query(
    `with n as (update organizations set cursor=cursor+1 where org_id='fd' returning cursor)
insert into events(org_id,id,account_id,actor,action,object_id,request_id,outcome,audience) select 'fd',cursor,$1,$2,$3,$4,$5,$6,$7 from n`,
    [a, actor, action, object, request, outcome, audience],
  )
}
export function csv(rows: (string | number | undefined)[][]) {
  return Buffer.from(
    '\uFEFF' +
      rows
        .map((row) =>
          row
            .map((v) =>
              typeof v === 'number'
                ? v
                : '"' +
                  (/^\s*[=+−@-]|^[\t\r\n]/.test(v || '') ? "'" : '') +
                  (v || '').replaceAll('"', '""') +
                  '"',
            )
            .join(','),
        )
        .join('\r\n'),
  )
}
export const inPeriod = (at: string, q: Params) => (!q.from || at >= q.from) && (!q.to || at < q.to)
