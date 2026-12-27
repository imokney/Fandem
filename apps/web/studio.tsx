import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type * as D from '../../packages/contracts/types'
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
  Empty,
  Search,
  Tabs,
  field,
  dateField,
  dt,
  stamp,
  money,
  I,
  Toggle,
  Table,
  warn,
} from './ui'
const price = (f: FormData, k: string) => Math.round(Number(field(f, k)) * 100)
const states: Record<string, string> = {
  draft: 'Черновик',
  review: 'На проверке',
  approved: 'Согласовано · без публикации',
  scheduled: 'В расписании',
  published: 'Опубликовано в демо',
  returned: 'На доработке',
  completed: 'Выполнено в демо',
  cancelled: 'Отменено',
  needsReview: 'Требует проверки',
}
const segments = { active: 'Все активные', vip: 'VIP', noPurchase: 'Без покупок' }
function Photo({ file, cl = 'thumb' }: { file?: string; cl?: string }) {
  const { a, me } = useApp()
  return file ? (
    <img
      alt=""
      className={cl}
      src={api + a + '/files/' + file + (me.organization && cl ? '?preview=1' : '')}
    />
  ) : null
}
export function Vault() {
  const { a, lead, me, run, go } = useApp(),
    list = useRead<D.Album[]>(a + '/albums') || [],
    [tab, pick] = useState(0),
    [q, search] = useState(''),
    [edit, set] = useState<D.Album | null>()
  const rows = list.filter((x) => (!tab || x.favorite) && x.name.toLowerCase().includes(q.toLowerCase())),
    can = lead || me.role === 'content'
  return (
    <>
      <Head title="Медиатека">
        {can ? (
          <Btn
            disabled={me.denied?.includes('createAlbum') || me.denied?.includes('upload')}
            cl="primary"
            icon="Plus"
            on={() => set(null)}
          >
            Новый альбом
          </Btn>
        ) : (
          me.role === 'operator' && <Btn on={() => go('inbox')}>К чатам</Btn>
        )}
      </Head>
      <div className="row between wrap">
        <Tabs items={['Все альбомы', 'Избранное']} value={tab} set={pick} />
        <Search value={q} set={search} />
      </div>
      <div className="vaultgrid">
        {rows.map((x) => (
          <article key={x.id} className="card albumcard">
            <Btn cl="albumphoto" title={'Открыть ' + x.name} on={() => set(x)}>
              <Photo file={x.coverId} cl="" />
              <span>
                <I k="Images" n={15} />
                {x.fileIds.length}
              </span>
            </Btn>
            <Btn
              cl={'ib star ' + (x.favorite ? 'lit' : '')}
              icon="Star"
              title="В избранное"
              on={() =>
                run(a + '/albums/' + x.id + '/favorite', { enabled: !x.favorite }, x.favoriteVersion, 'PUT')
              }
            />
            <div className="row between albuminfo">
              <Unit sub={x.fileIds.length + ' фото · от ' + money(x.minMinor)}>{x.name}</Unit>
              <b>{money(x.priceMinor)}</b>
            </div>
          </article>
        ))}
      </div>
      {!rows.length && (
        <Empty
          reset={() => {
            pick(0)
            search('')
          }}
        />
      )}
      {edit !== undefined && <AlbumForm x={edit} can={can} close={() => set(undefined)} />}
    </>
  )
}
function AlbumForm({ x, can, close }: { x: D.Album | null; can: boolean; close: () => void }) {
  const { a, run } = useApp(),
    [files, set] = useState(x?.fileIds || []),
    [cover, select] = useState(x?.coverId),
    [busy, wait] = useState(false),
    [error, fail] = useState('')
  async function upload(batch: File[]) {
    if (batch.length > 10) {
      fail('До 10 фото за раз')
      return
    }
    wait(true)
    fail('')
    for (const file of batch) {
      try {
        const data = new FormData()
        data.append('file', file)
        const r = (await run(a + '/files', data)) as D.MediaFile
        set((old) => [...old, r.id])
        select((v) => v || r.id)
      } catch (e) {
        fail(file.name + ' · ' + (e as Error).message)
      }
    }
    wait(false)
  }
  return (
    <Modal
      title={x?.name || 'Новый альбом'}
      close={close}
      submit={
        can
          ? async (f) => {
              if (busy || !files.length) throw Error('Дождитесь загрузки фотографий')
              await run(
                a + '/albums' + (x ? '/' + x.id : ''),
                {
                  name: field(f, 'title'),
                  priceMinor: price(f, 'cost'),
                  minMinor: price(f, 'min'),
                  fileIds: files,
                  coverId: cover,
                },
                x?.version,
                x ? 'PUT' : 'POST',
              )
            }
          : undefined
      }
    >
      {can && (
        <>
          <Field title="Название" value={x?.name} />
          <div className="row split">
            <Field title="Цена, $" k="cost" type="number" value={(x?.priceMinor || 2500) / 100} />
            <Field title="Минимум, $" type="number" k="min" value={(x?.minMinor || 2000) / 100} />
          </div>
          <input
            type="file"
            aria-label="Загрузить изображения"
            multiple
            disabled={busy}
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => void upload(Array.from(e.target.files || []))}
          />
          <span className="sub">{busy ? 'Загрузка…' : 'Выберите фотографию для обложки'}</span>
          {error && <p role="alert">{error}</p>}
        </>
      )}
      <div className="row wrap">
        {files.map((i) => (
          <div key={i}>
            <Btn title={i} disabled={!can} cl={i === cover ? 'primary' : 'minor'} on={() => select(i)}>
              <Photo file={i} />
            </Btn>
            {can && (
              <Btn
                cl="ib sm"
                icon="X"
                title={'Убрать фото ' + (files.indexOf(i) + 1)}
                on={() => {
                  const rest = files.filter((id) => id !== i)
                  set(rest)
                  if (cover === i) select(rest[0])
                }}
              />
            )}
          </div>
        ))}
      </div>
    </Modal>
  )
}
export function Picker({ chat, tab }: { chat: D.Chat; tab: number }) {
  const { a, shift } = useApp(),
    albums = useRead<D.Album[]>(a + '/albums') || [],
    [m, select] = useState<D.Album>(),
    [only, set] = useState(false)
  return (
    <div className="bioblock">
      <div className="row between">
        <b>Медиатека</b>
        {tab === 1 && <Toggle title="Только новые" on={only} set={() => set(!only)} />}
      </div>
      <div className="tiles">
        {albums.slice(0, tab ? undefined : 4).map((x) => {
          const count = x.fileIds.filter((i) => chat.contact?.fileIds?.includes(i)).length
          if (only && count) return null
          return (
            <Btn cl="tile" key={x.id} title={x.name} on={() => select(x)}>
              <div className="cover">
                <Photo file={x.coverId} cl="" />
                <span className={'pill ' + (count === x.fileIds.length ? 'green' : count ? 'orange' : '')}>
                  {count === x.fileIds.length ? 'Куплено' : count ? count + ' повтора' : 'Новое'}
                </span>
              </div>
              <div className="row between">
                <b>{x.name}</b>
                <span className="sub">{money(x.priceMinor)}</span>
              </div>
            </Btn>
          )
        })}
      </div>
      {m &&
        (shift && shift.id === chat.shiftId ? (
          <Offer chat={chat} x={m} close={() => select(undefined)} />
        ) : (
          <Modal title={m.name} close={() => select(undefined)}>
            Для предложения начните смену и возьмите чат.
          </Modal>
        ))}
    </div>
  )
}
function Offer({ chat, x, close }: { chat: D.Chat; x: D.Album; close: () => void }) {
  const { a, account, run, me } = useApp(),
    url = a + '/chats/' + chat.chatId + '/offers',
    [cost, set] = useState(String(x.priceMinor / 100)),
    [repeat, toggle] = useState(false),
    [view, preview] = useState<D.OfferView>(),
    [error, fail] = useState('')
  const [review, move] = useState(false),
    excluded = x.fileIds.filter((i) => chat.contact?.fileIds?.includes(i)).length
  if (!review)
    return (
      <Modal
        title={x.name}
        close={close}
        foot={
          <>
            <Btn on={close}>Закрыть</Btn>
            <Btn cl="primary" disabled={excluded === x.fileIds.length} on={() => move(true)}>
              Добавить {x.fileIds.length - excluded} фото
            </Btn>
          </>
        }
      >
        <Photo file={x.coverId} cl="bigphoto" />
        <div className="row between">
          <Unit sub={x.fileIds.length + ' фото · ' + money(x.priceMinor)}>{chat.displayName}</Unit>
          {excluded > 0 && <span className="pill orange">{excluded} повтора</span>}
        </div>
        {excluded > 0 && (
          <div className="row hint warning">
            <I k="Info" />
            <span>
              {excluded} из {x.fileIds.length} фото уже куплены в составе другого альбома. Исключим их из
              отправки.
            </span>
          </div>
        )}
      </Modal>
    )
  async function calc() {
    const r = (await run(url + '/preview', {
      albumId: x.id,
      priceMinor: Math.round(+cost * 100),
      allowRepeat: repeat,
    })) as D.OfferView
    preview(r)
    fail('')
  }
  return (
    <Modal
      title={x.name}
      close={close}
      foot={
        <>
          <Btn on={close}>Отмена</Btn>
          {view ? (
            <Btn
              cl="primary"
              disabled={!view.valid}
              on={async () => {
                try {
                  await run(
                    url,
                    { previewId: view.previewId, fileIds: view.fileIds, priceMinor: view.priceMinor },
                    chat.assignmentVersion,
                  )
                  close()
                } catch (e) {
                  preview(undefined)
                  fail((e as Error).message)
                }
              }}
            >
              {me.organization ? 'Подтвердить в учебном канале' : 'Подтвердить в демо'}
            </Btn>
          ) : (
            <Btn cl="primary" on={calc}>
              Проверить состав
            </Btn>
          )}
        </>
      }
    >
      <div className="row between">
        <Unit sub={x.fileIds.length + ' фото · минимум ' + money(x.minMinor)}>
          {account.name} → {chat.displayName}
        </Unit>
        <span className="pill orange">
          {x.fileIds.filter((i) => chat.contact?.fileIds?.includes(i)).length} повтора
        </span>
      </div>
      <p className="hint warning">
        Ранее куплено · {x.fileIds.filter((i) => chat.contact?.fileIds?.includes(i)).length}. Эти файлы
        исключены.
      </p>
      <Field title="Цена, $">
        <input
          type="number"
          step=".01"
          value={cost}
          onChange={(e) => {
            set(e.target.value)
            preview(undefined)
          }}
        />
      </Field>
      <Toggle
        title="Включить ранее предложенные"
        on={repeat}
        set={() => {
          toggle(!repeat)
          preview(undefined)
        }}
      />
      {view && (
        <>
          <p>
            Новых файлов · {view.fileIds.length} · исключено {view.excludedCount} · ранее предложено{' '}
            {view.repeated?.length}
          </p>
          <p>{view.fileIds.join(', ')}</p>
          <b>
            {money(view.priceMinor)} · {view.recipient}
          </b>
          {!view.valid && <p className="hint warning">Нет новых файлов или цена ниже минимума</p>}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </Modal>
  )
}
export function Planning({ mass = false }: { mass?: boolean }) {
  const { a, me, lead, go } = useApp(),
    albums = useRead<D.Album[]>(a + '/albums') || [],
    posts = useRead<D.Post[]>(a + '/posts', !mass) || [],
    campaigns = useRead<D.Campaign[]>(a + '/campaigns', me.role !== 'model') || []
  const [editing, edit] = useState<D.Post | D.Campaign | null>(),
    [copy, duplicate] = useState(false),
    [tab, set] = useState(0),
    [query, update] = useSearchParams()
  const day = query.get('date') || dt(0).slice(0, 10),
    date = new Date(day + 'T00:00:00Z')
  const offset = (n: number) => new Date(date.getTime() + n * 86400000).toISOString().slice(0, 10)
  const days = Array.from({ length: 7 }, (_, i) => offset(i - ((date.getUTCDay() + 6) % 7)))
  const list = [...posts, ...campaigns].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)),
    can = lead || me.role === 'content'
  const rows = mass
    ? campaigns
    : list.filter(
        (x) =>
          [
            x.scheduledAt.startsWith(day),
            x.state === 'review',
            !['published', 'completed', 'cancelled'].includes(x.state),
            days.includes(x.scheduledAt.slice(0, 10)),
          ][tab],
      )
  const cover = (x: D.Post | D.Campaign) => albums.find((m) => m.id === x.albumId)
  function open(x: D.Post | D.Campaign | null) {
    if (x && 'segment' in x && !mass) {
      go('campaigns')
      return
    }
    edit(x)
    duplicate(false)
  }
  return (
    <>
      <Head title={mass ? 'Рассылки' : 'Календарь'}>
        {can && (
          <Btn cl="primary" icon="Plus" on={() => open(null)}>
            {mass ? 'Новая рассылка' : 'Публикация'}
          </Btn>
        )}
      </Head>
      <Card>
        {!mass && (
          <>
            <div className="row between toolbar wrap calendar-tools">
              <Tabs items={['По дням', 'На согласовании', 'План', 'Неделя']} value={tab} set={set} />
              <Btn
                on={() => {
                  update({})
                  set(0)
                }}
              >
                Сегодня
              </Btn>
            </div>
            {(tab === 0 || tab === 3) && (
              <div className="weekwrap">
                <div className="row between">
                  <Btn
                    cl="ib"
                    title="Предыдущая неделя"
                    icon="ChevronLeft"
                    on={() => update({ date: offset(-7) })}
                  />
                  <b>
                    {days[0]} – {days[6]}
                  </b>
                  <Btn
                    cl="ib"
                    title="Следующая неделя"
                    icon="ChevronRight"
                    on={() => update({ date: offset(7) })}
                  />
                </div>
                <div className="week" data-week={days[0]} data-day={day}>
                  {days.map((x, i) => (
                    <Btn
                      key={x}
                      cl={'dateBtn ' + (day === x ? 'chosen' : '')}
                      on={() => {
                        update({ date: x })
                        set(0)
                      }}
                    >
                      <span>{['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'][i]}</span>
                      <b>{+x.slice(-2)}</b>
                      <div className="dots">
                        {list
                          .filter((t) => t.scheduledAt.startsWith(x))
                          .map((t) => (
                            <i key={t.id} className="d1" />
                          ))}
                      </div>
                    </Btn>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
        {rows.map((x) => (
          <Btn key={x.id} cl="postrow" on={() => open(x)}>
            <div className="datecol">
              <b>{x.scheduledAt.slice(11, 16)}</b>
              <span className="sub">{x.scheduledAt.slice(5, 10)}</span>
            </div>
            <Photo file={cover(x)?.coverId} cl="bigthumb" />
            <Unit
              sub={('segment' in x ? 'Рассылка' : 'Публикация') + ' · ' + (cover(x)?.name || 'Без альбома')}
            >
              {x.text}
            </Unit>
            <span className="grow" />
            <span
              className={
                'pill ' + (x.state === 'review' ? 'orange' : x.state === 'published' ? 'green' : 'purple')
              }
            >
              {states[x.state]}
            </span>
            <I k="ChevronRight" />
          </Btn>
        ))}
        {!rows.length && <Empty>Записей нет</Empty>}
      </Card>
      {!mass && (
        <Card title="Ближайшие материалы">
          <div className="strip">
            {list
              .filter((x) => !['published', 'completed', 'cancelled'].includes(x.state))
              .slice(0, 5)
              .map((x) => (
                <Btn cl="striptile" key={x.id} on={() => open(x)}>
                  <Photo file={cover(x)?.coverId} cl="" />
                  <Unit sub={stamp(x.scheduledAt).slice(5)}>{x.text}</Unit>
                </Btn>
              ))}
          </div>
        </Card>
      )}
      {editing !== undefined && (
        <PlanForm
          key={String(copy) + editing?.version}
          latest={posts.find((p) => p.id === editing?.id)}
          refresh={edit}
          original={editing}
          copy={copy}
          duplicate={() => duplicate(true)}
          close={() => {
            edit(undefined)
            if (!mass) set(2)
          }}
          mass={mass}
          albums={albums}
        />
      )}
    </>
  )
}
function PlanForm({
  latest,
  refresh,
  original: x,
  copy,
  duplicate,
  close,
  mass,
  albums,
}: {
  latest?: D.Post
  refresh: (x: D.Post) => void
  original: D.Post | D.Campaign | null
  copy: boolean
  duplicate: () => void
  close: () => void
  mass: boolean
  albums: D.Album[]
}) {
  const { a, me, run, account } = useApp(),
    [preview, set] = useState<D.Audience>(),
    [review, decide] = useState(false)
  const [photo, enlarge] = useState(''),
    [loaded, mark] = useState<string[]>([]),
    [broken, fail] = useState(false)
  const cur = copy ? null : x,
    post = cur && !('segment' in cur) ? cur : undefined,
    album = albums.find((m) => m.id === post?.albumId && m.version === post?.albumVersion),
    files = post?.fileIds ?? album?.fileIds ?? [],
    stale = !!post && latest?.version !== post.version,
    unavailable =
      stale ||
      !files.length ||
      broken ||
      (post?.state !== 'published' && (!album || JSON.stringify(album.fileIds) !== JSON.stringify(files))),
    path = a + (mass ? '/campaigns' : '/posts') + (cur ? '/' + cur.id : ''),
    can = me.role !== 'model',
    editable = can && !stale && (!cur || !['completed', 'published'].includes(cur.state))
  const cmd = async (s: string, b: object = {}) => {
    await run(path + '/' + s, b, cur!.version)
    close()
  }
  return (
    <Modal
      title={(mass ? 'Рассылка' : 'Публикация') + (cur ? ' · v' + cur.revision : '')}
      close={close}
      submit={
        editable
          ? async (f) => {
              const m = albums.find((m) => m.id === field(f, 'album'))
              await run(
                path,
                {
                  text: field(f, 'title'),
                  scheduledAt: dateField(f),
                  albumId: m?.id,
                  albumVersion: m?.version,
                  segment: mass ? field(f, 'segment') : undefined,
                },
                cur?.version,
                cur ? 'PUT' : 'POST',
              )
            }
          : undefined
      }
      save={cur ? 'Сохранить новую версию' : 'Сохранить черновик'}
    >
      {editable ? (
        <>
          <Field title="Текст" type="area" value={x?.text} />
          <Field
            title="Дата и время · UTC"
            k="at"
            type="datetime-local"
            value={x?.scheduledAt.slice(0, 16) || dt(10)}
          />
          <Field title="Альбом">
            <select name="album" defaultValue={x?.albumId}>
              {mass && <option value="">Без альбома</option>}
              {albums.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </Field>
          {mass && (
            <Field title="Сегмент">
              <select name="segment" defaultValue={x && 'segment' in x ? x.segment : 'active'}>
                {Object.entries(segments).map(([k, t]) => (
                  <option key={k} value={k}>
                    {t}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </>
      ) : (
        <Unit sub={stamp(x?.scheduledAt) + ' UTC'}>{x?.text}</Unit>
      )}
      {cur && (
        <>
          <Unit sub={'Действия относятся к сохранённой редакции'}>{states[cur.state]}</Unit>
          {'segment' in cur ? (
            <>
              {cur.state === 'draft' && (
                <Btn on={async () => set((await run(path + '/preview', {}, cur.version)) as D.Audience)}>
                  Проверить аудиторию
                </Btn>
              )}
              {preview && (
                <>
                  <p>
                    Получателей {preview.eligible} · исключено {preview.excluded}
                  </p>
                  {preview.reasons.map((x) => (
                    <span key={x.reason}>
                      {x.reason} · {x.count}
                    </span>
                  ))}
                  <Btn
                    disabled={
                      !!me.organization &&
                      (account.channel !== 'training' || me.denied?.includes('scheduleCampaign'))
                    }
                    on={() => cmd('schedule', { previewId: preview.previewId })}
                  >
                    {!me.organization
                      ? 'Запланировать в демо'
                      : account.channel === 'training'
                        ? 'В учебное расписание'
                        : 'Канал не подключён'}
                  </Btn>
                </>
              )}
              {cur.eligible !== undefined && (
                <p>
                  Запланировано {cur.eligible} · исключено {cur.excluded} · выполнено {cur.executed || 0} ·
                  пропущено при запуске {cur.skipped || 0}
                </p>
              )}
              {['draft', 'scheduled'].includes(cur.state) && (
                <Btn on={() => cmd('cancel')}>Отменить рассылку</Btn>
              )}
            </>
          ) : (
            <>
              {stale ? (
                <div className="hint warning" role="alert">
                  {latest?.feedback || 'Редакция изменилась. Обновите публикацию.'}
                  {latest && <Btn on={() => refresh(latest)}>Обновить публикацию</Btn>}
                </div>
              ) : (
                <>
                  <b>
                    {cur.albumName ?? album?.name ?? 'Альбом'} · v{cur.albumVersion} · фото {files.length}
                  </b>
                  {unavailable && (
                    <div className="hint warning" role="alert">
                      Вложения этой редакции недоступны. Обновите публикацию.
                    </div>
                  )}
                  <div className="review-grid">
                    {files.map((id, i) => (
                      <Btn key={id} title={'Открыть фото ' + (i + 1)} on={() => enlarge(id)}>
                        <img
                          alt={'Фото ' + (i + 1)}
                          src={api + a + '/files/' + id}
                          onError={() => fail(true)}
                          onLoad={() => mark((old) => (old.includes(id) ? old : [...old, id]))}
                        />
                      </Btn>
                    ))}
                  </div>
                  {photo && (
                    <Modal
                      title={'Фото ' + (files.indexOf(photo) + 1) + ' из ' + files.length}
                      close={() => enlarge('')}
                    >
                      <Photo file={photo} cl="review-photo" />
                    </Modal>
                  )}
                </>
              )}
              {cur.feedback && <p>{cur.feedback}</p>}
              {cur.history?.map((h) => (
                <small key={h}>{h}</small>
              ))}
              {can && !unavailable && ['draft', 'returned', 'needsReview'].includes(cur.state) && (
                <Btn on={() => cmd('submit', { revision: cur.revision })}>На согласование</Btn>
              )}
              {!unavailable && cur.state === 'review' && me.role !== 'content' && (
                <div className="row wrap">
                  <Btn
                    disabled={me.denied?.includes('reviewPost') || loaded.length !== files.length}
                    cl="primary"
                    on={() => cmd('review', { revision: cur.revision, decision: 'approve' })}
                  >
                    {me.organization && account.channel !== 'training'
                      ? 'Утвердить без публикации'
                      : 'Утвердить'}
                  </Btn>
                  <Btn on={() => decide(true)}>Вернуть</Btn>
                </div>
              )}
              {review && !unavailable && (
                <Modal
                  title="Вернуть на доработку"
                  close={() => decide(false)}
                  submit={(f) =>
                    cmd('review', { revision: cur.revision, decision: 'return', comment: field(f, 'title') })
                  }
                >
                  <Field title="Комментарий" />
                </Modal>
              )}
            </>
          )}
          {can && (
            <Btn icon="Copy" on={duplicate}>
              Создать копию
            </Btn>
          )}
        </>
      )}
    </Modal>
  )
}
const triggers = ['newSubscription', 'waiting15m', 'firstPurchase'],
  names = ['Новая подписка', 'Ожидание от 15 минут', 'Первая покупка'],
  actions = ['draft', 'reminder', 'tag']
export function Rules() {
  const { account, me } = useApp()
  const { a, run } = useApp(),
    path = a + '/rules',
    rules = useRead<D.Rule[]>(path) || [],
    history = useRead<D.Execution[]>(a + '/executions') || [],
    [x, edit] = useState<D.Rule | null>(),
    [preview, set] = useState('')
  function save(t: number, value: string, enabled: boolean, test = false) {
    return run(
      path + (test ? '/test' : x ? '/' + x.id : ''),
      { trigger: triggers[t], action: actions[t], value, enabled },
      test ? undefined : x?.version,
      !test && x ? 'PUT' : 'POST',
    )
  }
  return (
    <>
      <Head
        title="Автоматизации"
        note={me.organization && account.channel !== 'training' ? 'Источник не подключён' : undefined}
      >
        <Btn
          disabled={
            !!me.organization && (account.channel !== 'training' || me.denied?.includes('createRule'))
          }
          icon="Plus"
          cl="primary"
          on={() => {
            edit(null)
            set('')
          }}
        >
          Новое правило
        </Btn>
      </Head>
      <Card>
        {rules.map(({ id, version, ...r }) => (
          <div key={id} className="row summaryrow">
            <I k="Workflow" />
            <Btn
              cl="grow choice"
              on={() => {
                edit({ id, version, ...r })
                set('')
              }}
            >
              <Unit sub={r.value}>{names[triggers.indexOf(r.trigger)]}</Unit>
            </Btn>
            <Toggle
              title="Активно"
              on={r.enabled}
              set={() => {
                void run(path + '/' + id, { ...r, enabled: !r.enabled }, version, 'PUT').catch(warn)
              }}
            />
          </div>
        ))}
        {!rules.length && <Empty>Нет активных правил</Empty>}
      </Card>
      <Card title="История запусков">
        <Table
          cols={['Дата', 'Действие', 'Результат', 'Версия']}
          rows={history.map((x) => [stamp(x.at), x.reason, x.result, x.revision])}
        />
      </Card>
      {x !== undefined && (
        <Modal
          title="Правило"
          close={() => edit(undefined)}
          submit={(f) => save(+field(f, 'trigger'), field(f, 'title'), f.has('on'))}
        >
          <select name="trigger" defaultValue={x ? triggers.indexOf(x.trigger) : 0}>
            {names.map((t, i) => (
              <option key={t} value={i}>
                {t} → {['Приветствие', 'Задача', 'Метка'][i]}
              </option>
            ))}
          </select>
          <Field title="Текст или метка" value={x?.value} />
          <label>
            <input type="checkbox" name="on" defaultChecked={x?.enabled ?? true} /> Включено
          </label>
          <button
            type="button"
            className="minor"
            onClick={async (e) => {
              const f = new FormData(e.currentTarget.form!)
              try {
                const t = (await save(
                  +field(f, 'trigger'),
                  field(f, 'title'),
                  f.has('on'),
                  true,
                )) as D.RuleTest
                set(t.matches ? t.preview! : 'Правило выключено')
              } catch (e) {
                set((e as Error).message)
              }
            }}
          >
            Проверить без записи
          </button>
          {preview}
        </Modal>
      )}
    </>
  )
}
