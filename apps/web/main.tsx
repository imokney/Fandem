import { Entrance, SwitchOrg, channel } from './pilot'
import { tenant } from './ui'
import { useMotion, useMotionSettings, useNavHighlight, overlay } from './motion'
import { clearDrafts } from './drafts'
import { createRoot } from 'react-dom/client'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BrowserRouter, useLocation, useNavigate, Navigate } from 'react-router-dom'
import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { ui } from '../../packages/contracts'
import type * as D from '../../packages/contracts/types'
import {
  api,
  cache,
  identify,
  request,
  useRead,
  warn,
  Context,
  Avatar,
  Btn,
  Card,
  Empty,
  I,
  Modal,
  Unit,
  label,
  stamp,
  type Run,
  ApiError,
} from './ui'
import { Personal, Settings, Notices } from './settings'
import { Pages } from './pages'
import './style.css'
import './screens.css'
import './mobile.css'
import './motion.css'
import './app.css'
export function Logo() {
  return (
    <>
      <svg viewBox="0 0 32 32" width="30" height="30" fill="var(--a)">
        <path d="M4 13Q4.6 5.3 10 4.7L31 1.5Q30 9 23 10L4 13M3.3 16.4L21 13.5Q20 20 9 21.3L8 27.1L1 28.5Z" />
      </svg>
      <b>Fandem</b>
    </>
  )
}
function Profiles({ choose }: { choose: (s: string) => Promise<void> }) {
  const people = useRead<D.DemoIdentity[]>('/demo/profiles')
  return (
    <>
      {people ? (
        [...people]
          .sort(
            (a, b) =>
              ui.profiles.findIndex((p) => p.id === a.id) - ui.profiles.findIndex((p) => p.id === b.id),
          )
          .map((p) => (
            <Btn cl="choice" key={p.id} on={() => choose(p.id)}>
              <Avatar title={p.name} uid={p.id} />
              <Unit sub={label(p.role)}>{p.name}</Unit>
            </Btn>
          ))
      ) : (
        <Empty>Демовход недоступен</Empty>
      )}
    </>
  )
}
function Root() {
  useMotion()
  const nav = useNavigate(),
    [message, show] = useState('')
  useEffect(() => {
    let timer: number
    const warning = (e: Event) => {
      show((e as CustomEvent).detail)
      clearTimeout(timer)
      timer = window.setTimeout(() => show(''), 5500)
    }
    const reset = () => {
      identify('')
      clearDrafts()
      cache.clear()
      location.replace('/')
    }
    window.addEventListener('warning', warning)
    window.addEventListener('session-end', reset)
    return () => {
      window.removeEventListener('warning', warning)
      window.removeEventListener('session-end', reset)
    }
  }, [])
  const env = useQuery({
    queryKey: ['mode'],
    queryFn: async () => (await (await fetch('/api/v1/environment')).json()).data.mode as string,
    staleTime: Infinity,
  })
  const {
    data: me,
    isPending,
    error,
  } = useQuery({
    queryKey: ['session'],
    queryFn: async () => {
      try {
        const current = await request<D.Viewer>('/me')
        if (
          tenant &&
          (current.organization !== tenant || current.id !== cache.getQueryData<D.Viewer>(['session'])?.id)
        ) {
          window.dispatchEvent(new Event('session-end'))
          return null
        }
        return current
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          if (tenant) window.dispatchEvent(new Event('session-end'))
          return null
        }
        throw e
      }
    },
    refetchInterval: () => (location.pathname === '/welcome' ? false : 5000),
  })
  async function choose(profileId: string) {
    await cache.cancelQueries()
    const viewer = profileId
      ? await request<D.Viewer>('/demo/sessions', { profileId })
      : await request('/logout', {}).then(() => null)
    clearDrafts()
    identify(viewer?.id || '')
    sessionStorage.removeItem('account')
    cache.removeQueries({ predicate: (q) => q.queryKey[0] !== 'session' })
    cache.setQueryData(['session'], viewer)
    nav('/')
  }
  if (me) identify(me.id, me.organization, me.directory)
  return (
    <>
      {isPending || env.isPending ? (
        <Empty>Загрузка…</Empty>
      ) : env.error || (error && !me) ? (
        <Empty reset={() => cache.invalidateQueries()}>Сервер недоступен</Empty>
      ) : env.data !== 'local' &&
        (!me ||
          !me.accounts.length ||
          ['/reset', '/invite'].includes(location.pathname) ||
          (location.pathname === '/welcome' && !!history.state?.auth)) ? (
        <Entrance mode={env.data!} me={me} />
      ) : !me || !me.accounts.length ? (
        <div className="signin">
          <Card>
            <div className="brand">
              <Logo />
            </div>
            <div className="padded">
              <h2>{me ? 'Нет доступных аккаунтов' : 'Выберите профиль'}</h2>
              <p className="sub">Демо · локально</p>
              <Profiles choose={choose} />
            </div>
          </Card>
        </div>
      ) : (
        <Workspace key={tenant + me.id} me={me} choose={choose} />
      )}{' '}
      {message && (
        <div role="alert" id="toast" className="visible">
          {message}
        </div>
      )}
    </>
  )
}
function Workspace({ me, choose }: { me: D.Viewer; choose: (s: string) => Promise<void> }) {
  const pref = useRead<D.PersonalView>('/me/preferences'),
    [accountId, change] = useState(sessionStorage.getItem(tenant ? tenant + me.id + '.account' : 'account')),
    account = me.accounts.find((a) => a.id === accountId) || me.accounts[0]
  const [view, update] = useState<D.Config>(),
    [status, say] = useState('изменения сохраняются сразу')
  const queue = useRef<{
    version: number
    current?: D.Config
    latest?: D.Config
    pending?: D.Config
    key?: string
    busy: boolean
  }>({ version: 0, busy: false })
  const v = view || pref?.config,
    nav = useNavigate(),
    loc = useLocation(),
    path = loc.pathname.slice(1)
  const [popup, panel] = useState(''),
    [online, connected] = useState(false),
    [side, menu] = useState(false)
  const a = '/accounts/' + account.id,
    role = me.role,
    lead = ['owner', 'manager'].includes(role),
    allow = (x: string) => me.permissions.includes(x)
  const people = useRead<D.Member[]>(a + '/members', lead) || [],
    shifts = useRead<D.Shift[]>(a + '/shifts', allow('shifts')) || [],
    shift = shifts.find((x) => x.state === 'open' && x.userId === me.id)
  const health = useRead<D.Health>('/ready', popup === 'network')
  const source = useRead<D.SourceStatus>(a + '/source'),
    notices = useRead<D.Notice[]>('/me/notifications') || []
  const cur = ui.navigation.find((x) => x.id === path && allow(path))
  async function invalidate() {
    await cache.invalidateQueries({
      predicate: (x) => x.queryKey[0] === me.id && x.queryKey[1] !== '/me/preferences',
    })
  }
  const run: Run = async (path, b = {}, version, method, key) => {
    try {
      const r = await request(path, b, version, method, key)
      if (!path.endsWith('/draft')) await invalidate()
      return r
    } catch (e) {
      if (e instanceof ApiError && [403, 412, 409].includes(e.status)) await invalidate()
      throw e
    }
  }
  useEffect(() => {
    let stream: EventSource,
      retry = 1000,
      timer: number,
      batch = 0,
      dead = false
    const affected = new Set<string>()
    function connect() {
      if (dead) return
      stream = new EventSource(api + a + '/events')
      const sync = () => {
        connected(true)
        void invalidate()
      }
      stream.onopen = () => {
        retry = 1000
        sync()
      }
      stream.onerror = () => {
        connected(false)
        stream.close()
        timer = window.setTimeout(connect, retry)
        retry = Math.min(15000, retry * 2)
      }
      stream.addEventListener('changed', (event) => {
        const { reason } = JSON.parse(event.data)
        const paths: Record<string, string[]> = {
          'queue.changed': ['chats', 'members', 'shifts', 'overview', 'tasks'],
          createTask: ['tasks', 'members', 'notifications', 'overview'],
          editTask: ['tasks', 'members', 'notifications', 'overview'],
          readChat: ['chats', 'overview'],
          send: ['chats', 'source'],
          confirmed: ['chats', 'source', 'overview', 'shifts'],
          editAlbum: ['albums', 'posts', 'notifications', 'overview'],
          readNotification: ['notifications'],
          favorite: ['albums'],
        }
        for (const resource of paths[reason] ?? ['*']) affected.add(resource)
        if (!batch)
          batch = window.setTimeout(() => {
            batch = 0
            const resources = new Set(affected)
            affected.clear()
            void cache.invalidateQueries(
              {
                predicate: (x) => {
                  const path = String(x.queryKey[1])
                  if (x.queryKey[0] !== me.id || path === '/me/preferences') return false
                  return (
                    resources.has('*') ||
                    resources.has(path.split('?')[0].split('/')[path.startsWith('/me/') ? 2 : 3])
                  )
                },
              },
              { cancelRefetch: true },
            )
          }, 45)
      })
      stream.addEventListener('reset', sync)
      stream.addEventListener('access.revoked', () => {
        stream.close()
        clearDrafts()
        cache.clear()
        location.replace('/')
      })
    }
    connect()
    return () => {
      clearTimeout(batch)
      dead = true
      clearTimeout(timer)
      stream?.close()
    }
  }, [a])
  useMotionSettings(v?.motion ?? 0)
  useLayoutEffect(() => {
    const el = document.querySelector<HTMLElement>('.workspace~.pop')
    if (!el) return
    const last = document.activeElement as HTMLElement
    const closeMotion = overlay(el)
    el.querySelector('button')?.focus({ preventScroll: true })
    return () => {
      closeMotion()
      last?.focus({ preventScroll: true })
    }
  }, [popup])
  useLayoutEffect(() => {
    if (!v) return
    const html = document.documentElement
    html.dataset.theme = v.theme
    html.style.setProperty('--a', v.accent)
    document.body.className = [
      v.compact ? 'compact' : '',
      v.fold ? 'fold' : '',
      side ? 'menu-open' : '',
    ].join(' ')
  }, [v, side])
  useNavHighlight(v && cur ? path : '', a, side)
  useEffect(() => {
    document.title = (cur?.label || 'Демо') + ' · Fandem'
    const page = document.querySelector('main')
    if (!page) return
    const key = 'scroll.' + tenant + me.id + '.' + account.id + '.' + loc.key
    const pos = Number(sessionStorage.getItem(key))
    const restore = () => page.scrollTo(0, pos)
    const timer = window.setTimeout(restore, 130)
    return () => {
      clearTimeout(timer)
      sessionStorage.setItem(key, String(page.scrollTop))
    }
  }, [path, loc.key, account.id, me.id])
  async function flush() {
    const x = queue.current
    if (x.busy) return
    x.busy = true
    say('сохранение…')
    try {
      while (x.latest || x.pending) {
        if (!x.pending) {
          x.pending = x.latest
          x.latest = undefined
          x.key = crypto.randomUUID()
        }
        const stored = await request<D.PersonalView>('/me/preferences', x.pending, x.version, 'PUT', x.key)
        x.version = stored.version
        x.pending = undefined
        cache.setQueryData([me.id, '/me/preferences', tenant], stored)
      }
      say('сохранено')
    } catch (e) {
      if (e instanceof ApiError && e.currentVersion) {
        x.version = e.currentVersion
        x.pending = x.latest || x.pending
        x.latest = undefined
        x.key = crypto.randomUUID()
      }
      say('Ошибка · ' + (e as Error).message)
      warn(e)
    } finally {
      x.busy = false
    }
  }
  function set(change: Partial<D.Config>, exact = false) {
    const x = queue.current
    if (!x.version) x.version = pref!.version
    // A view-transition callback may run after a later edit has already
    // left the save queue. Always merge against the last local selection.
    const next = {
      ...(x.current || v!),
      ...change,
      ...(exact ||
      (tenant &&
        Object.keys(change).every((k) => ['theme', 'accent', 'motion', 'alerts', 'compact'].includes(k)))
        ? {}
        : { mode: 3 }),
    }
    x.current = next
    update(next)
    x.latest = next
    void flush()
  }
  function go(s: string) {
    panel('')
    menu(false)
    const period = ['home', 'stats', 'money', 'traffic'].includes(s)
      ? sessionStorage.getItem('period.' + tenant + me.id + './' + s)
      : null
    nav('/' + s + (period ? '?' + period : ''))
  }
  function switchAccount(id: string, path = 'home') {
    void cache.cancelQueries()
    sessionStorage.setItem(tenant ? tenant + me.id + '.account' : 'account', id)
    change(id)
    go(path)
  }
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        menu(false)
        if (!document.querySelector('dialog')) panel('')
      }
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])
  if (!v) return <Empty reset={() => cache.invalidateQueries()}>Загрузка настроек…</Empty>
  if (!cur) return <Navigate replace to={'/' + (!path && allow(v.start) ? v.start : 'home')} />
  const navItem = (n: (typeof ui.navigation)[number]) => (
    <Btn
      key={n.id}
      icon={n.icon}
      title={n.label}
      cl={'navitem ' + (n.id === path ? 'active' : '')}
      on={() => go(n.id)}
    >
      <span>{n.label}</span>
      {n.id === 'inbox' && !!source?.unknownCount && <em>{source.unknownCount}</em>}
      {n.id === 'tasks' && notices.some((t) => t.kind === 'task' && !t.read) && (
        <em>{notices.filter((t) => t.kind === 'task' && !t.read).length}</em>
      )}
    </Btn>
  )
  const creator = (
    <>
      <Avatar title={account.name} src={tenant ? undefined : account.id === 'studio-a' ? 'creator' : 'a5'} />
      <Unit sub={tenant ? channel(account.channel) : 'OnlyFans · демо'}>{account.name}</Unit>
      <I k="ChevronDown" n={16} />
    </>
  )
  const off = !online || source?.state !== 'online'
  return (
    <Context.Provider
      value={{
        a,
        account,
        me,
        lead,
        cfg: v,
        set,
        go,
        panel,
        switchAccount,
        source,
        run,
        people,
        shifts,
        shift,
        status,
        retry: flush,
      }}
    >
      <aside className="nav">
        <div className="logo">
          <Btn cl="brand" on={() => go('home')}>
            <Logo />
          </Btn>
          <Btn
            cl="ib foldbtn"
            title="Свернуть или развернуть меню"
            icon={v.fold ? 'PanelLeftOpen' : 'PanelLeftClose'}
            on={() => set({ fold: !v.fold })}
          />
          <Btn cl="ib mobile" icon="X" title="Закрыть" on={() => menu(false)} />
        </div>
        <div className="accountwrap">
          <Btn cl="account" title="Выбрать аккаунт" on={() => panel('creator')}>
            {creator}
          </Btn>
        </div>
        <div className="navlist">
          {['Работа', 'Контент', 'Показатели', 'Управление'].map((g) => {
            const links = ui.navigation.filter(
              (n) => n.group === g && allow(n.id) && !v.hidden.includes(n.id),
            )
            return links.length ? (
              <div className="navgroup" key={g}>
                <p>{g}</p>
                {links.map(navItem)}
              </div>
            ) : null
          })}
          {v.hidden.length > 0 && (
            <Btn cl="navitem" icon="Ellipsis" title="Ещё разделы" on={() => panel('more')}>
              <span>Ещё разделы</span>
            </Btn>
          )}
        </div>
        <div className="navend">
          {navItem(ui.navigation.at(-1)!)}
          <Btn
            cl="network"
            title={tenant ? 'Состояние источника' : 'Состояние демо'}
            on={() => panel('network')}
          >
            <i className={'dot ' + (off ? 'offline' : '')} />
            <span>{tenant ? me.agency : off ? 'Нет связи' : 'Демо · локально'}</span>
          </Btn>
        </div>
      </aside>
      <div className="workspace">
        <header>
          <Btn cl="ib mobile" icon="Menu" title="Открыть меню" on={() => menu(true)} />
          <Btn cl="mobile modeltop" on={() => panel('creator')}>
            <b>{account.name}</b>
          </Btn>
          <div className="crumb">
            {cur.group}
            <I k="ChevronRight" n={15} />
            <b>{cur.label}</b>
          </div>
          <span className="grow" />
          {tenant && allow('shifts') && (
            <Btn
              title={shift ? 'На смене' : 'Вне смены'}
              cl={'pill fd-current ' + (shift ? 'green' : '')}
              icon="Clock3"
              on={() => go('shifts')}
            >
              <span>{shift ? 'На смене' : 'Вне смены'}</span>
            </Btn>
          )}
          <Btn cl="tune" title="Настроить интерфейс" icon="SlidersHorizontal" on={() => panel('custom')}>
            <span>Настроить</span>
          </Btn>
          <Btn
            cl="ib themebtn"
            icon={v.theme === 'dark' ? 'Sun' : 'Moon'}
            title="Сменить тему"
            on={() => set({ theme: document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark' })}
          />
          <Btn cl="ib bell" icon="Bell" title="Уведомления" on={() => panel('notice')}>
            {v.alerts && notices.some((n) => !n.read) && <i className="new" />}
          </Btn>
          <span className="divider" />
          <Btn
            cl="personbtn"
            title={tenant ? 'Агентство и профиль' : 'Сменить роль'}
            on={() => panel('profiles')}
          >
            <Avatar title={me.name} uid={me.id} />
            <Unit sub={tenant ? me.agency + ' · ' + label(role) : label(role)}>{me.name}</Unit>
            <I k="ChevronDown" n={16} />
          </Btn>
        </header>
        {off && (
          <button className="hint warning" onClick={() => panel('network')}>
            {!online
              ? 'Обновления приостановлены'
              : tenant
                ? channel(account.channel)
                : 'Демоисточник отключён'}{' '}
            · {stamp(source?.lastSyncAt)}
          </button>
        )}
        {status.startsWith('Ошибка') && <Btn on={flush}>{status} · Повторить</Btn>}
        <main
          data-view={path}
          data-user={me.id + a}
          key={a + path}
          className={'content ' + (path === 'inbox' ? 'chatbox' : '')}
        >
          <div className={path === 'inbox' ? 'chatroot' : 'page'}>
            {path === 'settings' ? <Settings /> : <Pages path={path} />}
          </div>
        </main>
      </div>
      {side && <div className="shade menu-shade" onClick={() => menu(false)} />}
      {['custom', 'widgets'].includes(popup) && <Personal first={popup === 'widgets' ? 1 : 0} />}
      {popup === 'notice' && <Notices items={notices} />}
      {popup === 'access' && (
        <Modal sheet title="Роли и права" close={() => panel('')}>
          {ui.roles.map((r) => (
            <Card key={r.id} title={r.label}>
              <div className="padded">
                {ui.navigation
                  .filter((n) => r.sections.includes(n.id))
                  .map((n) => n.label)
                  .join(' · ')}
              </div>
            </Card>
          ))}
        </Modal>
      )}
      {popup === 'more' && (
        <Modal sheet title="Ещё разделы" close={() => panel('')}>
          {ui.navigation.filter((n) => allow(n.id) && v.hidden.includes(n.id)).map(navItem)}
          <Btn on={() => panel('custom')}>Настроить меню</Btn>
        </Modal>
      )}
      {['profiles', 'creator', 'network'].includes(popup) && (
        <>
          <div className="shade free" onClick={() => panel('')} />
          <section role="dialog" className={'pop ' + popup}>
            {popup === 'profiles' && tenant ? (
              <SwitchOrg />
            ) : popup === 'profiles' ? (
              <>
                <h2 className="poptitle">Сменить роль</h2>
                <Profiles choose={choose} />
                <Btn icon="LogOut" on={() => choose('')}>
                  Выйти
                </Btn>
              </>
            ) : popup === 'creator' ? (
              <>
                {me.accounts.map((x) => (
                  <Btn key={x.id} cl="choice" on={() => switchAccount(x.id)}>
                    {x.name}
                  </Btn>
                ))}
                {lead && <Btn on={() => go('accounts')}>Управление аккаунтами</Btn>}
              </>
            ) : (
              <>
                <h2>{tenant ? channel(account.channel) : 'Демоисточник'}</h2>
                {account.name} · API {online ? 'онлайн' : 'нет связи'}
                <p>
                  Канал · {source?.state} · {stamp(source?.lastSyncAt)} UTC
                </p>
                <p>
                  База данных · {online && health?.database === 'ok' ? 'доступна' : 'нет подтверждения'} · на
                  сверке {source?.unknownCount ?? '—'}
                </p>
                {lead && (
                  <p>
                    Ближайшее задание · {source?.oldestJobAt ? stamp(source.oldestJobAt) + ' UTC' : 'нет'}
                  </p>
                )}
                {source?.state === 'error' && (
                  <p role="alert">
                    Ошибочные данные источника. Проверьте снимок перед восстановлением связи.
                  </p>
                )}
                {lead && <Btn on={() => go('accounts')}>Управление каналом</Btn>}
                <Btn on={invalidate}>Обновить</Btn>
              </>
            )}
          </section>
        </>
      )}
    </Context.Provider>
  )
}
createRoot(document.getElementById('app')!).render(
  <BrowserRouter>
    <QueryClientProvider client={cache}>
      <Root />
    </QueryClientProvider>
  </BrowserRouter>,
)
