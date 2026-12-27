import { overlay, feedback, changeTheme } from './motion'
import { createPortal } from 'react-dom'
import {
  createContext,
  useContext,
  useRef,
  useLayoutEffect,
  useState,
  type ReactNode,
  type CSSProperties,
  type FormEvent,
} from 'react'
import { useQuery, QueryClient, QueryCache } from '@tanstack/react-query'
import {
  Activity,
  Archive,
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  Banknote,
  Bell,
  CalendarDays,
  CalendarPlus,
  ChartNoAxesCombined,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Circle,
  CircleCheck,
  CircleUserRound,
  Clock3,
  Copy,
  Download,
  Ellipsis,
  GripVertical,
  History,
  Images,
  Inbox,
  Info,
  Languages,
  LayoutDashboard,
  LayoutGrid,
  Link2,
  ListChecks,
  ListFilter,
  LogOut,
  Megaphone,
  Menu,
  MessagesSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  PenLine,
  Play,
  Plus,
  Receipt,
  RotateCcw,
  Search as SearchIcon,
  SendHorizontal,
  Settings,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Star,
  Sun,
  Trash2,
  Upload,
  Users,
  UsersRound,
  Wallet,
  Workflow,
  X,
  Zap,
} from 'lucide-react'
const icons = {
  Activity,
  Archive,
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  Banknote,
  Bell,
  CalendarDays,
  CalendarPlus,
  ChartNoAxesCombined,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Circle,
  CircleCheck,
  CircleUserRound,
  Clock3,
  Copy,
  Download,
  Ellipsis,
  GripVertical,
  History,
  Images,
  Inbox,
  Info,
  Languages,
  LayoutDashboard,
  LayoutGrid,
  Link2,
  ListChecks,
  ListFilter,
  LogOut,
  Megaphone,
  Menu,
  MessagesSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  PenLine,
  Play,
  Plus,
  Receipt,
  RotateCcw,
  Search: SearchIcon,
  SendHorizontal,
  Settings,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Star,
  Sun,
  Trash2,
  Upload,
  Users,
  UsersRound,
  Wallet,
  Workflow,
  X,
  Zap,
}
import type * as D from '../../packages/contracts/types'
import { ui, profiles } from '../../packages/contracts'
export type Node = ReactNode
export type Run = (
  path: string,
  body?: unknown,
  version?: number,
  method?: string,
  key?: string,
) => Promise<unknown>
export type AppState = {
  me: D.Viewer
  account: D.Account
  a: string
  cfg: D.Config
  set: (change: Partial<D.Config>, preset?: boolean) => void
  lead: boolean
  go: (path: string) => void
  panel: (name: string) => void
  switchAccount: (id: string, path?: string) => void
  run: Run
  source?: D.SourceStatus
  shift?: D.Shift
  people: D.Member[]
  shifts: D.Shift[]
  status: string
  retry: () => void
}
export const Context = createContext<AppState>(null!)
export const useApp = () => useContext(Context)
export let api = '/api/v1'
export function warn(error: unknown) {
  window.dispatchEvent(
    new CustomEvent('warning', { detail: error instanceof Error ? error.message : String(error) }),
  )
}
export const cache = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 20000 } },
  queryCache: new QueryCache({ onError: warn }),
})
export let actor = ''
export let tenant = ''
let users: { id: string; name: string }[] | undefined
export function identify(value: string, org = '', directory?: typeof users) {
  tenant = org || ''
  users = directory
  api = '/api/v1' + (tenant ? '/org/' + tenant : '')
  actor = value
}
export class ApiError extends Error {
  status = 0
  currentVersion?: number
}
export async function request<T>(
  path: string,
  body?: unknown,
  version?: number,
  method = 'POST',
  key: string = crypto.randomUUID(),
  signal?: AbortSignal,
): Promise<T> {
  const write = body !== undefined,
    form = body instanceof FormData
  const resp = await fetch((path === '/me' || path === '/ready' ? '/api/v1' : api) + path, {
    signal,
    method: write ? method : 'GET',
    headers: {
      ...(actor && path !== '/me' ? { 'X-FD-User': actor } : {}),
      ...(write
        ? {
            'Idempotency-Key': key,
            ...(form ? {} : { 'Content-Type': 'application/json' }),
            ...(version ? { 'If-Match': '"' + version + '"' } : {}),
          }
        : {}),
    },
    body: form ? body : JSON.stringify(body),
  })
  const json = await resp.json()
  if (!resp.ok) {
    if (resp.status === 401 && path !== '/me') window.dispatchEvent(new Event('session-end'))
    throw Object.assign(new ApiError(json.message || 'Нет соединения'), {
      status: resp.status,
      currentVersion: json.currentVersion,
    })
  }
  if (json.nextCursor && !write) {
    const u = new URL(path, location.origin)
    u.searchParams.set('cursor', json.nextCursor)
    json.data.push(
      ...(await request<unknown[]>(
        u.pathname + u.search,
        undefined,
        undefined,
        undefined,
        undefined,
        signal,
      )),
    )
  }
  return json.data
}
export function useRead<T>(path: string, enabled = true) {
  return useQuery({
    queryKey: [actor, path, tenant],
    queryFn: ({ signal }) => request<T>(path, undefined, undefined, undefined, undefined, signal),
    enabled,
  }).data
}
export const label = (role: string) => ui.roles.find((r) => r.id === role)?.label
export const name = (uid?: string) => (users ?? profiles).find((x) => x.id === uid)?.name || 'Без назначения'
export const money = (n: number, minimumFractionDigits = 0) =>
  (n < 0 ? '−' : '') +
  '$' +
  (Math.abs(n) / 100).toLocaleString('ru-RU', { minimumFractionDigits, maximumFractionDigits: 2 })
