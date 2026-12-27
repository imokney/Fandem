import type * as D from '../packages/contracts/types.ts'
import type { Tx } from './connection.ts'
export type Chat = D.Ownership & {
  seedMessageId?: string
  fanId: string
  reads: Record<string, number>
  handovers: NonNullable<D.Chat['handovers']>
}
export type Row = D.LedgerRow & { fanId?: string; category?: string }
export type Audience = D.Audience & { campaignId: string; ids: string[]; userId: string }
export type Job = {
  id: string
  state: string
  scheduledAt: string
  userId: string
  revision: number
  kind: string
  objectId: string
  ids?: string[]
}
export type Data = {
  source: (D.SourceStatus & { gap?: number; paused?: boolean; loseNext?: boolean })[]
  fans: (D.Contact & { active: boolean; optOut?: boolean; available?: boolean })[]
  chats: Chat[]
  messages: D.Entry[]
  shifts: D.Shift[]
  rates: D.Rate[]
  notices: (D.Notice & { userId: string })[]
  tasks: D.WorkTask[]
  templates: (D.Template & { userId: string })[]
  drafts: (D.NoteText & { userId: string; chatId: string })[]
  commands: (D.Command & {
    userId: string
    chatId: string
    text: string
    assignmentVersion: number
    shiftId: string
    requestId: string
  })[]
  files: (D.MediaFile & { path: string; checksum: string })[]
  albums: D.Album[]
  favorites: (D.Favorite & { userId: string; albumId: string })[]
  offers: (D.Offer & { albumId: string; userId: string; shiftId: string; fanId: string })[]
  previews: (D.OfferView & D.PreviewOfferInput & { userId: string; assignmentVersion: number })[]
  posts: D.Post[]
  campaigns: D.Campaign[]
  audiences: Audience[]
  rules: (D.Rule & { userId: string; since: string })[]
  jobs: Job[]
  executions: D.Execution[]
  ledger: Row[]
  targets: D.Target[]
  sources: D.TrafficSource[]
  tracks: (D.TrafficEvent & D.TrackInput)[]
  imports: (D.ImportResult & { userId: string; expiresAt: string; fingerprint: string })[]
  history: { id: string; kind: string; at: string; record: unknown }[]
  effects: { id: string; at: string }[]
}
export const empty = (): Data => ({
  source: [],
  fans: [],
  chats: [],
  messages: [],
  shifts: [],
  rates: [],
  notices: [],
  tasks: [],
  templates: [],
  drafts: [],
  commands: [],
  files: [],
  albums: [],
  favorites: [],
  offers: [],
  previews: [],
  posts: [],
  campaigns: [],
  audiences: [],
  rules: [],
  jobs: [],
  executions: [],
  ledger: [],
  targets: [],
  sources: [],
  tracks: [],
  imports: [],
  history: [],
  effects: [],
})
type Doc = { kind: keyof Data; id: string; payload: Data[keyof Data][number] }
export async function loadDraft(db: Tx, a: string, user: string, chatId: string) {
  const d = empty()
  const docs = await db.query<Doc>(
    `select kind,payload from documents where org_id=active_org() and account_id=$1 and (
   (kind='chats' and id=$2) or (kind='drafts' and id=$3) or
   (kind='shifts' and payload->>'state'='open' and payload->>'userId'=$4))`,
    [a, chatId, JSON.stringify([user, chatId]), user],
  )
  for (const { kind, payload } of docs.rows) (d[kind] as Doc['payload'][]).push(payload)
  return d
}
export async function load(db: Tx, a: string, finance = true, kinds?: string[], chat?: string) {
  const d = empty()
  const docs = await db.query<Doc>(
    "select kind,payload from documents where org_id=active_org() and account_id=$1 and kind<>'history' and ($2::text[] is null or kind=any($2)) and ($3::text is null or kind='shifts' or (kind='chats' and id=$3) or (kind='messages' and payload->>'chatId'=$3)) order by created_at,id",
    [a, kinds ?? null, chat ?? null],
  )
  for (const { kind, payload } of docs.rows) (d[kind] as Doc['payload'][]).push(payload)
  if (finance)
    d.ledger = (
      await db.query<{ payload: Row }>(
        'select payload from ledger where org_id=active_org() and account_id=$1 order by occurred_at,id',
        [a],
      )
    ).rows.map((r) => r.payload)
  return d
}
function key(k: string, x: Doc['payload']) {
  if ('id' in x) return x.id
  switch (k) {
    case 'source':
      return 'channel'
    case 'drafts':
    case 'favorites':
    case 'rates':
    case 'targets':
      return JSON.stringify([
        'userId' in x ? x.userId : null,
        'albumId' in x
          ? x.albumId
          : 'chatId' in x
            ? x.chatId
            : 'startsAt' in x
              ? x.startsAt
              : 'startAt' in x
                ? x.startAt + '-' + x.endAt
                : null,
      ])
  }
  if ('commandId' in x) return x.commandId
  if ('previewId' in x) return x.previewId
  if ('chatId' in x) return x.chatId
  if ('eventId' in x) return x.eventId
  throw Error('missing document key ' + k)
}
export function snapshot(d: Data) {
  const result = new Map<string, string>()
  for (const k of Object.keys(d) as (keyof Data)[])
    for (const row of d[k]) result.set(k + ':' + key(k, row), JSON.stringify(row))
  return result
}
export async function save(db: Tx, a: string, d: Data, before: Map<string, string>, actor: string) {
  const changes: Doc[] = []
  for (const k of Object.keys(d) as (keyof Data)[])
    for (const row of d[k]) {
      const id = key(k, row)
      if (before.get(k + ':' + id) !== JSON.stringify(row)) changes.push({ id, kind: k, payload: row })
    }
  if (changes.some((x) => x.kind !== 'ledger'))
    await db.query(
      `insert into documents(org_id,account_id,kind,id,payload,author)
 select active_org(),$1,kind,id,payload,$2 from jsonb_to_recordset($3) x(kind text,id text,payload jsonb)
 on conflict(org_id,account_id,kind,id) do update set payload=excluded.payload,version=documents.version+1,author=$2,updated_at=now()`,
      [a, actor, JSON.stringify(changes.filter((x) => x.kind !== 'ledger'))],
    )
  if (changes.some((x) => x.kind === 'ledger'))
    await db.query(
      `insert into ledger select active_org(),$1,id,payload->>'kind',(payload->>'amountMinor')::bigint,(payload->>'occurredAt')::timestamptz,payload->>'parentId',payload from jsonb_to_recordset($2) x(id text,payload jsonb) on conflict(org_id,account_id,id) do update set payload=excluded.payload`,
      [a, JSON.stringify(changes.filter((x) => x.kind === 'ledger'))],
    )
  return changes.length
}
