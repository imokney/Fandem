import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { usePeriod } from './period'
import { ShiftResult } from './shift-result'
import type * as D from '../../packages/contracts/types'
import {
  useApp,
  useRead,
  api,
  Btn,
  Head,
  Card,
  Table,
  Modal,
  Field,
  Unit,
  Avatar,
  Empty,
  Search,
  Tabs,
  field,
  dateField,
  dt,
  label,
  name,
  stamp,
  money,
} from './ui'
export function Start() {
  const { run, a, me, account } = useApp()
  if (me.denied?.includes('startShift')) return <small>Нет права открывать смену</small>
  if (me.organization && account.channel !== 'training')
    return <small>Чаты недоступны без канала переписки</small>
  return (
    <Btn icon="Play" cl="primary" on={() => run(a + '/shifts/start')}>
      Начать смену
    </Btn>
  )
}
export function ChatShiftPrompt() {
  const { me, account } = useApp()
  if (me.organization && account.channel !== 'training') return <Empty>Канал переписки не подключён</Empty>
  return <Empty action={<Start />}>Для работы с чатами откройте смену.</Empty>
}
export function TaskForm({ task, fanId, close }: { task?: D.WorkTask; fanId?: string; close: () => void }) {
  const { run, a, people, me, lead } = useApp(),
    fan = task?.fanId || fanId
  return (
    <Modal
      title={task ? 'Изменить задачу' : 'Новая задача'}
      close={close}
      submit={(f) =>
        run(
          a + '/tasks' + (task ? '/' + task.id : ''),
          {
            title: field(f, 'title'),
            dueAt: dateField(f),
            userId: field(f, 'user') || me.id,
            fanId: fan,
            done: task?.done || false,
          },
          task?.version,
          task ? 'PUT' : 'POST',
        )
      }
    >
      <Field title="Задача" value={task?.title} />
      <Field title="Срок · UTC" k="at" type="datetime-local" value={task?.dueAt.slice(0, 16) || dt()} />
      {lead && (
        <Field title="Исполнитель">
          <select name="user" defaultValue={task?.userId || me.id}>
            {people
              .filter((x) => x.granted && (!fan || !['model', 'content'].includes(x.role)))
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
          </select>
        </Field>
      )}
    </Modal>
  )
}
export function Tasks({ mini = false }: { mini?: boolean }) {
  const { run, a, me, go } = useApp(),
    all = useRead<D.WorkTask[]>(a + '/tasks') || [],
    [open, set] = useState<D.WorkTask | null>(),
    [tab, pick] = useState(0),
    today = dt(0).slice(0, 10)
  const list = all.filter(
    (t) =>
      [
        !t.done,
        !t.done && t.userId === me.id,
        !t.done && t.dueAt.startsWith(today),
        !t.done && t.dueAt < dt(0),
        t.done,
      ][tab],
  )
  return (
    <>
      {!mini && (
        <Head title="Задачи">
          <Btn cl="primary" icon="Plus" on={() => set(null)}>
            Новая задача
          </Btn>
        </Head>
      )}
      <Card
        title={mini ? 'Задачи' : undefined}
        action={
          mini && (
            <Btn cl="link" on={() => go('tasks')}>
              Все задачи
            </Btn>
          )
        }
      >
        {!mini && (
          <div className="toolbar row wrap">
            <Tabs items={['Открытые', 'Мои', 'Сегодня', 'Просрочены', 'Готово']} value={tab} set={pick} />
          </div>
        )}
        {list.length ? (
          list.slice(0, mini ? 4 : undefined).map(({ id, version, needsAssignment, ...t }) => (
            <div key={id} data-order={id} className="taskrow row">
              <Btn
                cl={'taskcheck ' + (t.done ? 'checked' : '')}
                icon={t.done ? 'Check' : undefined}
                title={t.done ? 'Вернуть' : 'Завершить'}
                on={() => run(a + '/tasks/' + id, { ...t, done: !t.done }, version, 'PUT')}
              />
              <Btn cl="grow taskbtn" on={() => set({ id, version, ...t })}>
                <Unit sub={needsAssignment ? 'Нужно переназначить' : name(t.userId)}>{t.title}</Unit>
              </Btn>
              {t.fanId && (
                <Btn
                  cl="ib"
                  icon="MessagesSquare"
                  title="Открыть чат"
                  on={() => go('inbox?fan=' + t.fanId)}
                />
              )}
              <span className={'pill ' + (!t.done && t.dueAt < dt(0) ? 'orange' : '')}>
                {stamp(t.dueAt).slice(5)}
              </span>
            </div>
          ))
        ) : (
          <Empty>Нет задач</Empty>
        )}
      </Card>
      {open !== undefined && <TaskForm task={open || undefined} close={() => set(undefined)} />}
    </>
  )
}
export function Templates({ insert }: { insert?: (t: string) => void }) {
  const { a, me, run } = useApp(),
    list = useRead<D.Template[]>(a + '/templates') || [],
    [t, edit] = useState<Partial<D.Template>>(),
    [q, search] = useState('')
  const rows = list.filter((t) => !t.archived && (t.name + t.text).toLowerCase().includes(q.toLowerCase()))
  return (
    <>
      {!insert && (
        <Head title="Шаблоны">
          <Btn cl="primary" icon="Plus" on={() => edit({})}>
            Создать шаблон
          </Btn>
        </Head>
      )}
      <Search value={q} set={search} />
      <div className={insert ? 'vert' : 'twogrid'}>
        {rows.map(({ id, version, ...x }) => (
          <Card
            key={id}
            title={x.name}
            action={<span className="pill">{x.scope === 'shared' ? 'Общий' : 'Личный'}</span>}
          >
            <div className="padded vert">
              <p>{x.text}</p>
              <div className="row wrap">
                {insert ? (
                  <Btn on={() => insert(x.text)}>Вставить</Btn>
                ) : (
                  <>
                    <Btn icon="Copy" title="Копировать" on={() => navigator.clipboard.writeText(x.text)} />
                    <Btn on={() => edit({ ...x, scope: 'personal' })}>Создать копию</Btn>
                    {(x.scope === 'personal' || me.role !== 'operator') && (
                      <>
                        <Btn icon="PenLine" title="Изменить" on={() => edit({ ...x, id, version })} />
                        <Btn
                          title="Архивировать"
                          icon="Archive"
                          on={() => run(a + '/templates/' + id, { ...x, archived: true }, version, 'PUT')}
                        />
                      </>
                    )}
                  </>
                )}
              </div>
            </div>
          </Card>
        ))}
      </div>
      {!rows.length && <Empty reset={() => search('')} />}
      {t && (
        <Modal
          title="Шаблон"
          close={() => edit(undefined)}
          submit={(f) =>
            run(
              a + '/templates' + (t.id ? '/' + t.id : ''),
              {
                name: field(f, 'title'),
                scope: field(f, 'scope') || t.scope || 'personal',
                text: field(f, 'text'),
                archived: false,
              },
              t.version,
              t.id ? 'PUT' : 'POST',
            )
          }
        >
          <Field title="Название" value={t.name} />
          <Field title="Текст" type="area" k="text" value={t.text} />
          {!t.id && me.role !== 'operator' && (
            <select name="scope">
              <option value="personal">Личный</option>
              <option value="shared">Общий</option>
            </select>
          )}
        </Modal>
      )}
    </>
  )
}
export function Team() {
  const { a, me, run, people, go } = useApp(),
    [filter, pick] = useState(0),
    [q, search] = useState(''),
    [edit, set] = useState<D.Member>(),
    [rate, rateSet] = useState(false)
  return (
    <>
      <Head title="Команда">
        {me.permissions.includes('accounts') && (
          <Btn icon="Users" on={() => go('accounts')}>
            Роли и права
          </Btn>
        )}
      </Head>
      <Card>
        <div className="row toolbar between wrap">
          <Tabs items={['Все сотрудники', 'На смене']} value={filter} set={pick} />
          <Search value={q} set={search} />
        </div>
        <Table
          reset={() => {
            pick(0)
            search('')
          }}
          cols={['Сотрудник', 'Аккаунты', 'Статус', 'Задачи', 'Управление']}
          rows={people
            .filter((p) => (!filter || p.openShiftId) && p.name.toLowerCase().includes(q.toLowerCase()))
            .sort(
              (a, b) =>
                ['owner', 'manager', 'operator', 'content', 'model'].indexOf(a.role) -
                ['owner', 'manager', 'operator', 'content', 'model'].indexOf(b.role),
            )
            .map((x) => [
              <div className="row">
                <Avatar uid={x.id} title={x.name} />
                <Unit sub={label(x.role)}>{x.name}</Unit>
              </div>,
              <div className="row tight">
                {x.accountNames?.length
                  ? x.accountNames.map((n) => (
                      <span className="pill" key={n}>
                        {n}
                      </span>
                    ))
                  : 'Нет'}
              </div>,
              <span className={'pill ' + (x.openShiftId ? 'green' : '')}>
                {x.openShiftId ? 'На смене · ' + x.chatCount + ' чатов' : 'Вне смены'}
              </span>,
              x.taskCount,
              me.role === 'owner' ? (
                <div className="row">
                  {!['model', 'owner'].includes(x.role) && (
                    <Btn
                      on={() => {
                        rateSet(false)
                        set(x)
                      }}
                    >
                      {x.granted ? 'Отозвать' : 'Выдать'}
                    </Btn>
                  )}
                  {x.granted && (
                    <Btn
                      on={() => {
                        rateSet(true)
                        set(x)
                      }}
                    >
                      Ставка {(x.bps || 0) / 100}%
                    </Btn>
                  )}
                </div>
              ) : (
                'Просмотр'
              ),
            ])}
        />
      </Card>
      <Tasks mini />
      {edit && (
        <Modal
          title={edit.name + ' · ' + (rate ? 'Ставка' : 'Доступ')}
          close={() => set(undefined)}
          submit={(f) =>
            rate
              ? run(a + '/members/' + edit.id + '/rates', {
                  startsAt: dateField(f),
                  bps: Math.round(Number(field(f, 'title')) * 100),
                })
              : run(
                  a + '/members/' + edit.id + '/grant',
                  { enabled: !edit.granted, reason: field(f, 'title') },
                  edit.grantVersion,
                  'PUT',
                )
          }
        >
          {rate ? (
            <>
              <Field title="Ставка, %" type="number" value={(edit.bps || 0) / 100} />
              <Field title="Начиная с · UTC" type="datetime-local" k="at" value={dt()} />
            </>
          ) : (
            <Field title="Причина" />
          )}
        </Modal>
      )}
    </>
  )
}
function PersonalEarnings({ open }: { open: (s: D.Shift) => void }) {
  const { a, shifts } = useApp()
  const { picker, query } = usePeriod()
  const summary = useRead<D.Summary>(a + '/overview' + query)
  const amount = summary?.metrics.find((m) => m.code === 'earnings')?.value
  return (
    <Card title="Мои начисления">
      <div className="padded vert">
        <div className="row wrap">
          {picker}
          {amount !== undefined && <strong className="pill green">Итого {money(amount)}</strong>}
        </div>
        <p className="sub">
          Продажи и возвраты за выбранные даты по UTC. В итогах смены учтены все её операции, включая более
          поздние возвраты.
        </p>
      </div>
      {!summary ? (
        <Empty>Загрузка начислений…</Empty>
      ) : !summary.earningsByShift?.length ? (
        <Empty>За этот период начислений нет</Empty>
      ) : (
        <Table
          cols={['Начало смены · UTC', 'Ставка', 'Начислено', '']}
          rows={summary.earningsByShift.map((row) => {
            const current = shifts.find((s) => s.id === row.shiftId)
            return [
              row.shiftId ? stamp(row.startedAt) : 'Без смены',
              row.bps === undefined ? 'Разные' : row.bps / 100 + '%',
              money(row.earningsMinor),
              current?.summary ? (
                <Btn cl="link" on={() => open(current)}>
                  Итоги
                </Btn>
              ) : null,
            ]
          })}
        />
      )}
    </Card>
  )
}
const shiftTabs = ['schedule', 'operators', 'earnings', 'transfers']
export function Shifts() {
  const { a, lead, me, shift, shifts, run, people } = useApp(),
    [plan, set] = useState(false),
    [report, showReport] = useState<D.Shift>(),
    [params, setParams] = useSearchParams(),
    tab = Math.max(0, shiftTabs.indexOf(params.get('tab') || ''))
  function pick(index: number) {
    if (tab === index) return
    const next = new URLSearchParams(params)
    if (index) next.set('tab', shiftTabs[index])
    else next.delete('tab')
    setParams(next)
  }
  async function finishShift() {
    if (!shift) return
    const chats = shift.chatIds ?? []
    const question =
      'Завершить смену? В очередь вернутся чаты (' +
      chats.length +
      ')' +
      (chats.length ? ' · ' + chats.join(', ') : '')
    if (!confirm(question)) return
    const closed = (await run(a + '/shifts/' + shift.id + '/end', {}, shift.version)) as D.Shift
    showReport(closed)
  }
  return (
    <>
      <Head
        title="Смены"
        note={
          new Date(me.serverTime).toLocaleDateString('ru-RU', {
            timeZone: 'UTC',
            day: 'numeric',
            month: 'long',
          }) + ' · время UTC'
        }
      >
        {lead && (
          <Btn icon="Plus" on={() => set(true)}>
            Запланировать
          </Btn>
        )}
        {shift ? (
          <Btn cl="primary" on={finishShift}>
            Завершить смену
          </Btn>
        ) : (
          <Start />
        )}
      </Head>
      <div className="metrics" style={{ '--n': 3 } as React.CSSProperties}>
        {[
          ['На смене', shifts.filter((x) => x.state === 'open').length],
          ['Ответы', shifts.reduce((n, x) => n + x.sentCount, 0)],
          ['Передачи', shifts.reduce((n, x) => n + (x.transfers || 0), 0)],
        ].map(([label, n]) => (
          <div key={label} className="metric smallmetric">
            <div className="metricTop">{label}</div>
            <div className="value">{n}</div>
          </div>
        ))}
      </div>
      <Tabs items={['Расписание', 'Операторы', 'Начисления', 'Передачи']} value={tab} set={pick} />
      {tab === 2 && me.role === 'operator' ? (
        <PersonalEarnings open={showReport} />
      ) : (
        <Card title={['График', 'Показатели смен', 'Начисления по сменам', 'Передачи по сменам'][tab]}>
          <Table
            cols={
              tab === 0
                ? ['Сотрудник', 'Дата · UTC', 'Время', 'Статус']
                : tab === 2
                  ? ['Сотрудник', 'Начало · UTC', 'Ставка', 'Начислено']
                  : tab === 3
                    ? ['Сотрудник', 'Начало · UTC', 'Завершение · UTC', 'Передачи']
                    : [
                        'Сотрудник',
                        'Начало · UTC',
                        'Окончание',
                        'Статус',
                        'Ответы',
                        'Передачи',
                        'Ставка',
                        'Начислено',
                      ]
            }
            rows={shifts.map((x) => {
              const member = (
                  <div className="row">
                    <Avatar uid={x.userId} title={name(x.userId)} />
                    <Unit sub={label(people.find((p) => p.id === x.userId)?.role || me.role)}>
                      {name(x.userId)}
                    </Unit>
                  </div>
                ),
                start = stamp(x.startedAt || x.scheduledStart),
                end = stamp(x.endedAt || x.scheduledEnd),
                status =
                  x.state === 'open' ? (
                    <span className="pill green">На смене</span>
                  ) : x.state === 'closed' ? (
                    <div className="row">
                      <span className="pill">Завершена</span>
                      {x.userId === me.id && x.summary && (
                        <Btn cl="link" on={() => showReport(x)}>
                          Итоги
                        </Btn>
                      )}
                    </div>
                  ) : x.userId === me.id ? (
                    <Btn on={() => run(a + '/shifts/start', { shiftId: x.id })}>Начать по плану</Btn>
                  ) : (
                    <span className="pill purple">По плану</span>
                  ),
                pay = x.bps === undefined ? '—' : x.bps / 100 + '%',
                amount = x.earningsMinor === undefined ? '—' : money(x.earningsMinor)
              return tab === 0
                ? [
                    member,
                    start.slice(0, 10),
                    start.slice(11) +
                      ' – ' +
                      (end === '—' ? '…' : end.startsWith(start.slice(0, 10)) ? end.slice(11) : end),
                    status,
                  ]
                : tab === 2
                  ? [member, start, pay, amount]
                  : tab === 3
                    ? [member, start, end, x.transfers]
                    : [member, start, end, status, x.sentCount, x.transfers, pay, amount]
            })}
          />
        </Card>
      )}
      {report && (
        <ShiftResult
          shift={shifts.find((s) => s.id === report.id && s.state === 'closed') ?? report}
          close={() => {
            showReport(undefined)
            requestAnimationFrame(() => {
              if (document.activeElement === document.body)
                document
                  .querySelector<HTMLElement>('.page .headline .primary')
                  ?.focus({ preventScroll: true })
            })
          }}
        />
      )}
      {plan && (
        <Modal
          title="Новая смена"
          close={() => set(false)}
          submit={(f) =>
            run(a + '/shifts', {
              userId: field(f, 'staff'),
              startAt: dateField(f),
              endAt: dateField(f, 'end'),
            })
          }
        >
          <select name="staff">
            {people
              .filter((x) => x.granted && !['content', 'model'].includes(x.role))
              .map((x) => (
                <option value={x.id} key={x.id}>
                  {x.name}
                </option>
              ))}
          </select>
          <Field title="Начало · UTC" k="at" type="datetime-local" value={dt()} />
          <Field title="Окончание · UTC" k="end" type="datetime-local" value={dt(540)} />
        </Modal>
      )}
    </>
  )
}
export function Accounts() {
  const { a, account, me, switchAccount, run, source: s, go, people } = useApp()
  return (
    <>
      <Head title="Аккаунты">
        <Btn on={() => go('team')}>Доступ команды</Btn>
      </Head>
      <div className="twogrid">
        {me.accounts.map((x) => (
          <Card key={x.id} title={x.name}>
            <div className="padded vert">
              <div className="row">
                <Avatar title={x.name} src={x.id === 'studio-a' ? 'creator' : 'a5'} size={46} />
                <Unit sub={x.id + ' · ' + x.timezone}>OnlyFans · демо</Unit>
              </div>
              <div className="row">
                <Btn on={() => switchAccount(x.id)}>Обзор</Btn>
                <Btn on={() => switchAccount(x.id, 'inbox')}>Чаты</Btn>
                {x.id !== account.id && <Btn on={() => switchAccount(x.id, 'accounts')}>Выбрать</Btn>}
              </div>
            </div>
          </Card>
        ))}
      </div>
      <Card
        title="Доступ команды"
        action={
          <Btn cl="link" on={() => go('team')}>
            Управление
          </Btn>
        }
      >
        <Table
          cols={['Сотрудник', 'Роль', ...me.accounts.map((a) => a.name)]}
          rows={people.map((p) => [
            p.name,
            label(p.role),
            ...me.accounts.map((a) => (p.accountNames?.includes(a.name) ? 'Есть' : '—')),
          ])}
        />
      </Card>
      {s && (
        <Card title={account.name + ' · Демоисточник'}>
          <div className="padded vert">
            <p>
              {s.state} · {stamp(s.lastSyncAt)} UTC · seq {s.lastSeq} · вызовов send {s.calls} · на сверке{' '}
              {s.unknownCount}
            </p>
            <div className="row wrap">
              {[
                ['sync', 'Сверить'],
                s.state === 'online'
                  ? ['disconnect', 'Имитировать обрыв']
                  : ['connect', 'Восстановить связь'],
                ['gap', 'Пропуск A, B, C'],
                s.paused ? ['resumeReconcile', 'Возобновить сверку'] : ['pauseReconcile', 'Пауза сверки'],
                ['loseNextResponse', s.loseNext ? 'Ожидается потеря ответа' : 'Потерять подтверждение'],
                ['subscribe', 'Подписка c01'],
                ['unsubscribe', 'Отписка c01'],
              ].map(([action, t]) => (
                <Btn
                  key={action}
                  disabled={action === 'loseNextResponse' && s.loseNext}
                  on={() =>
                    run(a + '/source/control', { action, chatId: 'c01', eventId: crypto.randomUUID() })
                  }
                >
                  {t}
                </Btn>
              ))}
            </div>
          </div>
        </Card>
      )}
    </>
  )
}
export function Audit() {
  const { a, people, me } = useApp(),
    [filters, set] = useState(''),
    url = a + '/audit',
    rows = useRead<D.AuditEvent[]>(url + filters) || []
  return (
    <>
      <Head title="Журнал">
        {!me.denied?.includes('auditCsv') && (
          <a className="minor" href={api + url + '/export' + filters}>
            Экспорт CSV
          </a>
        )}
      </Head>
      <Card>
        <form
          className="row wrap toolbar"
          onSubmit={(e) => {
            e.preventDefault()
            const p = new URLSearchParams()
            new FormData(e.currentTarget).forEach((v, k) => {
              if (v) p.set(k, String(v) + (k === 'from' || k === 'to' ? 'T00:00:00Z' : ''))
            })
            set('?' + p)
          }}
        >
          <select name="actor">
            <option value="">Все сотрудники</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <input name="filter" placeholder="Действие" />
          <input name="object" placeholder="ID объекта" />
          <input name="from" type="date" title="С" />
          <input name="to" type="date" title="До, не включая" />
          <button className="minor">Применить</button>
        </form>
        <Table
          reset={() => set('')}
          cols={['Дата · UTC', 'Сотрудник', 'Действие', 'Объект', 'Результат', 'Запрос']}
          rows={rows.map((r) => [
            stamp(r.at),
            r.actorId === 'worker' ? 'Система' : name(r.actorId),
            r.action,
            r.objectId,
            r.outcome,
            r.requestId,
          ])}
        />
      </Card>
    </>
  )
}
