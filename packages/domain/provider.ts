export type Binding = { org: string; account: string; channel: string }
export type Capability =
  | 'chats'
  | 'history'
  | 'changes'
  | 'send'
  | 'receipt'
  | 'media'
  | 'posts'
  | 'campaigns'
  | 'sales'
  | 'refunds'
  | 'csv'
export function capabilities(channel: string): Capability[] {
  if (channel === 'demo' || channel === 'training')
    return [
      'chats',
      'history',
      'changes',
      'send',
      'receipt',
      'media',
      'posts',
      'campaigns',
      'sales',
      'refunds',
      'csv',
    ]
  return channel === 'csv' ? ['csv', 'sales', 'refunds'] : []
}
export type Message = {
  messageId: string
  seq: number
  chatId: string
  sentAt: string
  direction: 'in' | 'out'
  text: string
  commandId?: string
  deleted?: boolean
}
export type Command = { commandId: string; chatId: string; text: string }
export type Page<T> = { items: T[]; next?: string }
export interface Operations {
  chats: [{ cursor?: string }, Page<{ chatId: string }>]
  history: [{ chatId: string; cursor?: string }, Page<Message>]
  changes: [{ after: number }, Page<Message>]
  send: [Command, Message]
  receipt: [{ commandId: string }, Message | null]
  media: [{ id: string }, Uint8Array]
  posts: [{ commandId: string; revision: number; media: string[]; text: string }, { externalId: string }]
  campaigns: [{ commandId: string; targets: string[]; text: string }, { externalId: string }]
  sales: [{ cursor?: string }, Page<Fact>]
  refunds: [{ cursor?: string }, Page<Fact>]
  csv: [{ payload: Uint8Array }, Fact[]]
}
type Fact = {
  externalId: string
  parentId?: string
  occurredAt: string
  amountMinor: number
  currency: 'USD'
}
export type Provider = {
  [K in keyof Operations]?: (arg: Operations[K][0], signal: AbortSignal) => Promise<Operations[K][1]>
}
export async function execute<K extends keyof Operations>(
  source: Provider,
  binding: Binding,
  op: K,
  input: Operations[K][0],
  options: { signal?: AbortSignal; timeout?: number; allowed: Capability[] },
): Promise<Operations[K][1]> {
  const task = source[op] as
    ((arg: Operations[K][0], signal: AbortSignal) => Promise<Operations[K][1]>) | undefined
  if (!task || !binding.org || !binding.account || !options.allowed.includes(op)) throw Error('UNAVAILABLE')
  const timeout = AbortSignal.timeout(options.timeout ?? 4000)
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout
  signal.throwIfAborted()
  let abort: () => void
  const stopped = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
  })
  try {
    return await Promise.race([task(input, signal), stopped])
  } finally {
    signal.removeEventListener('abort', abort!)
  }
}
// The cursor advances only over a contiguous, unambiguous prefix.
export function consume(previous: number, batch: Message[], apply: (event: Message) => void) {
  let cursor = previous
  const entries = new Map<number, Message>()
  for (const m of batch) {
    if (!Number.isSafeInteger(m.seq) || m.seq <= 0 || !m.messageId || !m.chatId) throw Error('INVALID_EVENT')
    const prior = entries.get(m.seq)
    if (
      prior &&
      (prior.messageId !== m.messageId ||
        prior.chatId !== m.chatId ||
        prior.commandId !== m.commandId ||
        prior.direction !== m.direction ||
        prior.sentAt !== m.sentAt ||
        prior.text !== m.text ||
        prior.deleted !== m.deleted)
    )
      throw Error('CONFLICT')
    entries.set(m.seq, m)
  }
  for (const m of [...entries.values()].sort((a, b) => a.seq - b.seq)) {
    if (m.seq <= cursor) continue
    if (m.seq !== cursor + 1) return { cursor, gap: true }
    apply(m)
    cursor = m.seq
  }
  return { cursor, gap: false }
}
