import { useEffect, useState, type CSSProperties } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import type * as D from '../../packages/contracts/types'
import type { SummaryData } from '../../packages/contracts'
import {
  api,
  useApp,
  useRead,
  Btn,
  Head,
  Card,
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
  stamp,
  money,
  I,
  Table,
  name,
} from './ui'
import { ChatShiftPrompt, Tasks } from './work'
const dateOr = (v: string | null, other: string) =>
  v && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) ? v : other
const addDays = (d: string, n: number) => new Date(Date.parse(d) + 86400000 * n).toISOString().slice(0, 10)
const show = (n?: number) => (n === undefined ? '—' : money(n))
const percent = (n?: number) => (n === undefined ? '—' : n / 100 + '%')
function usePeriod() {
  const { me } = useApp(),
    location = useLocation(),
    storage = 'period.' + me.id + '.' + location.pathname
  const [p, set] = useSearchParams(location.search ? '' : sessionStorage.getItem(storage) || '')
  useEffect(() => {
    const period = new URLSearchParams()
    for (const k of ['days', 'from', 'to']) if (p.has(k)) period.set(k, p.get(k)!)
    sessionStorage.setItem(storage, period.toString())
  }, [p, storage])
  const today = me.serverTime.slice(0, 10),
    days = [1, 7, 30].find((d) => d === Number(p.get('days'))) || 7
  const from = dateOr(p.get('from'), addDays(today, 1 - days)),
    to = dateOr(p.get('to'), today)
  const query = '?from=' + from + '&to=' + addDays(to, 1)
  const picker = (
    <div className="row wrap">
      <div className="row period">
        <I k="CalendarDays" n={16} />
        <select
          aria-label="Период"
          value={p.has('from') ? '0' : days}
          onChange={(e) => set(e.target.value === '0' ? { from, to } : { days: e.target.value })}
        >
          <option value="1">Сегодня</option>
          <option value="7">За 7 дней</option>
          <option value="30">За 30 дней</option>
          <option value="0">Свой период</option>
        </select>
      </div>
      {p.has('from') && (
        <>
          <input
            aria-label="С"
            value={from}
            type="date"
            onChange={(e) => {
              const f = e.target.value
              if (f) set({ from: f, to: f > to ? f : to })
            }}
          />
          <input
            aria-label="По"
            value={to}
            type="date"
            min={from}
            onChange={(e) => {
              if (e.target.value >= from) set({ from, to: e.target.value })
            }}
          />
        </>
      )}
    </div>
  )
  return { picker, query, from, to, filter: p.get('filter') || '', link: '?from=' + from + '&to=' + to }
}
const colors = ['var(--a)', '#28b599', '#f3ac54', '#88a2ef', '#d58390']
function Chart({ s, open }: { s: SummaryData; open: (d: string) => void }) {
  const days = s.days || [],
    vals = days.map((x) => x.net),
    min = Math.min(0, ...vals, ...days.map((x) => x.previous)),
    max = Math.max(100, ...vals, ...days.map((x) => x.previous)),
    pts = vals.map((n, i) => [
      days.length === 1 ? 345 : (i / (days.length - 1)) * 690,
      ((max - n) / (max - min)) * 190,
    ])
  const curve = (pts: number[][]) =>
    pts
      .map(([x, y], i) => {
        if (!i) return 'M' + x + ' ' + y
        const [px, py] = pts[i - 1],
          m = (x - px) / 3
        return 'C' + (px + m) + ' ' + py + ',' + (x - m) + ' ' + y + ',' + x + ' ' + y
      })
      .join(' ')
  const path = curve(pts)
  return (
    <Card cl="chartcard" title="Динамика" action={<span className="sub">До комиссий · USD</span>}>
      <div className="plot">
        <div className="plane">
          {[0, 1, 2, 3, 4].map((y) => (
            <div key={y} className="rule" style={{ top: y * 25 + '%' }}>
              <span>{money(Math.round(max - (y * (max - min)) / 4))}</span>
            </div>
          ))}
          {pts.length === 1 ? (
            <div className="barpair">
              {[days[0].previous, days[0].net].map((n, i) => (
                <span
                  key={i}
                  title={money(n)}
                  style={{ height: (Math.abs(n) * 100) / (max - min) + '%', transformOrigin: 'bottom' }}
                />
              ))}
            </div>
          ) : (
            <svg viewBox="0 0 690 190" preserveAspectRatio="none" className="graph">
              <defs>
                <linearGradient id="area" x1="0" x2="0" y1="0" y2="1">
                  <stop stopColor="var(--a)" stopOpacity=".19" />
                  <stop offset="1" stopColor="var(--a)" stopOpacity=".01" />
                </linearGradient>
              </defs>
              {pts.length > 1 && (
                <>
                  <path d={path + 'L690 190 L0 190 Z'} fill="url(#area)" />
                  <path
                    d={curve(days.map((d, i) => [pts[i][0], ((max - d.previous) / (max - min)) * 190]))}
                    fill="none"
                    opacity=".55"
                    stroke="var(--sub)"
                    strokeDasharray="4 5"
                    strokeWidth="1.7"
                  />
                  <path
                    className="graphpath"
                    d={path}
                    pathLength={1}
                    stroke="var(--a)"
                    strokeWidth="2.8"
                    vectorEffect="non-scaling-stroke"
                    fill="none"
                  />
                </>
              )}
            </svg>
          )}
          {days.map(({ date, net }, i) => (
            <button
              key={date}
              className={'point ' + (i === days.length - 1 ? 'last' : '')}
              style={
                {
                  '--x': pts[i][0] / 6.9 + '%',
                  '--y': pts[i][1] / 1.9 + '%',
                  '--tw': 100 / days.length + '%',
                } as CSSProperties
              }
              onClick={() => open(date)}
              aria-label={date + ' · ' + money(net)}
            >
              <i />
              <span className="tip">
                {date}
                <b>{money(net)}</b>
              </span>
            </button>
          ))}
          {days.map(
            ({ date }, i) =>
              i % Math.ceil(days.length / 7) === 0 && (
                <span key={date} className="dateTick" style={{ left: pts[i][0] / 6.9 + '%' }}>
                  {date.slice(5)}
                </span>
              ),
          )}
        </div>
      </div>
      <div className="row legend">
        <i />
        {s.from.slice(0, 10)} – {addDays(s.to, -1)}
        <i className="dashed" />
        Предыдущий · {show(s.previous)}
      </div>
    </Card>
  )
}
function Structure({ s }: { s: SummaryData }) {
  const groups = Object.entries(s.groups || {}),
    total = groups.reduce((n, [, x]) => n + x, 0),
    pos = groups.reduce((n, [, x]) => n + Math.max(0, x), 0)
  let offset = 0
  return (
    <Card title="Структура дохода" cl="structure">
      <div className="ring">
        <svg viewBox="0 0 152 152" width="100%" height="100%">
          <circle cx={76} cy={76} r={63} stroke="var(--edge)" strokeWidth={18} fill="none" />
          {groups.map(([k, x], i) => {
            const pct = (Math.max(0, x) / (pos || 1)) * 100,
              start = offset
            offset += pct
            return (
              <circle
                key={k}
                cx="76"
                cy="76"
                r="63"
                stroke={colors[i % 5]}
                pathLength="100"
                strokeWidth="18"
                strokeDasharray={Math.max(0, pct - 1) + ' 100'}
                strokeDashoffset={-start}
                fill="none"
              />
            )
          })}
        </svg>
        <div>
          <span className="sub">Всего</span>
          <b>{money(total)}</b>
        </div>
      </div>
      <div className="parts">
        {groups.map(([k, x], i) => (
          <div key={k} className="part row">
            <i style={{ background: colors[i % 5] }} />
            <span>{k}</span>
            <span className="grow" />
            <b>{money(x)}</b>
          </div>
        ))}
        {!groups.length && <p className="sub">Операций нет</p>}
      </div>
    </Card>
  )
}
function QueueBlock() {
  const { a, lead, shift, go } = useApp(),
    items = useRead<D.Chat[]>(a + '/chats', lead || !!shift)
      ?.filter((c) => c.waiting)
      .slice(0, 4)
  return (
    <Card
      title="Ждут ответа"
      action={
        <Btn cl="link" on={() => go('inbox')}>
          К чатам
        </Btn>
      }
    >
      {!lead && !shift ? (
        <ChatShiftPrompt />
      ) : items?.length ? (
        items.map((c) => (
          <Btn key={c.chatId} cl="summaryrow" on={() => go('inbox?chat=' + c.chatId)}>
            <Avatar title={c.displayName} src={c.contact?.avatar} />
            <Unit sub={c.lastText}>{c.displayName}</Unit>
            <span className="grow" />
            <span className="sub">{c.ownerId ? name(c.ownerId) : 'Свободен'}</span>
            <span className="pill orange">{stamp(c.lastAt).slice(5)}</span>
          </Btn>
        ))
      ) : (
        <Empty />
      )}
    </Card>
  )
}
function PlanBlock() {
  const { a, go } = useApp(),
    list = useRead<D.Post[]>(a + '/posts')
      ?.filter((p) => p.state !== 'published')
      .slice(0, 4)
  return (
    <Card
      title="План публикаций"
      action={
        <Btn cl="link" on={() => go('calendar')}>
          К календарю
        </Btn>
      }
    >
      {list?.length ? (
        list.map((p) => (
          <Btn cl="summaryrow" key={p.id} on={() => go('calendar?date=' + p.scheduledAt.slice(0, 10))}>
            <Unit sub={stamp(p.scheduledAt)}>{p.text}</Unit>
          </Btn>
        ))
      ) : (
        <Empty>Пока нет публикаций</Empty>
      )}
    </Card>
  )
}
export function Dashboard({ stats = false }: { stats?: boolean }) {
  const { a, go, me, cfg, panel, people, run } = useApp(),
    { query, picker, link } = usePeriod()
  const s = useRead<SummaryData>(a + (stats ? '/stats' : '/overview') + query),
    [tab, set] = useState(0),
    [target, showTarget] = useState(false),
    [detail, open] = useState('')
  if (!s) return <Empty>Загрузка показателей…</Empty>
  const m = s.metrics,
    team = Object.entries(s.team || {}),
    rows = stats ? [0, 1, 2] : cfg.widgets
  const keys = (stats ? [0, 1, 2, 3] : cfg.metrics).filter((k) => m[k]),
    owner = me.role === 'owner'
  const drill = (filter = '', day = '') => {
    if (owner)
      go('money' + (day ? '?from=' + day + '&to=' + day : link) + (filter ? '&filter=' + filter : ''))
    else if (stats) open(day || 'Все операции')
    else if (me.permissions.includes('stats')) go('stats' + link)
    else
      go(
        ['tasks', 'albums'].includes(filter)
          ? filter === 'tasks'
            ? 'tasks'
            : 'vault'
          : me.role === 'content'
            ? 'calendar'
            : 'inbox',
      )
  }
  const blocks = [
    <div className="metrics" style={{ '--n': keys.length } as CSSProperties}>
      {keys.map((k) => {
        const metric = m[k],
          prev = s.baseline?.[k],
          change =
            prev && metric.value !== undefined ? ((metric.value - prev) / Math.abs(prev)) * 100 : undefined,
          series = s.days?.map((d) => d.values[k]) || [],
          min = Math.min(...series),
          scale = Math.max(...series) - min || 1,
          val =
            metric.value === undefined
              ? '—'
              : metric.unit === 'USD'
                ? money(metric.value)
                : String(metric.value)
        return (
          <Btn
            key={k}
            cl="metric"
            on={() =>
              drill(
                ['count', 'avg'].includes(metric.code)
                  ? 'sale'
                  : ['sale', 'refund', 'tasks', 'albums'].includes(metric.code)
                    ? metric.code
                    : '',
              )
            }
          >
            <div className="metricTop">
              <I k={['Wallet', 'ShoppingBag', 'Receipt', 'RotateCcw', 'Banknote'][k]} n={17} />
              {metric.label}
            </div>
            <div className="value">{val}</div>
            <div className="row delta">
              <span className={'pill ' + (change === undefined ? '' : change >= 0 ? 'green' : 'danger')}>
                {change === undefined
                  ? s.baseline
                    ? 'Нет базы'
                    : stamp(s.asOf).slice(-5) + ' UTC'
                  : (change >= 0 ? '+' : '') + change.toFixed(1) + '%'}
              </span>
              {series.length > 1 && (
                <svg className="spark" viewBox="-1 -2 94 42">
                  <polyline
                    points={series
                      .map((v, i) => (i * 91) / (series.length - 1) + ',' + (33 - ((v - min) / scale) * 33))
                      .join(' ')}
                    stroke={colors[k]}
                    strokeWidth="2.1"
                    fill="none"
                  />
                </svg>
              )}
            </div>
          </Btn>
        )
      })}
    </div>,
    <Chart s={s} open={(day) => drill('', day)} />,
    <Structure s={s} />,
    <QueueBlock />,
    <Tasks mini />,
    <PlanBlock />,
    <Card
      title="На смене"
      action={
        <Btn cl="link" on={() => go('shifts')}>
          Все смены
        </Btn>
      }
    >
      {people
        .filter((x) => x.openShiftId)
        .map((x) => (
          <Btn cl="summaryrow" key={x.id} on={() => go('team')}>
            {x.name} · чатов {x.chatCount}
          </Btn>
        ))}
      {!people.some((p) => p.openShiftId) && <Empty />}
    </Card>,
  ]
  const widths: string[] = []
  for (let i = 0; i < rows.length; i++) {
    const k = rows[i],
      next = rows[i + 1]
    if (!k || !next) widths.push('fullwidth')
    else {
      const w = k + next === 3 ? '' : 'halfwidth'
      widths.push(w, w)
      i++
    }
  }
  return (
    <>
      <Head title={stats ? 'Аналитика' : 'Обзор'}>
        {picker}
        {stats && (
          <Btn
            icon="Download"
            on={() => {
              const lines = [
                'date,currency,net_minor',
                ...s.days!.map((x) => [x.date, 'USD', x.net].join(',')),
              ]
              const url = URL.createObjectURL(
                new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }),
              )
              const a = document.createElement('a')
              a.href = url
              a.download = 'daily.csv'
              a.click()
              URL.revokeObjectURL(url)
            }}
          >
            CSV
          </Btn>
        )}
        {!stats && <Btn icon="LayoutGrid" title="Настроить виджеты" on={() => panel('widgets')} />}
      </Head>
      {stats && (
        <Tabs
          items={me.role === 'model' ? ['Продажи', 'Контент'] : ['Продажи', 'Контент', 'Операторы']}
          value={tab}
          set={set}
        />
      )}
      {rows.length ? (
        <div className="dashboard" data-period={s.from + s.to}>
          {rows.map((n, i) => (
            <div key={n} className={'wd w' + n + ' ' + widths[i]}>
              {blocks[n]}
            </div>
          ))}
        </div>
      ) : (
        <Btn on={() => panel('widgets')}>Выбрать виджеты</Btn>
      )}
      {owner && !!s.unassigned && (
        <Btn on={() => drill('unassigned')}>Сверить продажи без назначения · {s.unassigned}</Btn>
      )}
      {stats && (
        <>
          <Card title={['По дням', 'Контент', 'По сотрудникам'][tab]}>
            <Table
              cols={
                [
                  ['Дата', 'До комиссий'],
                  ['Категория', 'Сумма'],
                  ['Сотрудник', 'Сумма'],
                ][tab]
              }
              rows={
                tab === 0
                  ? s.days!.map((x) => [
                      x.date,
                      <Btn cl="link" on={() => drill('', x.date)}>
                        {money(x.net)}
                      </Btn>,
                    ])
                  : tab === 1
                    ? Object.entries(s.groups!).map(([k, x]) => [k, money(x)])
                    : team.map(([k, x]) => [name(k), money(x)])
              }
            />
          </Card>
          <Card title="За период" action={owner && <Btn on={() => showTarget(true)}>Задать цель</Btn>}>
            <div className="padded vert">
              <p>
                До комиссий · {show(m[4].value)}. Предыдущий период · {show(s.previous)}.{' '}
                {s.previous
                  ? percent(Math.round(((m[4].value! - s.previous) * 10000) / Math.abs(s.previous)))
                  : 'Нет базы'}
              </p>
              <p>
                {s.target
                  ? 'План · ' +
                    money(s.target) +
                    ' · ' +
                    percent(Math.round((m[4].value! * 10000) / s.target))
                  : 'Цель не задана'}
              </p>
              {s.sample !== undefined && (
                <p>
                  Медиана ответа · {s.median === undefined ? '—' : s.median + ' с'} · серий {s.sample} · ждут{' '}
                  {s.waiting}
                </p>
              )}
            </div>
          </Card>
        </>
      )}
      {target && (
        <Modal
          title="Цель на период"
          close={() => showTarget(false)}
          submit={(f) =>
            run(
              a + '/target',
              { startAt: s.from, endAt: s.to, amountMinor: Math.round(+field(f, 'title') * 100) },
              s.targetVersion,
              'PUT',
            )
          }
        >
          <Field title="Цель, $" type="number" />
        </Modal>
      )}
      {detail && (
        <Modal title={detail} close={() => open('')}>
          {s.days
            ?.filter((x) => detail === x.date || detail === 'Все операции')
            .map((x) => (
              <p key={x.date}>
                {x.date} · {money(x.net)}
              </p>
            ))}
        </Modal>
      )}
    </>
  )
}
function ImportForm({ close }: { close: () => void }) {
  const { a, run } = useApp(),
    [p, set] = useState<D.Preview>()
  return (
    <Modal
      title="Импорт CSV · USD"
      close={close}
      save="Провести"
      submit={
        !p || p.errors.length
          ? undefined
          : async () => {
              if (p) {
                await run(a + '/imports/' + p.id + '/confirm', {}, p.version)
                return
              }
            }
      }
    >
      <input
        type="file"
        accept=".csv"
        name="file"
        aria-label="Выберите CSV"
        onChange={async (e) => {
          const file = e.target.files?.[0]
          set(undefined)
          if (file) {
            const form = new FormData()
            form.append('file', file)
            try {
              set((await run(a + '/imports', form)) as D.Preview)
            } catch (e) {
              alert((e as Error).message)
            }
          }
        }}
      />
      {p && (
        <>
          <b>
            Строк {p.total} · новых {p.accepted} · повторов {p.duplicates}
          </b>
          <span>Сумма · {show(p.amountMinor)}</span>
          {p.errors.map((x) => (
            <p key={x.row} className="hint warning">
              Строка {x.row} · {x.code}
            </p>
          ))}
        </>
      )}
    </Modal>
  )
}
export function Money() {
  const { a, me, people, shifts, run } = useApp(),
    owner = me.role === 'owner',
    { picker, query, filter } = usePeriod(),
    [tab, pick] = useState(Math.max(0, ['', 'sale', 'refund', 'unassigned'].indexOf(filter))),
    [q, search] = useState(''),
    [upload, open] = useState(false),
    [edit, set] = useState<D.LedgerRow>(),
    [mode, choose] = useState(0)
  const s = useRead<D.Statement>(a + '/statement' + query),
    suffix = query + (tab ? '&filter=' + ['', 'sale', 'refund', 'unassigned'][tab] : ''),
    rows = useRead<D.LedgerRow[]>(a + '/ledger' + suffix, owner) || [],
    imports = useRead<D.ImportResult[]>(a + '/imports', owner) || [],
    sources = useRead<D.TrafficSource[]>(a + '/traffic', owner) || []
  const filtered = rows.filter((x) => x.externalId.toLowerCase().includes(q.toLowerCase()))
  return (
    <>
      <Head title="Финансы" note="Операции до вычета комиссий">
        {picker}
        {owner && (
          <>
            <Btn icon="Upload" on={() => open(true)}>
              Импорт
            </Btn>
            <a
              className="primary"
              href={api + a + '/ledger/export' + suffix}
              onClick={async (e) => {
                e.preventDefault()
                try {
                  const response = await fetch(e.currentTarget.href, {
                    headers: { 'X-FD-User': me.id, 'X-FD-Search': encodeURIComponent(q) },
                  })
                  if (!response.ok) throw Error('Не удалось получить выгрузку')
                  const url = URL.createObjectURL(await response.blob()),
                    link = document.createElement('a')
                  link.href = url
                  link.download = 'ledger.csv'
                  link.click()
                  setTimeout(() => URL.revokeObjectURL(url), 2000)
                } catch (err) {
                  alert((err as Error).message)
                }
              }}
            >
              CSV
            </a>
          </>
        )}
      </Head>
      <div className="metrics" style={{ '--n': 3 } as CSSProperties}>
        {[s?.salesMinor, s?.refundsMinor, s?.netMinor].map((n, i) => {
          const contents = (
            <>
              <div className="metricTop">
                <I k={['Wallet', 'RotateCcw', 'Banknote'][i]} />
                {['Продажи', 'Возвраты', 'Итого'][i]}
              </div>
              <div className="value">{show(n)}</div>
            </>
          )
          return owner ? (
            <Btn
              key={i}
              cl="metric smallmetric"
              on={() => {
                pick([1, 2, 0][i])
                search('')
              }}
            >
              {contents}
            </Btn>
          ) : (
            <div key={i} className="metric smallmetric">
              {contents}
            </div>
          )
        })}
      </div>
      {owner && (
        <>
          <Card>
            <div className="row between wrap toolbar">
              <Tabs
                items={['Все операции', 'Продажи', 'Возвраты', 'Без назначения']}
                value={tab}
                set={pick}
              />
              <Search value={q} set={search} />
            </div>
            <Table
              reset={() => {
                pick(0)
                search('')
              }}
              cols={['Дата · UTC', 'ID', 'Тип', 'Сотрудник', 'Сумма', 'Начислено', 'Источник']}
              rows={filtered.map((x) => [
                stamp(x.occurredAt),
                x.kind === 'sale' ? (
                  <Btn
                    cl="link"
                    on={() => {
                      set(x)
                      choose(0)
                    }}
                  >
                    {x.externalId}
                  </Btn>
                ) : (
                  x.externalId
                ),
                x.kind === 'sale' ? 'Продажа' : 'Возврат · ' + x.parentId,
                name(x.userId),
                money(x.amountMinor),
                show(x.earningsMinor),
                sources.find((s) => s.id === x.sourceId)?.name || '—',
              ])}
            />
          </Card>
          <Card title="История импорта">
            <Table
              cols={['Партия', 'Статус', 'Новых', 'Дубли', 'Ошибки']}
              rows={imports.map((x) => [
                x.id.slice(0, 8),
                x.state,
                x.accepted,
                x.duplicates,
                x.errors?.map((e) => e.row + ' ' + e.code).join(', ') || '—',
              ])}
            />
          </Card>
        </>
      )}
      {upload && <ImportForm close={() => open(false)} />}
      {edit && (
        <Modal
          title={'Продажа · ' + edit.externalId}
          close={() => set(undefined)}
          submit={(f) =>
            run(
              a + '/ledger/' + edit.id + (mode ? '/source' : '/allocation'),
              mode
                ? { sourceId: field(f, 'source'), reason: field(f, 'title') }
                : {
                    userId: field(f, 'user'),
                    shiftId: field(f, 'shift') || undefined,
                    reason: field(f, 'title'),
                  },
              edit.version,
              'PUT',
            )
          }
        >
          <Tabs items={['Сотрудник', 'Источник']} value={mode} set={choose} />
          {mode ? (
            <Field title="Источник">
              <select required name="source">
                {sources.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <>
              <Field title="Сотрудник">
                <select name="user" defaultValue={edit.userId}>
                  {people
                    .filter((x) => x.granted)
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                </select>
              </Field>
              <Field title="Смена">
                <select name="shift">
                  <option value="">Вне смены</option>
                  {shifts
                    .filter(
                      (x) =>
                        x.startedAt &&
                        x.startedAt <= edit.occurredAt &&
                        (!x.endedAt || edit.occurredAt < x.endedAt),
                    )
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {name(x.userId)} · {stamp(x.startedAt)}
                      </option>
                    ))}
                </select>
              </Field>
            </>
          )}
          <Field title="Причина" />
        </Modal>
      )}
    </>
  )
}
export function Traffic() {
  const { a, run } = useApp(),
    { picker, query } = usePeriod(),
    [params] = useSearchParams(),
    rows = useRead<D.TrafficSource[]>(a + '/traffic' + query) || [],
    [x, set] = useState<D.TrafficSource | null>(),
    [kind, pick] = useState(0)
  const current = rows.find((x) => x.alias === params.get('source'))
  const total = (key: 'clicks' | 'subscriptions' | 'costMinor' | 'netMinor') =>
    rows.reduce((n, r) => n + r[key], 0)
  return (
    <>
      <Head title="Трафик">
        {picker}
        <Btn cl="primary" icon="Plus" on={() => set(null)}>
          Новый источник
        </Btn>
      </Head>
      <div className="metrics" style={{ '--n': 4 } as CSSProperties}>
        {[
          ['Переходы', total('clicks')],
          ['Подписки', total('subscriptions')],
          ['Расходы', money(total('costMinor'))],
          ['Итого', money(total('netMinor'))],
        ].map(([label, n]) => (
          <div key={label} className="metric smallmetric">
            <div className="metricTop">{label}</div>
            <div className="value">{n}</div>
          </div>
        ))}
      </div>
      {current && (
        <Card title={'Тестовая ссылка · ' + current.name}>
          <Btn on={() => set(current)}>Добавить демопереход</Btn>
        </Card>
      )}
      <Card>
        <Table
          cols={['Источник', 'Переходы', 'Подписки', 'Конверсия', 'Расходы', 'Итого', 'ROI', 'Ссылка']}
          rows={rows.map((r) => [
            <Btn cl="link" on={() => set(r)}>
              {r.name}
            </Btn>,
            r.clicks,
            r.subscriptions,
            percent(r.conversionBps),
            money(r.costMinor),
            money(r.netMinor),
            percent(r.roiBps),
            <Btn
              icon="Copy"
              title="Копировать локальную ссылку"
              on={() => navigator.clipboard.writeText(location.origin + '/traffic?source=' + r.alias)}
            />,
          ])}
        />
      </Card>
      {x === null ? (
        <Modal
          title="Новый источник"
          close={() => set(undefined)}
          submit={(f) => run(a + '/traffic', { name: field(f, 'title'), alias: field(f, 'alias') })}
        >
          <Field title="Название" />
          <Field title="Псевдоним" k="alias" />
        </Modal>
      ) : (
        x && (
          <Modal
            title={x.name + ' · демо'}
            close={() => set(undefined)}
            submit={(f) =>
              run(a + '/traffic/' + x.id + '/events', {
                kind: ['click', 'subscription', 'cost'][kind],
                eventId: crypto.randomUUID(),
                at: dateField(f),
                clickId: field(f, 'click') || undefined,
                amountMinor: kind === 2 ? Math.round(+field(f, 'title') * 100) : undefined,
              })
            }
          >
            <Tabs items={['Переход', 'Подписка', 'Расход']} value={kind} set={pick} />
            <Field title="Время · UTC" k="at" type="datetime-local" value={dt(0)} />
            {kind === 2 && <Field title="Сумма, $" type="number" />}
            {kind === 1 && (
              <select required name="click">
                {x.clickIds?.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            )}
          </Modal>
        )
      )}
    </>
  )
}
