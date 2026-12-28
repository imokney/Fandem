import { money, useRead } from './ui'
import type { LedgerRow, SourceStatus, Member } from '../../packages/contracts/types'
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Account, Viewer, Rate } from '../../packages/contracts/types'
import { ui } from '../../packages/contracts'
import { Logo } from './main'
import { clearDrafts } from './drafts'
import {
  cache,
  tenant,
  actor,
  useApp,
  Btn,
  Card,
  Head,
  Table,
  Modal,
  Field,
  Unit,
  Avatar,
  label,
  stamp,
  dt,
  dateField,
  field,
  warn,
  name,
} from './ui'
import './pilot.css'

export function channel(value?: string) {
  return (
    (
      {
        training: 'Учебный канал',
        csv: 'Импорт CSV',
        none: 'Без подключения',
        disconnected: 'Канал отключён',
      } as Record<string, string>
    )[value || ''] || 'Нет подключения'
  )
}
type Organization = { id: string; name: string; role: string; timezone: string }
type Profile = {
  name: string
  email: string
  founder: boolean
  mfa: boolean
  recent: boolean
  organizations: Organization[]
  devices: { id: string; current: boolean; created_at: string; touched_at: string }[]
}
type Reply = { setup?: string; challenge?: string; codes?: string[]; signedIn?: boolean; delivery?: string }
async function call<T = Reply>(op: string, b: object = {}): Promise<T> {
  const r = await fetch('/api/v1/pilot/' + op, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ org: tenant || null, ...b }),
  })
  const v = await r.json()
  if (!r.ok) {
    if (r.status === 401 && actor && !['login', 'redeem', 'factor', 'reset'].includes(op))
      window.dispatchEvent(new Event('session-end'))
    throw Error(v.message || 'Нет связи с сервером')
  }
  return v.data
}
function usePilot<T>(action: string, enabled = true) {
  return useQuery({
    queryKey: [actor, 'pilot/' + action, tenant],
    enabled,
    queryFn: () => call<T>(action),
    staleTime: 0,
  })
}
function leave() {
  clearDrafts()
  void cache.cancelQueries()
  cache.clear()
  location.replace('/')
}
async function logout() {
  await call('logout')
  leave()
}
function OrgFields() {
  return (
    <>
      <Field title="Название агентства" k="name" />
      <Field title="Часовой пояс">
        <select name="timezone" defaultValue="UTC">
          {['UTC', ...Intl.supportedValuesOf('timeZone')].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </Field>
    </>
  )
}
function ModelFields({ mode }: { mode: string }) {
  return (
    <>
      <Field title="Имя модели" k="name" />
      <Field title="Источник">
        <select name="channel">
          {(mode === 'staging' ? ['training', 'none', 'csv'] : ['none', 'csv']).map((c) => (
            <option value={c} key={c}>
              {channel(c)}
            </option>
          ))}
        </select>
      </Field>
      <small>
        Без подключения доступны внутренние задачи, медиатека и согласование. CSV добавляет импорт операций.
      </small>
    </>
  )
}
function CodeFields({ setup }: { setup?: string }) {
  return (
    <>
      {setup && (
        <>
          <p>Добавьте ключ в приложение для одноразовых кодов. Выберите TOTP, 6 цифр, 30 секунд.</p>
          <code data-setup>{setup}</code>
        </>
      )}
      <Field title={setup ? 'Код из приложения' : 'Код из приложения или резервный код'}>
        <input autoComplete="one-time-code" name="code" required />
      </Field>
    </>
  )
}
function Codes({ codes }: { codes: string[] }) {
  return (
    <>
      <p>
        Сохраните коды в защищённом месте. Каждый действует один раз. После закрытия окна они больше не
        появятся.
      </p>
      <div className="fd-codes">
        {codes.map((c) => (
          <code key={c}>{c}</code>
        ))}
      </div>
      <Btn cl="primary" on={leave}>
        Коды сохранены
      </Btn>
    </>
  )
}
function Password({ next = false, fresh = false }: { next?: boolean; fresh?: boolean }) {
  return (
    <Field title={next ? 'Новый пароль' : 'Пароль'}>
      <input
        name={next ? 'next' : 'password'}
        type="password"
        autoComplete={next || fresh ? 'new-password' : 'current-password'}
        placeholder={next || fresh ? 'От 12 символов' : ''}
        minLength={12}
        maxLength={256}
        required
      />
    </Field>
  )
}
export function Entrance({ mode, me }: { mode: string; me?: Viewer | null }) {
  const [step, go] = useState(
      location.pathname === '/invite' ? 'redeem' : location.pathname === '/reset' ? 'reset' : 'login',
    ),
    [feedback, show] = useState(''),
    [busy, set] = useState(false),
    [response, update] = useState<Reply>({}),
    [notice, note] = useState(''),
    p = usePilot<Profile>('profile', !!me).data
  if (me?.accounts.length && step === 'login' && !response.codes && !response.challenge)
    return (
      <div className="fd-entry">
        <Btn cl="primary" on={leave}>
          Перейти в агентство
        </Btn>
      </div>
    )
  const op = response.codes
    ? 'codes'
    : response.challenge
      ? 'factor'
      : me && step === 'login'
        ? me.organization && me.role === 'owner'
          ? 'createAccount'
          : !me.organization && p?.founder
            ? 'createOrg'
            : 'empty'
        : step
  const [title, action] = (
    {
      login: ['Вход в Fandem', 'Войти'],
      redeem: ['Подтверждение адреса', 'Принять приглашение'],
      reset: ['Новый пароль', 'Сохранить пароль'],
      forgot: ['Восстановление доступа', 'Получить ссылку'],
      factor: [response.setup ? 'Настройте второй фактор' : 'Подтвердите вход', 'Подтвердить'],
      codes: ['Резервные коды', ''],
      createOrg: ['Создайте агентство', 'Создать агентство'],
      createAccount: ['Добавьте первую модель', 'Создать аккаунт'],
      empty: ['Нет доступных аккаунтов', ''],
    } as Record<string, string[]>
  )[op]
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(e.currentTarget))
    if (busy) return
    set(true)
    show('')
    note('')
    try {
      const r = await call(op, {
        ...data,
        ...(['reset', 'redeem'].includes(op) ? { token: location.hash.slice(1) } : {}),
        challenge: response.challenge,
      })
      if (r.codes || r.challenge) {
        history.replaceState({ auth: true }, '', '/welcome')
        update(r)
      } else if (op === 'forgot' || op === 'reset') {
        history.replaceState(null, '', '/')
        go('login')
        note(
          op === 'reset'
            ? 'Пароль обновлён. Войдите снова.'
            : 'Если адрес зарегистрирован, мы отправим письмо со ссылкой.',
        )
      } else leave()
    } catch (err) {
      show((err as Error).message)
    } finally {
      set(false)
    }
  }
  return (
    <div className="fd-entry">
      <Card>
        <div className="row brand">
          <Logo />
        </div>
        <form key={op} onSubmit={submit} className="vert">
          <div>
            <small>{mode === 'staging' ? 'Закрытый стенд' : me?.agency || 'Рабочее пространство'}</small>
            <h1>{title}</h1>
          </div>
          {op === 'codes' ? (
            <Codes codes={response.codes!} />
          ) : op === 'factor' ? (
            <CodeFields setup={response.setup} />
          ) : op === 'createOrg' ? (
            <OrgFields />
          ) : op === 'createAccount' ? (
            <ModelFields mode={mode} />
          ) : op === 'empty' ? (
            <>
              <p>Свяжитесь с владельцем агентства или выберите другое агентство.</p>
              <SwitchOrg />
            </>
          ) : (
            <>
              {op === 'redeem' && (
                <>
                  <p>Если у вас уже есть профиль, укажите действующий пароль.</p>
                  <Field title="Ваше имя" k="name" />
                </>
              )}
              <Field title="Электронная почта" type="email" k="email" />
              {op !== 'forgot' && <Password fresh={op !== 'login'} />}
            </>
          )}
          {feedback && (
            <p role="alert" className="red">
              {feedback}
            </p>
          )}
          {notice && <p role="status">{notice}</p>}
          {action && (
            <button className="primary" disabled={busy}>
              {action}
            </button>
          )}
          {op === 'login' && (
            <Btn
              cl="link"
              on={() => {
                show('')
                go('forgot')
              }}
            >
              Забыли пароль?
            </Btn>
          )}
          {['forgot', 'factor', 'reset', 'redeem'].includes(op) && (
            <Btn cl="link" on={leave}>
              Вернуться ко входу
            </Btn>
          )}
          {['createOrg', 'createAccount'].includes(op) && (
            <Btn cl="link" on={logout}>
              Выйти
            </Btn>
          )}
        </form>
      </Card>
    </div>
  )
}
function Checkpoint({ response, close }: { response: Reply; close: () => void }) {
  const [res, set] = useState(response)
  if (res.codes)
    return (
      <Modal title="Резервные коды" close={leave}>
        <Codes codes={res.codes} />
      </Modal>
    )
  return (
    <Modal
      title="Подтвердите вход"
      close={close}
      foot={
        <Btn
          cl="primary"
          on={async () => {
            const code = document.querySelector<HTMLInputElement>('dialog [name=code]')!.value
            const r = await call('factor', { code, challenge: res.challenge })
            if (r.codes) set(r)
            else leave()
          }}
        >
          Подтвердить
        </Btn>
      }
    >
      <CodeFields setup={res.setup} />
    </Modal>
  )
}
export function SwitchOrg() {
  const p = usePilot<Profile>('profile').data,
    [step, next] = useState<Reply>()
  return (
    <>
      <h2 className="poptitle">Агентства</h2>
      {p?.organizations.map((o) => (
        <Btn
          key={o.id}
          cl={'choice ' + (tenant === o.id ? 'selected' : '')}
          on={async () => {
            if (tenant !== o.id) {
              const r = await call('switch', { id: o.id })
              if (r.challenge) next(r)
              else leave()
            }
          }}
        >
          <Unit sub={label(o.role)}>{o.name}</Unit>
        </Btn>
      ))}
      <Btn icon="LogOut" on={logout}>
        Выйти
      </Btn>
      {step && <Checkpoint response={step} close={() => next(undefined)} />}
    </>
  )
}
export function Security() {
  const { me } = useApp(),
    [action, edit] = useState(''),
    [check, set] = useState<Reply>(),
    { data: p, refetch } = usePilot<Profile>('profile')
  if (!p)
    return (
      <Card title="Защита профиля">
        <Btn on={() => refetch()}>Обновить</Btn>
      </Card>
    )
  const names: Record<string, string> = {
    profileName: 'Изменить имя',
    confirm: 'Подтвердить личность',
    password: 'Сменить пароль',
    recovery: 'Заменить резервные коды',
    enroll: 'Подключить второй фактор',
    createOrg: 'Создать агентство',
  }
  async function disconnect(id: string) {
    await call('disconnect', { id })
    if (id === 'all') leave()
    else await refetch()
  }
  return (
    <Card title="Защита профиля">
      <div className="padded vert">
        <Unit sub={p.mfa ? 'Вход с двумя факторами' : 'Вход по паролю'}>{p.email}</Unit>
        <div className="row wrap">
          {[
            'profileName',
            'confirm',
            'password',
            p.mfa ? 'recovery' : 'enroll',
            ...(me.role === 'owner' ? ['createOrg'] : []),
          ].map((k) => (
            <Btn key={k} on={() => edit(k)}>
              {names[k]}
            </Btn>
          ))}
        </div>
        <h3>Сеансы</h3>
        {p.devices.map((d) => (
          <div key={d.id} className="row between wrap">
            <Unit sub={'Последняя активность · ' + stamp(d.touched_at) + ' UTC'}>
              {d.current ? 'Этот сеанс' : 'Вход · ' + stamp(d.created_at) + ' UTC'}
            </Unit>
            {!d.current && <Btn on={() => disconnect(d.id)}>Завершить</Btn>}
          </div>
        ))}
        <div className="row wrap">
          <Btn on={() => disconnect('others')}>Завершить остальные</Btn>
          <Btn on={() => disconnect('all')}>Выйти везде</Btn>
        </div>
      </div>
      {action && (
        <Modal
          title={names[action]}
          close={() => edit('')}
          submit={async (f) => {
            const r = await call(action, Object.fromEntries(f))
            if (r.codes || r.challenge) set(r)
            else if (action === 'createOrg') leave()
            else {
              await refetch()
              warn('Изменения сохранены')
            }
          }}
        >
          {action === 'createOrg' ? (
            <OrgFields />
          ) : action === 'profileName' ? (
            <Field title="Ваше имя" k="name" value={p.name} />
          ) : (
            <>
              <Password />
              {p.mfa && <CodeFields />}
              {action === 'password' && <Password next />}
            </>
          )}
        </Modal>
      )}
      {check && <Checkpoint response={check} close={() => set(undefined)} />}
    </Card>
  )
}
type Person = {
  id: string
  email: string
  name: string
  role: string
  denied: string[]
  active: boolean
  accounts: string[]
  chats: number
}
type Invite = Person & { state: string; delivery: string; expires: string }
type Team = {
  people: Person[]
  invites: Invite[]
  mfa: boolean
  rates: { account: string; payload: Rate }[]
  restrictions: string[]
  roleActions: Record<string, string[]>
}
const actions: Record<string, string> = {
  send: 'Отправка сообщений',
  transfer: 'Передача чата',
  upload: 'Загрузка файлов',
  createAlbum: 'Создание альбомов',
  editAlbum: 'Изменение альбомов',
  submitPost: 'На согласование',
  reviewPost: 'Решение по публикации',
  scheduleCampaign: 'Запуск рассылки',
  fansCsv: 'Экспорт подписчиков',
  createTask: 'Создание задач',
  editFan: 'Изменение карточки',
  confirmOffer: 'Платное сообщение',
  previewCsv: 'Проверка CSV',
  commitCsv: 'Загрузка CSV',
  ledgerCsv: 'Экспорт операций',
  allocate: 'Распределение сумм',
  setRate: 'Изменение ставок',
  saveDraft: 'Сохранение черновика',
  createRule: 'Создание правил',
  editRule: 'Изменение правил',
  editPost: 'Изменение публикаций',
  createPost: 'Создание публикаций',
  createCampaign: 'Создание рассылок',
  editCampaign: 'Изменение рассылок',
  release: 'Возврат чата в очередь',
  claim: 'Взятие чата',
  editTask: 'Изменение задач',
  saveNote: 'Заметки подписчика',
  scheduleShift: 'Планирование смен',
  startShift: 'Открытие смены',
  auditCsv: 'Выгрузка журнала',
}
export function PilotTeam() {
  const { me, account, a, run } = useApp(),
    { data: t, refetch } = usePilot<Team>('team'),
    [edit, changePerson] = useState<Person | 'invite'>(),
    [selectedRole, selectRole] = useState('operator'),
    [rate, set] = useState<Person>()
  function pick(person?: Person | 'invite') {
    selectRole(person && person !== 'invite' ? person.role : 'operator')
    changePerson(person)
  }
  const current = edit === 'invite' ? undefined : edit,
    models = (ids: string[]) =>
      me.accounts
        .filter((x) => ids.includes(x.id))
        .map((x) => x.name)
        .join(', ') || 'Нет доступа'
  async function save(op: string, data: object) {
    const r = await call(op, data)
    if (r.delivery === 'failed') warn('Письмо не доставлено. Повторите отправку в приглашениях.')
    await refetch()
  }
  if (!t) return <Btn on={() => refetch()}>Обновить команду</Btn>
  const rates = t.rates.filter((r) => r.account === account.id).map((r) => r.payload)
  return (
    <>
      <Head title="Команда" note={me.agency}>
        <Btn cl="primary" icon="Plus" on={() => pick('invite')}>
          Пригласить
        </Btn>
      </Head>
      <Card
        title="Сотрудники"
        action={
          <Btn on={() => save('mfaPolicy', { required: !t.mfa })}>
            {t.mfa ? 'Отключить обязательный MFA для команды' : 'Обязать всех использовать MFA'}
          </Btn>
        }
      >
        {t.people.map((x) => (
          <div className="fd-person" key={x.id}>
            <Avatar title={x.name} />
            <div className="grow">
              <Unit sub={x.email}>
                {x.name} · {label(x.role)}
              </Unit>
              <small>
                {x.active ? models(x.accounts) : 'Отключён'} · Чатов {x.chats}
              </small>
            </div>
            {x.accounts.includes(account.id) && x.role === 'operator' && (
              <Btn on={() => set(x)}>Ставка · {account.name}</Btn>
            )}
            {x.id !== me.id && <Btn on={() => pick(x)}>Изменить доступ</Btn>}
          </div>
        ))}
      </Card>
      <Card title="Приглашения" action={<Btn on={() => refetch()}>Обновить</Btn>}>
        {!t.invites.length && <p className="padded sub">Приглашений пока нет</p>}
        {t.invites.map((i) => (
          <div className="fd-person" key={i.id}>
            <div className="grow">
              <Unit sub={label(i.role) + ' · ' + models(i.accounts)}>{i.email}</Unit>
              <small>
                {i.state} ·{' '}
                {i.delivery === 'captured'
                  ? 'Почта стенда'
                  : i.delivery === 'sent'
                    ? 'Отправлено'
                    : i.delivery === 'failed'
                      ? 'Ошибка доставки'
                      : 'Отправка'}{' '}
                · до {stamp(i.expires)} UTC
              </small>
            </div>
            {['Истекло', 'Ожидает'].includes(i.state) && (
              <Btn on={() => save('resend', { id: i.id })}>Выдать заново</Btn>
            )}
            {i.state === 'Ожидает' && <Btn on={() => save('cancelInvite', { id: i.id })}>Отозвать</Btn>}
          </div>
        ))}
      </Card>
      {edit && (
        <Modal
          title={current?.name || 'Пригласить сотрудника'}
          close={() => pick(undefined)}
          save={current ? 'Сохранить' : 'Отправить приглашение'}
          submit={(f) =>
            save(current ? 'member' : 'invite', {
              ...Object.fromEntries(f),
              id: current?.id,
              accounts: f.getAll('accounts'),
              denied: f.getAll('denied'),
              active: f.has('active'),
              bps: Math.round(Number(f.get('rate')) * 100),
            })
          }
        >
          {!current && <Field title="Электронная почта" k="email" type="email" />}
          <Field title="Роль">
            <select name="role" value={selectedRole} onChange={(e) => selectRole(e.currentTarget.value)}>
              {ui.roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </Field>
          <h3>Доступные аккаунты</h3>
          {current && (
            <Unit
              sub={
                current.denied.length
                  ? 'Ограничения · ' + current.denied.map((k) => actions[k]).join(', ')
                  : 'Разрешены все действия роли'
              }
            >
              {label(current.role)} · {current.chats} активных чатов
            </Unit>
          )}
          <small>
            {ui.navigation
              .filter((n) => ui.roles.find((r) => r.id === selectedRole)?.sections.includes(n.id))
              .map((n) => n.label)
              .join(' · ')}
          </small>
          {selectedRole === 'owner' ? (
            <p>Владельцу доступны все аккаунты.</p>
          ) : (
            me.accounts.map((x) => (
              <label key={x.id} className="row">
                <input
                  type="checkbox"
                  name="accounts"
                  value={x.id}
                  defaultChecked={current ? current.accounts.includes(x.id) : x.id === account.id}
                />
                {x.name} · {channel(x.channel)}
              </label>
            ))
          )}
          {selectedRole !== 'owner' && (
            <details>
              <summary>Ограничить действия роли</summary>
              {(t.roleActions?.[selectedRole] ?? t.restrictions).map((r) => (
                <label className="row" key={r}>
                  <input
                    type="checkbox"
                    name="denied"
                    value={r}
                    defaultChecked={current?.denied.includes(r)}
                  />
                  {actions[r]}
                </label>
              ))}
            </details>
          )}
          {current ? (
            <>
              <label className="row">
                <input type="checkbox" name="active" defaultChecked={current.active} />
                Членство активно
              </label>
              <p>
                При отзыве доступа чаты вернутся в очередь, смена закроется. Изменение роли завершит сеансы в
                агентстве.
              </p>
              <Field title="Причина изменения" k="reason" />
            </>
          ) : (
            <Field title="Ставка, %">
              <input name="rate" type="number" step="0.01" min="0" max="100" defaultValue={0} required />
            </Field>
          )}
        </Modal>
      )}
      {rate && (
        <Modal
          title={'Ставка · ' + rate.name}
          close={() => set(undefined)}
          submit={async (f) => {
            await run(a + '/members/' + rate.id + '/rates', {
              startsAt: dateField(f),
              bps: Math.round(Number(field(f, 'title')) * 100),
            })
            await refetch()
          }}
        >
          {rates
            .filter((x) => x.userId === rate.id)
            .map((x) => (
              <small key={x.startsAt}>
                {stamp(x.startsAt)} UTC · {x.bps / 100}%
              </small>
            ))}
          <Field title="Ставка, %" type="number" />
          <Field title="Начиная с · UTC" type="datetime-local" k="at" value={dt()} />
        </Modal>
      )}
    </>
  )
}
function ModelDetails({ model: m }: { model: Account }) {
  const path = '/accounts/' + m.id
  const data = useRead<SourceStatus>(path + '/source')
  const users = useRead<Member[]>(path + '/members')
  const titles: Record<string, string> = {
    chats: 'Чаты',
    history: 'История',
    changes: 'События',
    send: 'Отправка',
    receipt: 'Сверка',
    media: 'Медиа',
    posts: 'Публикации',
    campaigns: 'Рассылки',
    sales: 'Продажи',
    refunds: 'Возвраты',
    csv: 'CSV',
  }
  return (
    <>
      <Unit sub={m.timezone + ' · ' + m.id}>{channel(m.channel)}</Unit>
      <Unit
        sub={
          data?.lastSyncAt
            ? stamp(data.lastSyncAt) + ' UTC · на сверке ' + data.unknownCount
            : 'Сверок пока нет'
        }
      >
        {data?.capabilities.map((c) => titles[c] || c).join(' · ') || 'Только внутренние операции'}
      </Unit>
      <small>
        {users
          ?.filter((u) => u.granted)
          .map((u) => u.name)
          .join(' · ')}
      </small>
    </>
  )
}
export function PilotAccounts() {
  const { me, switchAccount, account, go } = useApp(),
    [edit, set] = useState<Account | 'new'>()
  const owner = me.role === 'owner'
  return (
    <>
      <Head title="Аккаунты" note={me.agency}>
        {owner && (
          <Btn cl="primary" icon="Plus" on={() => set('new')}>
            Добавить модель
          </Btn>
        )}
      </Head>
      <div className="twogrid">
        {me.accounts.map((m) => (
          <Card
            title={m.name}
            key={m.id}
            action={
              m.id === account.id ? <em>Активный</em> : <Btn on={() => switchAccount(m.id)}>Перейти</Btn>
            }
          >
            <div className="padded vert">
              <ModelDetails model={m} />
              <div className="row wrap">
                {owner && <Btn on={() => set(m)}>Изменить</Btn>}
                <Btn on={() => go('team')}>Команда</Btn>
                {owner && account.id === m.id && <Btn on={() => go('money')}>Финансы</Btn>}
              </div>
            </div>
          </Card>
        ))}
      </div>
      {edit && (
        <Modal
          title={edit === 'new' ? 'Новая модель' : edit.name}
          close={() => set(undefined)}
          submit={async (f) => {
            if (edit === 'new') await call('createAccount', Object.fromEntries(f))
            else
              await call('account', {
                id: edit.id,
                name: field(f, 'name'),
                archive: f.has('archive'),
                disconnect: f.has('disconnect'),
              })
            await cache.invalidateQueries({ queryKey: ['session'] })
          }}
        >
          {edit === 'new' ? (
            <ModelFields mode={me.mode} />
          ) : (
            <>
              <Field k="name" title="Имя модели" value={edit.name} />
              <label className="row">
                <input type="checkbox" name="disconnect" />
                Отключить источник и остановить задания
              </label>
              <label className="row">
                <input type="checkbox" name="archive" />
                Архивировать с сохранением истории
              </label>
            </>
          )}
        </Modal>
      )}
    </>
  )
}
type Log = {
  at: string
  org_id: string
  actor: string
  action: string
  outcome: string
  request_id: string
  reason?: string
}
export function SecurityLog() {
  const log = usePilot<Log[]>('securityAudit').data
  return (
    <Card title={'Безопасность · ' + useApp().me.agency}>
      <Table
        cols={['UTC', 'Автор', 'Действие', 'Результат', 'ID запроса']}
        rows={(log || []).map((x) => [
          stamp(x.at),
          name(x.actor),
          x.action + ' ' + (x.reason || ''),
          x.outcome,
          x.request_id,
        ])}
      />
    </Card>
  )
}

export function RecordFact({ rows }: { rows: LedgerRow[] }) {
  const { me, account, shifts, a } = useApp()
  const [action, set] = useState(''),
    [key, change] = useState('')
  const isTraining = account.channel === 'training'
  const title = isTraining ? 'Учебная операция' : 'Добавить операцию'
  const refund = action === 'Refund'
  const open = shifts.filter((x) => x.state === 'open')
  const sales = rows.filter((r) => r.kind === 'sale' && r.provenance === (isTraining ? 'training' : 'manual'))
  if (!me.organization) return null
  return (
    <>
      <Btn
        icon="Plus"
        on={() => {
          change(crypto.randomUUID())
          set('Sale')
        }}
      >
        {title}
      </Btn>
      {action && (
        <Modal
          title={title + ' · ' + account.name}
          close={() => set('')}
          save="Провести операцию"
          submit={async (f) => {
            await call((isTraining ? 'training' : 'manual') + action, {
              ...Object.fromEntries(f),
              id: account.id,
              amountMinor: Math.round(Number(f.get('amount')) * 100),
            })
            await cache.invalidateQueries({
              predicate: (q) => q.queryKey[0] === me.id && String(q.queryKey[1]).startsWith(a),
            })
          }}
        >
          <Field title="Тип операции">
            <select value={action} onChange={(e) => set(e.target.value)}>
              <option value="Sale">Продажа</option>
              <option value="Refund">Возврат</option>
            </select>
          </Field>
          {refund ? (
            <Field title="Продажа за выбранный период">
              <select name="parentId" required>
                {sales.map((r) => (
                  <option key={r.id} value={r.id}>
                    {money(r.amountMinor)} · {name(r.userId)} · {stamp(r.occurredAt)} UTC · {r.externalId}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <Field title="Смена">
              <select name="shiftId" required={isTraining}>
                {!isTraining && <option value="">Без назначения</option>}
                {open.map((x) => (
                  <option key={x.id} value={x.id}>
                    {name(x.userId)} · {stamp(x.startedAt)} UTC
                  </option>
                ))}
              </select>
            </Field>
          )}
          {isTraining && !refund && !open.length && <p>Для учебной продажи нужна открытая смена.</p>}
          {refund && !sales.length && <p>В этом периоде пока нет подходящих продаж.</p>}
          <Field title="Сумма, USD">
            <input name="amount" type="number" step="0.01" min="0.01" max="10000000" required />
          </Field>
          <Field title="ID операции" k="externalId" value={key} />
          <small>{channel(account.channel)} · USD · время операции в UTC</small>
        </Modal>
      )}
    </>
  )
}