export const stamp = (iso?: string) => (iso ? iso.slice(0, 16).replace('T', ' ') : '—')
export const dt = (offset = 60) => new Date(Date.now() + offset * 60000).toISOString().slice(0, 16)
export const field = (f: FormData, k: string) => String(f.get(k) || '').trim()
export const dateField = (f: FormData, k = 'at') => new Date(field(f, k) + 'Z').toISOString()
export function I({ k, n = 18 }: { k: string; n?: number }) {
  const Icon = icons[k as keyof typeof icons] || icons.Circle
  return <Icon className="icon" size={n} strokeWidth={1.8} aria-hidden />
}
export function Btn({
  children,
  icon,
  cl = 'minor',
  on,
  title,
  disabled = false,
}: {
  children?: Node
  icon?: string
  cl?: string
  title?: string
  on: () => unknown
  disabled?: boolean
}) {
  const [busy, set] = useState(false)
  return (
    <button
      type="button"
      className={cl}
      title={title}
      aria-label={title}
      disabled={disabled || busy}
      onClick={async (event) => {
        const el = event.currentTarget
        if (el.matches('.themebtn')) return changeTheme(el, on)
        feedback(el)
        try {
          const result = on()
          if (result instanceof Promise) {
            set(true)
            await result
          }
        } catch (e) {
          warn(e)
        } finally {
          set(false)
        }
      }}
    >
      {icon && <I k={icon} />}
      {children}
    </button>
  )
}
export function Avatar({
  title,
  size = 34,
  src,
  uid,
}: {
  title: string
  size?: number
  src?: string
  uid?: string
}) {
  const i = profiles.findIndex((p) => p.id === uid)
  return (
    <span className={'avatar av' + Math.max(i, 0)} style={{ '--av': size + 'px' } as CSSProperties}>
      {src || uid === 'mia' ? <img src={'/' + (src || 'creator') + '.webp'} alt="" /> : title.slice(0, 1)}
    </span>
  )
}
export function Unit({ children, sub }: { children: Node; sub?: Node }) {
  return (
    <div className="unit">
      <strong>{children}</strong>
      {sub != null && <span className="sub">{sub}</span>}
    </div>
  )
}
export function Card({
  title,
  action,
  children,
  cl = '',
}: {
  title?: Node
  action?: Node
  children: Node
  cl?: string
}) {
  return (
    <section className={'card ' + cl}>
      {title && (
        <div className="row between cardhead">
          <h2>{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  )
}
export function Head({ title, children, note }: { title: string; children?: Node; note?: Node }) {
  return (
    <div className="row between headline wrap">
      <div>
        <h1>{title}</h1>
        {note && <span className="sub">{note}</span>}
      </div>
      <div className="row wrap">{children}</div>
    </div>
  )
}
export function Tabs({
  items,
  value,
  set,
  cl = '',
}: {
  items: string[]
  value: number
  set: (n: number) => void
  cl?: string
}) {
  return (
    <div data-group={items[0]} className={'row tabs ' + cl}>
      {items.map((t, i) => (
        <button
          type="button"
          key={t}
          className={i === value ? 'chosen' : ''}
          onClick={(e) => {
            if (items[0] === 'Светлая' && value !== i) changeTheme(e.currentTarget, () => set(i))
            else set(i)
          }}
        >
          {t}
        </button>
      ))}
    </div>
  )
}
export function Toggle({ title, on, set }: { title: string; on: boolean; set: () => void }) {
  return (
    <div className="row between switchrow">
      <strong>{title}</strong>
      <button
        type="button"
        role="switch"
        aria-label={title}
        aria-checked={on}
        className={'switch ' + (on ? 'on' : '')}
        onClick={set}
      >
        <span className="toggle" />
      </button>
    </div>
  )
}
export function Modal({
  title,
  close,
  children,
  sheet = false,
  foot,
  submit,
  save = 'Сохранить',
  release,
}: {
  title: string
  close: () => void
  children: Node
  sheet?: boolean
  foot?: Node
  submit?: (f: FormData) => Promise<unknown>
  release?: boolean
  save?: string
}) {
  const ref = useRef<HTMLDialogElement>(null),
    dirty = useRef(false),
    [busy, set] = useState(false),
    [error, fail] = useState('')
  useLayoutEffect(() => {
    const e = ref.current!,
      last = document.activeElement as HTMLElement
    e.showModal()
    const leave = overlay(e.querySelector('form')!, e)
    return () => {
      leave()
      e.close()
      last?.focus({ preventScroll: true })
    }
  }, [])
  function cancel() {
    if (!busy && (!dirty.current || confirm('Закрыть без сохранения?'))) close()
  }
  async function send(e: FormEvent<HTMLFormElement>) {
    e.stopPropagation()
    e.preventDefault()
    if (!submit || busy) return
    set(true)
    fail('')
    try {
      await submit(new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter))
      close()
    } catch (e) {
      fail((e as Error).message)
    } finally {
      set(false)
    }
  }
  return createPortal(
    <dialog
      ref={ref}
      aria-label={title}
      className={sheet ? 'drawer' : 'popup'}
      onCancel={(e) => {
        // React bubbles cancel through portals. Escape belongs to the top dialog only.
        e.stopPropagation()
        e.preventDefault()
        cancel()
      }}
      onClick={(e) => {
        if (e.target === ref.current) cancel()
      }}
    >
      <form
        className={sheet ? 'sheet' : 'modal'}
        onSubmit={send}
        onChange={() => {
          dirty.current = !!submit
        }}
      >
        <div className="row between sheettop">
          <h2>{title}</h2>
          <Btn cl="ib" icon="X" title="Закрыть" on={cancel} />
        </div>
        <div className={sheet ? 'sheetbody' : 'modalbody'}>
          {children}
          {error && (
            <p role="alert" className="hint warning">
              {error}
            </p>
          )}
        </div>
        {(submit || foot) && (
          <div className="row sheetfoot">
            {foot}
            {submit && (
              <>
                {release === undefined ? (
                  <Btn on={cancel}>Отмена</Btn>
                ) : (
                  release && (
                    <button className="minor" name="release" value="yes" disabled={busy}>
                      В общую очередь
                    </button>
                  )
                )}
                {save && (
                  <button className="primary" disabled={busy}>
                    {save}
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </form>
    </dialog>,
    document.body,
  )
}
export function Field({
  title,
  k = 'title',
  value = '',
  type = 'text',
  required = true,
  children,
}: {
  title: string
  k?: string
  value?: string | number
  type?: string
  required?: boolean
  children?: Node
}) {
  return (
    <label className="field">
      <span>{title}</span>
      {children ||
        (type === 'area' ? (
          <textarea name={k} defaultValue={value} rows={3} maxLength={4000} required={required} />
        ) : (
          <input
            name={k}
            defaultValue={value}
            type={type}
            required={required}
            maxLength={128}
            step={type === 'number' ? '0.01' : undefined}
          />
        ))}
    </label>
  )
}
export function Search({ set, value }: { value: string; set: (s: string) => void }) {
  return (
    <label className="search">
      <I k="Search" />
      <input type="search" placeholder="Поиск" value={value} onChange={(e) => set(e.target.value)} />
    </label>
  )
}
export function Empty({
  children = 'Здесь пока нет данных',
  action,
  reset,
}: {
  children?: Node
  action?: Node
  reset?: () => void
}) {
  return (
    <div className="empty">
      <I k="Inbox" n={30} />
      <b>{children}</b>
      {action}
      {reset && <Btn on={reset}>Снять фильтр</Btn>}
    </div>
  )
}
export function Table({ cols, rows, reset }: { cols: string[]; rows: Node[][]; reset?: () => void }) {
  const [sort, set] = useState(0),
    [limit, more] = useState(30)
  const i = Math.abs(sort) - 1
  const list = sort
    ? [...rows].sort(
        (a, b) => Math.sign(sort) * String(a[i]).localeCompare(String(b[i]), 'ru', { numeric: true }),
      )
    : rows
  return rows.length ? (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {cols.map((c, j) => (
              <th key={j}>
                {rows.every((r) => ['string', 'number'].includes(typeof r[j])) ? (
                  <button className="sort" onClick={() => set(sort === j + 1 ? -sort : j + 1)}>
                    {c}
                    {i === j ? (sort > 0 ? ' ↑' : ' ↓') : ''}
                  </button>
                ) : (
                  c
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {list.slice(0, limit).map((cells, n) => (
            <tr key={n}>
              {cells.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {limit < rows.length && <Btn on={() => more(limit + 30)}>Загрузить ещё</Btn>}
    </div>
  ) : (
    <Empty reset={reset} />
  )
}
