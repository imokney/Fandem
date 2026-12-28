import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react'
import type { NoteText, Command } from '../../packages/contracts/types'
import { tenant, actor, cache, ApiError, request, warn } from './ui'

type BufferText = { text: string; edit: number }
const buffers = new Map<string, Composer>()
export function clearDrafts() {
  for (const d of buffers.values()) d.dispose()
  buffers.clear()
}

// One writer and a single replaceable edit per private conversation. A submit
// freezes the selected edit, not the live buffer. Nothing retries a POST.
class Composer {
  org = tenant
  user: string
  url: string
  value: BufferText = { text: '', edit: 0 }
  saved = 0
  version = 0
  timer = 0
  writing?: Promise<void>
  sending = false
  error = false
  recovery?: string
  unknown?: { key: string; version: number }
  private listeners = new Set<() => void>()
  private sequence = 0
  private controller = new AbortController()
  constructor(user: string, url: string) {
    this.user = user
    this.url = url
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  snapshot = () => this.sequence
  emit = () => {
    this.sequence++
    this.listeners.forEach((fn) => fn())
  }
  get dirty() {
    return this.value.edit !== this.saved
  }
  get active() {
    return this.org === tenant && this.user === actor && !this.controller.signal.aborted
  }
  private check() {
    if (!this.active) throw Error('Сессия изменена')
  }
  dispose() {
    clearTimeout(this.timer)
    this.controller.abort()
    this.value.text = ''
    this.recovery = undefined
  }
  sync(note?: NoteText) {
    if (
      note &&
      note.version > this.version &&
      !this.dirty &&
      !this.writing &&
      !this.sending &&
      !this.unknown
    ) {
      this.version = note.version
      this.value = { text: note.text, edit: this.saved }
      this.emit()
    }
  }
  change = (text: string) => {
    this.value = { text, edit: this.value.edit + 1 }
    this.emit()
    clearTimeout(this.timer)
    this.timer = window.setTimeout(this.background, 300)
  }
  background = () => {
    if (this.dirty && !this.error && !this.sending && !this.unknown && this.active)
      void this.flush().catch(() => {})
  }
  private accept(note: NoteText, edit: number) {
    this.check()
    this.saved = edit
    this.version = note.version
    cache.setQueryData([this.user, this.url + '/draft', this.org], note)
  }
  private async save(item: BufferText) {
    try {
      this.check()
      const note = await request<NoteText>(
        this.url + '/draft',
        { text: item.text },
        this.version,
        'PUT',
        undefined,
        this.controller.signal,
      )
      this.accept(note, item.edit)
    } catch (e) {
      this.error = true
      if (this.active) warn(e)
      throw e
    } finally {
      this.writing = undefined
      this.emit()
    }
  }
  private async persist(item: BufferText) {
    if (this.writing) await this.writing
    if (item.edit === this.saved) return
    if (this.error) throw Error('Сначала сохраните черновик')
    this.writing = this.save(item)
    await this.writing
  }
  flush = async () => {
    clearTimeout(this.timer)
    if (this.sending || this.unknown) throw Error('Дождитесь сверки отправки')
    if (this.writing) await this.writing
    if (!this.sending && this.dirty) await this.persist(this.value)
  }
  retry = async () => {
    this.check()
    const current = await request<NoteText>(this.url + '/draft')
    this.check()
    if (
      current.version !== this.version &&
      !confirm('В другой вкладке сохранено «' + current.text + '». Заменить своим текстом?')
    )
      return
    this.version = current.version
    this.error = false
    await this.flush()
  }
  reconcile = async () => {
    const pending = this.unknown
    if (!pending) return
    this.check()
    const result = await request<NoteText & { receipt?: Command }>(
      this.url + '/draft?submission=' + encodeURIComponent(pending.key),
    )
    this.check()
    if (this.unknown !== pending) return
    if (result.receipt?.draftVersion === pending.version + 1) {
      this.recovery = undefined
      this.version = pending.version + 1
    }
    this.unknown = undefined
    this.error = result.version !== this.version
    this.emit()
    this.background()
  }
  async send(assignment: number) {
    if (this.sending || this.unknown || this.error || !this.value.text.trim()) return
    this.check()
    clearTimeout(this.timer)
    const item = this.value,
      key = crypto.randomUUID(),
      emptyEdit = item.edit + 1
    this.sending = true
    this.value = { text: '', edit: emptyEdit }
    this.emit()
    let dispatched = false
    try {
      await this.persist(item)
      this.check()
      dispatched = true
      const cmd = await request<Command>(
        this.url + '/messages',
        { text: item.text, draftVersion: this.version },
        assignment,
        'POST',
        key,
        this.controller.signal,
      )
      this.accept({ text: '', version: cmd.draftVersion! }, emptyEdit)
    } catch (e) {
      if (!this.active) return
      if (dispatched && !(e instanceof ApiError)) this.unknown = { key, version: this.version }
      if (this.value.edit === emptyEdit && !this.unknown) this.value = item
      else this.recovery = item.text
      if (e instanceof ApiError && e.status === 412) this.error = true
      throw e
    } finally {
      this.sending = false
      if (this.active) {
        this.emit()
        this.background()
        void cache.invalidateQueries({ queryKey: [this.user, this.url.split('/chats/')[0] + '/chats'] })
      }
    }
  }
}
export function useComposer(user: string, url: string, draft?: NoteText) {
  const key = JSON.stringify([user, url, tenant])
  let buffer = buffers.get(key)
  if (!buffer) {
    buffer = new Composer(user, url)
    buffers.set(key, buffer)
  }
  const d = buffer
  useSyncExternalStore(d.subscribe, d.snapshot)
  useLayoutEffect(() => d.sync(draft), [d, draft])
  useEffect(
    () => () => {
      d.background()
    },
    [d],
  )
  return d
}
