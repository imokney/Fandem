import { useComposer } from './drafts'
import { useLayoutEffect, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type * as D from '../../packages/contracts/types'
import {
  api,
  request,
  useApp,
  useRead,
  warn,
  Head,
  Card,
  Avatar,
  Btn,
  Unit,
  Table,
  Modal,
  Field,
  Empty,
  Tabs,
  Search,
  field,
  money,
  stamp,
  name,
} from './ui'
import { Picker } from './studio'
import { ChatShiftPrompt, Start, TaskForm, Templates } from './work'
const filters = ['Все', 'Ждут', 'Мои', 'VIP', 'Непрочитанные', 'Без оператора', 'Мои без ответа', 'На сверке']
function FanEdit({ fan: f, note, close }: { fan: D.Contact; note: boolean; close: () => void }) {
  const { a, run } = useApp(),
    url = a + '/fans/' + f.id
  const current = useRead<D.Contact>(url),
    [initial, accept] = useState(f)
  return (
    <Modal
      title={note ? 'Заметка команды' : 'Метки'}
      close={close}
      submit={(data) =>
        note
          ? run(url + '/note', { text: field(data, 'title') }, initial.note?.version || 1, 'PUT')
          : run(
              url,
              {
                vip: data.has('vip'),
                tags: field(data, 'title')
                  .split(',')
                  .map((t) => t.trim())
                  .filter(Boolean),
              },
              initial.version,
              'PUT',
            )
      }
    >
      {note ? (
        <>
          <Field title="Заметка" type="area" value={f.note?.text} />
          {current && current.note?.version !== initial.note?.version && (
            <>
              <p>Сохранённая версия · {current.note?.text}</p>
              <Btn on={() => accept(current)}>Сравнил, продолжить с новой версией</Btn>
            </>
          )}
        </>
      ) : (
        <>
          <label>
            <input type="checkbox" name="vip" defaultChecked={f.vip} /> VIP
          </label>
          <Field title="Метки через запятую" required={false} value={f.tags.join(', ')} />
        </>
      )}
    </Modal>
  )
}
export function Fans() {
  const { a, go, lead, shift } = useApp(),
    chats = useRead<D.Chat[]>(a + '/chats', lead || !!shift) || [],
    [q, search] = useState(''),
    [selected, pick] = useState(''),
    [modal, open] = useState('')
  const list = chats.map((c) => c.contact!),
    f = list.find((x) => x.id === selected),
    can = lead || (!!shift && chats.find((c) => c.fanId === selected)?.shiftId === shift.id)
  if (!lead && !shift)
    return (
      <>
        <Head title="Подписчики" />
        <Start />
      </>
    )
  return (
    <>
      <Head title="Подписчики">
        {lead && (
          <a className="minor" href={api + a + '/fans/export'}>
            Экспорт CSV
          </a>
        )}
      </Head>
      <Card>
        <div className="row toolbar">
          <Search value={q} set={search} />
        </div>
        <Table
          reset={() => search('')}
          cols={['Подписчик', 'Метки', 'Подписка', 'Покупки', 'Сумма', 'Источник', '']}
          rows={list
            .filter((x) => (x.displayName + x.tags.join()).toLowerCase().includes(q.toLowerCase()))
            .map((x) => [
              <Btn cl="choice" on={() => pick(x.id)}>
                <Avatar title={x.displayName} src={x.avatar} />
                {x.displayName} {x.vip && <span className="pill purple">VIP</span>}
              </Btn>,
              x.tags.join(' · '),
              (x.months ?? 0) + ' мес.',
              x.purchases,
              money(x.paidMinor || 0),
              x.source,
              <Btn icon="MessagesSquare" on={() => go('inbox?chat=' + x.chatId)}>
                Чат
              </Btn>,
            ])}
        />
      </Card>
      {f && (
        <Modal sheet title="Карточка подписчика" close={() => pick('')}>
          <Unit sub={(f.source || 'Учебный канал') + ' · ' + stamp(f.syncedAt)}>{f.displayName}</Unit>
          <p>
            {f.months ?? 0} мес. · {f.purchases} покупок · {money(f.paidMinor || 0)}
          </p>
          <p>
            {f.vip ? 'VIP · ' : ''}
            {f.tags.join(' · ')}
          </p>
          <p>{f.note?.text}</p>
          <p>Доступно файлов · {f.fileIds?.length}</p>
          {can && (
            <>
              <Btn on={() => open('tags')}>Метки</Btn>
              <Btn on={() => open('note')}>Изменить заметку</Btn>
            </>
          )}
          <Btn on={() => open('task')}>Задача</Btn>
          <Btn cl="primary" on={() => go('inbox?chat=' + f.chatId)}>
            Открыть чат
          </Btn>
          {modal === 'task' ? (
            <TaskForm fanId={f.id} close={() => open('')} />
          ) : (
            modal && <FanEdit fan={f} note={modal === 'note'} close={() => open('')} />
          )}
        </Modal>
      )}
    </>
  )
}
export function Inbox() {
  const { a, shift, lead, me, cfg, account } = useApp(),
    [params, select] = useSearchParams()
  const list = useRead<D.Chat[]>(a + '/chats', lead || !!shift) || [],
    [filter, set] = useState(0),
    [sort, order] = useState(0),
    [q, search] = useState(''),
    [dialog, show] = useState(false),
    [queue, toggle] = useState(false),
    [profile, peek] = useState(false),
    [mini, hide] = useState(false)
  const cur = list.find((x) => x.chatId === params.get('chat') || x.fanId === params.get('fan')) || list[0]
  const rows = list
    .filter(
      (x) =>
        (x.displayName + x.contact!.tags.join()).toLowerCase().includes(q.toLowerCase()) &&
        [
          true,
          x.waiting,
          x.ownerId === me.id,
          x.contact!.vip,
          x.unread,
          !x.ownerId,
          x.ownerId === me.id && x.waiting,
          x.pending,
        ][filter],
    )
    .sort(
      (x, y) =>
        [
          Number(y.waiting) - Number(x.waiting) || x.lastAt!.localeCompare(y.lastAt!),
          y.contact!.paidMinor! - x.contact!.paidMinor!,
          x.displayName.localeCompare(y.displayName),
        ][sort],
    )
  function choose(c: D.Chat) {
    if (c) {
      select({ chat: c.chatId })
      toggle(false)
      peek(false)
    }
  }
  function next(n = 1) {
    choose(rows[(rows.indexOf(cur) + n + rows.length) % rows.length])
  }
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (cfg.aids[9] && e.altKey && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault()
        next(e.key === 'ArrowUp' ? -1 : 1)
      }
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  })
  if ((!lead && !shift) || (me.organization && account.channel !== 'training')) return <ChatShiftPrompt />
  if (!cur) return <Empty>Загрузка чатов…</Empty>
  const sortLabels = ['По ожиданию', 'По сумме', 'По имени']
  return (
    <div
      data-filter={filter}
      className={
        'inbox ' +
        (queue ? 'liston ' : '') +
        (profile ? 'profileon ' : '') +
        ((!cfg.aids[2] && !profile) || mini ? 'noprofile' : '')
      }
    >
      <aside className="queue">
        <div className="row between inhead">
          <div className="row">
            <h2>Входящие</h2>
            <span className="pill">{rows.length}</span>
          </div>
          <div className="row tight">
            <Btn cl="ib" icon="ListFilter" title="Фильтры и сортировка" on={() => show(true)} />
            <Btn cl="ib onlySm" title="Закрыть список" icon="X" on={() => toggle(false)} />
          </div>
        </div>
        <div className="searchwrap">
          <Search value={q} set={search} />
        </div>
        <Tabs
          cl="qfilters"
          items={['Все', 'Ждут ' + list.filter((x) => x.waiting).length, 'Мои', 'VIP']}
          value={filter}
          set={set}
        />
        {filter > 3 && (
          <Btn on={() => set(0)} icon="X">
            {filters[filter]}
          </Btn>
        )}
        <div className="convos">
          {rows.map((x) => (
            <Btn
              key={x.chatId}
              title={x.displayName}
              cl={'convo ' + (cur === x ? 'selected' : '')}
              on={() => choose(x)}
            >
              <Avatar title={x.displayName} src={x.contact!.avatar} size={39} />
              <div className="grow">
                <div className="row between">
                  <b>
                    {x.displayName}{' '}
                    {cfg.aids[1] && x.contact!.vip && <span className="pill purple">VIP</span>}
                  </b>
                  {cfg.aids[0] && <span className="sub">{money(x.contact!.paidMinor || 0)}</span>}
                </div>
                <div className="preview">{x.lastText}</div>
                <div className="row between meta">
                  <span>
                    {x.unread && <i className="dot" />}{' '}
                    {x.ownerId === me.id ? 'Вы' : x.ownerId ? name(x.ownerId) : 'Без оператора'}
                  </span>
                  <span className={x.waiting ? 'orangeText' : 'textok'}>
                    {x.pending ? 'Сверка' : x.waiting ? 'Ждёт ответа' : 'Отвечено'}
                  </span>
                </div>
              </div>
            </Btn>
          ))}
          {!rows.length && (
            <Empty
              reset={() => {
                set(0)
                search('')
              }}
            />
          )}
        </div>
        <div className="row between qfoot">
          <span className="sub">{sortLabels[sort]}</span>
          <Btn cl="link" disabled={!rows.length} on={() => next()}>
            Следующий
          </Btn>
        </div>
      </aside>
      <Conversation
        key={cur.chatId}
        chat={cur}
        queue={() => toggle(true)}
        profile={(on) => {
          peek(on)
          hide(!on)
        }}
      />
      {dialog && (
        <Modal title="Фильтры и сортировка" close={() => show(false)}>
          <select value={filter} onChange={(e) => set(+e.target.value)}>
            {filters.map((t, i) => (
              <option value={i} key={t}>
                {t}
              </option>
            ))}
          </select>
          <select value={sort} onChange={(e) => order(+e.target.value)}>
            {sortLabels.map((t, i) => (
              <option value={i} key={t}>
                {t}
              </option>
            ))}
          </select>
        </Modal>
      )}
    </div>
  )
}
function Conversation({
  chat: c,
  profile,
  queue,
}: {
  chat: D.Chat
  profile: (b: boolean) => void
  queue: () => void
}) {
  const { a, me, lead, shift, run, cfg, account, source } = useApp(),
    url = a + '/chats/' + c.chatId
  const recent = useRead<D.Entry[]>(url + '/messages?recent=1') || [],
    [archive, setArchive] = useState<D.Entry[]>(),
    [loadingPage, setLoadingPage] = useState(false),
    [reached, setReached] = useState(false),
    anchor = useRef<{ node: Element; top: number } | null>(null),
    messages = archive ?? recent,
    detached = !!archive && archive.at(-1)?.id !== recent.at(-1)?.id,
    draft = useRead<D.NoteText>(url + '/draft'),
    f = c.contact!,
    aid = cfg.aids
  const [tab, pick] = useState(0),
    [modal, open] = useState(''),
    [atEnd, setEnd] = useState(true),
    [tr, translate] = useState(false)
  const thread = useRef<HTMLDivElement>(null),
    composer = useComposer(me.id, url, draft)
  const mine = !!shift && c.shiftId === shift.id,
    close = () => open(''),
    v = c.assignmentVersion
  const value = composer.value.text,
    change = composer.change
  const send = () => composer.send(v)
  useEffect(() => {
    if (
      atEnd &&
      !detached &&
      c.unread &&
      messages.some((m) => m.seq === c.lastIncoming) &&
      document.visibilityState === 'visible'
    )
      void run(url + '/read', { seq: c.lastIncoming }).catch(warn)
  }, [atEnd, detached, c.unread, c.lastIncoming, messages.length])
  useLayoutEffect(() => {
    if (anchor.current !== null && thread.current) {
      const { node, top } = anchor.current
      if (node.isConnected) thread.current.scrollTop += node.getBoundingClientRect().top - top
      anchor.current = null
    } else if (atEnd && thread.current) thread.current.scrollTop = thread.current.scrollHeight
  }, [archive, messages.length, messages.at(-1)?.id, reached])
  function latest() {
    setArchive(undefined)
    setReached(false)
    setEnd(true)
  }
  async function loadPage(earlier: boolean) {
    if (loadingPage) return
    setLoadingPage(true)
    try {
      const cursor = earlier ? messages[0] : messages.at(-1)!
      const items = await request<D.Entry[]>(
        url + '/messages?recent=1&' + (earlier ? 'before=' : 'after=') + encodeURIComponent(cursor.id),
      )
      const el = thread.current
      if (!el) return
      const edge = earlier ? el.querySelector('article') : el.querySelector('article:last-of-type')
      if (edge) anchor.current = { node: edge, top: edge.getBoundingClientRect().top }
      // Only retain the three adjacent pages. The live query stays separate.
      setReached(earlier && items.length < 50)
      setEnd(false)
      setArchive(earlier ? [...items, ...messages].slice(0, 150) : [...messages, ...items].slice(-150))
    } catch (error) {
      warn(error)
    } finally {
      setLoadingPage(false)
    }
  }
  const targets = c.operators?.filter((o) => o.shiftId !== c.shiftId) ?? []
  const can = mine || lead
  return (
    <>
      <section
        className="conversation"
        data-chat={c.chatId}
        data-translated={tr}
        data-owner={c.shiftId || ''}
        data-wait={!!c.pending}
      >
        <div className="row threadhead">
          <Btn cl="ib onlySm" icon="Menu" title="Список чатов" on={queue} />
          <Avatar title={f.displayName} src={f.avatar} size={39} />
          <Unit sub={c.ownerId === me.id ? 'Вы' : c.ownerId ? name(c.ownerId) : 'Без оператора'}>
            {f.displayName} {aid[1] && f.vip && <span className="pill purple">VIP</span>}
          </Unit>
          <span className="grow" />
          {aid[6] && (
            <Btn
              cl={'ib translate ' + (tr ? 'active' : '')}
              icon="Languages"
              title="Перевести чат"
              on={() => translate(!tr)}
            />
          )}
          {can && (
            <Btn
              cl="minor give"
              icon="ArrowRightLeft"
              disabled={me.denied?.includes('transfer')}
              title="Передать чат"
              on={() => open('give')}
            >
              <span>Передать</span>
            </Btn>
          )}
          <Btn cl="ib panelopener" icon="PanelRight" title="Профиль подписчика" on={() => profile(true)} />
        </div>
        {c.handovers?.[0]?.to && c.handovers[0].note !== 'Чат принят' && (
          <div className="hint">Для команды · {c.handovers[0].note}</div>
        )}
        <div
          className="thread"
          ref={thread}
          onScroll={(e) => {
            const el = e.currentTarget
            setEnd(el.scrollHeight - el.scrollTop - el.clientHeight < 48)
          }}
          onLoadCapture={() => {
            if (atEnd && thread.current) thread.current.scrollTop = thread.current.scrollHeight
          }}
        >
          {messages.length >= 50 && !reached && (
            <Btn cl="link" disabled={loadingPage} on={() => loadPage(true)}>
              Ранние сообщения
            </Btn>
          )}
          <div className="day">{tr ? 'Перевод · демо' : 'Переписка · UTC'}</div>
          {messages.map((m) => (
            <article key={m.id} data-message={m.id}>
              <div className={'msg ' + (m.direction === 'out' || m.kind === 'offer' ? 'out' : '')}>
                {m.kind === 'offer' ? (
                  <div className="albummsg">
                    <div className="row">
                      {m.fileIds?.length} фото · {money(m.priceMinor!)} ·{' '}
                      {m.state === 'bought'
                        ? 'Куплено'
                        : m.state === 'cancelled'
                          ? 'Отменено'
                          : 'Предложено в демо'}
                    </div>
                    {m.state === 'offered' && (
                      <div className="row wrap">
                        {can && (
                          <Btn on={() => run(a + '/offers/' + m.offerId + '/cancel', {}, m.version)}>
                            Отменить
                          </Btn>
                        )}
                        {lead && !me.organization && (
                          <Btn
                            on={() =>
                              run(a + '/source/control', {
                                action: 'purchase',
                                offerId: m.offerId,
                                eventId: crypto.randomUUID(),
                              })
                            }
                          >
                            Покупка в демо
                          </Btn>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="bubble">
                      {tr
                        ? (m.translation ??
                          ((
                            {
                              'How was your trip to Italy?': 'Как прошла поездка в Италию?',
                              'So good! We shot this at sunset in Amalfi ☀️':
                                'Отлично! Снимали на закате в Амальфи ☀️',
                              'Love these! Any behind the scenes?': 'Очень нравится! Есть что-то со съёмок?',
                            } as Record<string, string>
                          )[m.text || ''] ||
                            m.text))
                        : m.text}
                    </div>
                  </>
                )}
                <time title={'Получено ' + stamp(m.receivedAt)}>{stamp(m.at).slice(11)}</time>
              </div>
              {m.imageId && (
                <div className="msg out">
                  <div className="albummsg">
                    <img src={api + a + '/files/' + m.imageId} alt="Альбом" />
                    <div className="row between">
                      <Unit
                        sub={(m.fileIds?.length ? m.fileIds.length + ' фото · ' : '') + stamp(m.at).slice(11)}
                      >
                        {m.albumName || 'Альбом'}
                      </Unit>
                      <span className={'pill ' + (m.state === 'bought' ? 'green' : 'purple')}>
                        {m.priceMinor
                          ? (m.state === 'bought' ? 'Куплено' : 'Отправлено') + ' · ' + money(m.priceMinor)
                          : 'Демо'}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </article>
          ))}
          {detached && (
            <div className="row wrap">
              <Btn cl="link" disabled={loadingPage} on={() => loadPage(false)}>
                Следующие сообщения
              </Btn>
              <Btn cl="link" disabled={loadingPage} on={latest}>
                К последним сообщениям
              </Btn>
            </div>
          )}
        </div>
        <div className="comppad">
          {c.blockedText && (
            <details className="hint">
              <summary>Заблокированная отправка · личное</summary>
              <p>{c.blockedText}</p>
            </details>
          )}
          {c.pending && (
            <div className="row between">
              <span>
                {c.pending.state === 'queued'
                  ? me.organization
                    ? 'Передаём в учебный канал'
                    : 'Передаём в демо'
                  : 'Результат неизвестен · вызовов ' + c.pending.calls}
              </span>
              <Btn on={() => run(a + '/commands/' + c.pending!.commandId + '/reconcile')}>Сверить</Btn>
            </div>
          )}
          {composer.recovery && (
            <div className="hint warning" role="alert">
              {composer.unknown ? 'Нет подтверждения · ' : 'Не отправлено · '}
              {composer.recovery}
              {composer.unknown ? (
                <Btn on={composer.reconcile}>Проверить отправку</Btn>
              ) : (
                <Btn
                  on={() => {
                    change(composer.recovery + (value ? '\n' + value : ''))
                    composer.recovery = undefined
                  }}
                >
                  Вернуть в поле
                </Btn>
              )}
            </div>
          )}
          {!mine && composer.dirty && (
            <div role="alert" className="hint">
              Личный черновик не сохранён · {value}
            </div>
          )}
          {!mine && lead ? (
            <>
              <div className="route">
                {account.name} · для {f.displayName}
                {c.ownerId ? ' · оператор ' + name(c.ownerId) : ''}
              </div>
              <div className="composer">
                <textarea
                  id="message"
                  rows={2}
                  aria-label="Доступ к отправке"
                  disabled
                  placeholder={
                    !shift
                      ? 'Чтобы ответить, начните смену'
                      : c.shiftId
                        ? 'Ответ доступен ответственному оператору'
                        : 'Чтобы ответить, возьмите чат'
                  }
                />
                <div className="row comptools">
                  <Btn
                    cl="ib"
                    icon="Images"
                    title="Открыть медиа"
                    on={() => {
                      profile(true)
                      pick(1)
                    }}
                  />
                  <Btn cl="ib" icon="CalendarPlus" title="Напоминание" on={() => open('task')} />
                  <span className="grow" />
                  {!shift ? (
                    <Start />
                  ) : !c.shiftId ? (
                    <Btn
                      disabled={me.denied?.includes('claim')}
                      cl="primary"
                      on={() => run(url + '/claim', {}, v)}
                    >
                      Взять чат
                    </Btn>
                  ) : (
                    <Btn on={() => open('task')}>Создать задачу</Btn>
                  )}
                </div>
              </div>
            </>
          ) : !shift ? (
            <Start />
          ) : !c.shiftId ? (
            <Btn disabled={me.denied?.includes('claim')} cl="primary" on={() => run(url + '/claim', {}, v)}>
              Взять чат
            </Btn>
          ) : !mine ? (
            <Btn on={() => open('task')}>Создать задачу</Btn>
          ) : (
            <>
              <div className="route">
                {account.name} · для {f.displayName} · {me.organization ? 'Учебный канал' : 'демо'}{' '}
                {composer.dirty && !composer.error ? '· сохраняется…' : ''}
              </div>
              {composer.error && (
                <div className="row hint warning" role="alert">
                  Черновик не сохранён <Btn on={composer.retry}>Повторить</Btn>
                </div>
              )}
              <div className="composer">
                <textarea
                  id="message"
                  placeholder="Написать сообщение…"
                  value={value}
                  disabled={!draft || me.denied?.includes('saveDraft')}
                  rows={2}
                  maxLength={4000}
                  onChange={(e) => change(e.target.value)}
                />
                <div className="row comptools">
                  <Btn
                    cl="ib"
                    icon="Images"
                    title="Добавить медиа"
                    on={() => {
                      profile(true)
                      pick(1)
                    }}
                  />
                  {aid[7] && <Btn cl="ib" icon="Zap" title="Шаблоны" on={() => open('templates')} />}
                  {aid[8] && (
                    <Btn cl="ib" icon="Sparkles" title="ИИ-подсказки · демо" on={() => open('ai')} />
                  )}
                  <Btn cl="ib" icon="CalendarPlus" title="Напоминание" on={() => open('task')} />
                  <span className="grow" />
                  <Btn
                    cl="primary send"
                    icon="SendHorizontal"
                    title={me.organization ? 'Отправить в учебный канал' : 'Отправить в демо'}
                    disabled={
                      me.denied?.includes('send') ||
                      composer.sending ||
                      !!composer.unknown ||
                      composer.error ||
                      !!c.pending ||
                      !value.trim() ||
                      source?.state !== 'online'
                    }
                    on={send}
                  >
                    <span>Отправить</span>
                  </Btn>
                </div>
              </div>
            </>
          )}
        </div>
      </section>
      <aside className="inspector">
        <div className="row profilehead">
          <Tabs items={['Профиль', 'Медиа', 'История']} cl="under" value={tab} set={pick} />
          <Btn cl="ib sm" icon="X" title="Скрыть профиль" on={() => profile(false)} />
        </div>
        <div className="bio">
          {tab === 0 && (
            <>
              {aid[3] && (
                <div className="bioblock">
                  <div className="row between">
                    <span className="sub">Всего потратил</span>
                    <span className={'pill ' + (f.active ? 'green' : 'orange')}>
                      {f.active ? 'Подписан' : 'Нет подписки'}
                    </span>
                  </div>
                  <strong className="spent">{money(f.paidMinor || 0)}</strong>
                  <div className="row between figs">
                    <Unit sub="Покупки">{f.purchases}</Unit>
                    <Unit sub="Ср. чек">
                      {f.purchases ? money(Math.round(f.paidMinor! / f.purchases)) : '—'}
                    </Unit>
                    <Unit sub="Вместе">{f.months} мес.</Unit>
                  </div>
                </div>
              )}
              <div className="bioblock">
                <div className="row between">
                  <b>Метки</b>
                  {can && <Btn cl="ib sm" title="Настроить метки" icon="Plus" on={() => open('tags')} />}
                </div>
                <div className="row wrap tight">
                  {f.vip && <span className="pill purple">VIP</span>}
                  {f.tags.map((t) => (
                    <span className="pill" key={t}>
                      {t}
                    </span>
                  ))}
                </div>
              </div>
              {aid[4] && (
                <div className="bioblock">
                  <div className="row between">
                    <b>Заметки</b>
                    {can && (
                      <Btn cl="ib sm" title="Редактировать заметку" icon="PenLine" on={() => open('note')} />
                    )}
                  </div>
                  <textarea readOnly value={f.note?.text} placeholder="Заметка для команды" rows={3} />
                </div>
              )}
            </>
          )}
          {(tab === 1 || (tab === 0 && aid[5])) && <Picker chat={c} tab={tab} />}
          {tab === 2 && (
            <div className="bioblock vert">
              <Unit sub={f.fileIds?.join(', ')}>Купленные файлы</Unit>
              {c.handovers?.map((h, i) => (
                <Unit key={i} sub={stamp(h.at) + ' · ' + name(h.actor)}>
                  {h.note}
                </Unit>
              ))}
            </div>
          )}
        </div>
      </aside>
      {modal === 'give' && (
        <Modal
          title="Передать чат"
          close={close}
          save={targets.length ? 'Передать' : ''}
          release={!!c.shiftId}
          submit={async (form) => {
            await composer.flush()
            const note = field(form, 'title'),
              shiftId = form.has('release') ? '' : field(form, 'shift')
            return shiftId
              ? run(url + '/transfer', { shiftId, note, reason: note }, v)
              : run(url + '/release', { reason: note }, v)
          }}
        >
          <div className="row">
            <Avatar title={f.displayName} src={f.avatar} size={36} />
            <Unit sub={account.name}>
              {f.displayName}
              {f.vip && <span className="pill purple">VIP</span>}
            </Unit>
          </div>
          {targets.length > 0 && (
            <Field title="Кому передать">
              <select name="shift">
                {targets.map((o) => (
                  <option key={o.shiftId} value={o.shiftId}>
                    {o.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field title="Внутренняя заметка">
            <textarea
              name="title"
              rows={3}
              maxLength={4000}
              required
              aria-label="Заметка для команды"
              placeholder="Что обещали подписчику?"
            />
          </Field>
          <span className="sub">Заметка доступна только команде. Черновики остаются у их авторов.</span>
          {!targets.length && !c.shiftId && <span className="hint">Нет открытых смен для передачи</span>}
        </Modal>
      )}
      {modal === 'ai' && (
        <Modal title="ИИ-подсказки · демо" close={close}>
          <p className="hint">Локальный пример. Перед отправкой измените текст.</p>
          {['Спасибо за вопрос! Я уточню и вернусь к вам.', 'Привет! Что именно вас интересует?'].map((t) => (
            <Btn
              key={t}
              on={() => {
                change(value + t)
                close()
              }}
            >
              {t}
            </Btn>
          ))}
        </Modal>
      )}
      {modal === 'templates' && (
        <Modal title="Шаблоны · демо" close={close}>
          <Templates
            insert={(t) => {
              change(value + t)
              close()
            }}
          />
        </Modal>
      )}
      {modal === 'task' && <TaskForm fanId={f.id} close={close} />}
      {['tags', 'note'].includes(modal) && <FanEdit fan={f} note={modal === 'note'} close={close} />}
    </>
  )
}
