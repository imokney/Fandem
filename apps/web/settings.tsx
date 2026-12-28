import { Security, channel } from './pilot'
import { feedback, preview, useReduced } from './motion'
import { useState } from 'react'
import { ui, preset } from '../../packages/contracts'
import type { Layout, Notice } from '../../packages/contracts/types'
import {
  Avatar,
  Unit,
  Btn,
  Card,
  Head,
  Modal,
  Tabs,
  Toggle,
  Field,
  I,
  useApp,
  useRead,
  label,
  stamp,
  field,
  Empty,
} from './ui'
const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v])
export function Settings() {
  const { me, panel, account, source } = useApp()
  return (
    <>
      <Head title="Настройки" />
      <div className="twogrid">
        <div className="vert">
          <Card title="Мой профиль">
            <div className="padded vert">
              <div className="row">
                <Avatar title={me.name} uid={me.id} size={52} />
                <Unit sub={label(me.role)}>{me.name}</Unit>
              </div>
              Часовой пояс · {account.timezone}
              <span>Язык · Русский</span>
              <Btn icon="UsersRound" on={() => panel('profiles')}>
                {me.organization ? 'Агентство и профиль' : 'Сменить роль'}
              </Btn>
            </div>
          </Card>
          {me.organization && <Security />}
          <Card title="Личные настройки">
            {[
              ['custom', 'SlidersHorizontal', 'Мой интерфейс', 'Тема, плотность, меню и виджеты'],
              ['notice', 'Bell', 'Уведомления', 'Задачи и согласования'],
              ['access', 'ShieldCheck', 'Права', 'Видимые разделы и возможности роли'],
            ].map(([key, i, t, s]) => (
              <Btn key={key} cl="summaryrow" icon={i} on={() => panel(key)}>
                <Unit sub={s}>{t}</Unit>
                <span className="grow" />
                <I k="ChevronRight" />
              </Btn>
            ))}
          </Card>
        </div>
        <div className="vert">
          <Card title="Подключения">
            <div className="padded vert">
              <div className="row">
                <Avatar title={account.name} src="creator" size={42} />
                <Unit sub={me.organization ? channel(account.channel) : 'OnlyFans · демоданные'}>
                  {account.name}
                </Unit>
                <span className="pill purple">{source?.state === 'online' ? 'Локально' : 'Нет связи'}</span>
              </div>
              <Btn icon="Activity" on={() => panel('network')}>
                Проверить состояние
              </Btn>
              <p className="hint">
                {me.organization ? channel(account.channel) : 'Действия моделируются локально.'} Отправка
                реальных сообщений отключена.
              </p>
            </div>
          </Card>
          <Card title={me.organization ? 'Персонализация' : 'Демонстрационные данные'}>
            <div className="padded vert">
              Настройки хранятся отдельно для каждого профиля.
              <Btn on={() => panel('custom')}>Изменить вид</Btn>
            </div>
          </Card>
        </div>
      </div>
    </>
  )
}
export function Personal({ first = 0 }: { first?: number }) {
  const { me, cfg: v, set, panel, run, status, retry } = useApp(),
    [tab, select] = useState(first),
    [save, open] = useState(false)
  const reduced = useReduced(),
    animate = !reduced && v.motion !== 2
  const layouts = useRead<Layout[]>('/me/layouts') || []
  const role = me.role,
    allowed = me.permissions,
    list = v.widgets,
    close = () => panel('')
  function move(i: number, j: number) {
    if (j < 0 || j >= list.length) return
    const w = [...list]
    w.splice(j, 0, ...w.splice(i, 1))
    set({ widgets: w })
  }
  const metrics =
    role === 'operator'
      ? ['Мои чаты', 'Ждут ответа', 'Свободны', 'Задачи', 'Мои начисления']
      : role === 'content'
        ? ['Альбомы', 'На согласовании', 'В расписании', 'Задачи']
        : ['Продажи', 'Покупки', 'Средний чек', 'Возвраты', 'Результат']
  return (
    <Modal
      title="Мой интерфейс"
      sheet
      close={close}
      foot={
        <>
          <Btn cl="link" on={() => set(preset(role), true)}>
            Сбросить вид
          </Btn>
          <span className="grow" />
          <Btn cl="primary" on={close}>
            Готово
          </Btn>
        </>
      }
    >
      <div className="row">
        <Avatar uid={me.id} title={me.name} />
        <Unit sub={label(role) + ' · ' + status}>{me.name}</Unit>
      </div>
      {status.startsWith('Ошибка') && <Btn on={retry}>Повторить</Btn>}
      <Tabs
        cl="segment"
        items={['Вид', 'Обзор', 'Меню', ...(allowed.includes('inbox') ? ['Чаты'] : [])]}
        value={tab}
        set={select}
      />
      {tab === 0 && (
        <>
          <h3>Готовые раскладки</h3>
          <div className="presets">
            {['Фокус', 'Баланс', 'Максимум'].map((t, i) => (
              <Btn
                key={t}
                cl={v.mode === i ? 'current' : ''}
                on={() =>
                  set(
                    {
                      ...preset(role, i),
                      theme: v.theme,
                      accent: v.accent,
                      compact: v.compact,
                      motion: v.motion,
                      alerts: v.alerts,
                    },
                    true,
                  )
                }
              >
                <div className={'layoutmock p' + i}>
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </div>
                {t}
              </Btn>
            ))}
          </div>
          <span className="sub">
            {[
              'Только основные разделы и минимум показателей.',
              'Основные показатели и инструменты для вашей роли.',
              'Все доступные виджеты и помощники.',
            ][v.mode] || 'Ваша собственная раскладка.'}
          </span>
          <div className="motion-choice">
            <div className="row between">
              <div className="row tight">
                <h3>Анимации</h3>
                {animate && (
                  <span className="motion-sample" aria-hidden>
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                )}
              </div>
              {animate && (
                <Btn cl="link" title="Предпросмотр анимации текущего экрана" icon="Play" on={preview}>
                  Повторить
                </Btn>
              )}
            </div>
            {reduced && <span className="sub">Система ограничивает движение. Эффекты отключены.</span>}
            <Tabs
              cl="segment"
              items={['Плавно', 'Быстро', 'Выкл.']}
              value={v.motion}
              set={(motion) => set({ motion })}
            />
          </div>
          <div className="layoutstore">
            <div className="row between">
              <h3>Мои раскладки</h3>
              <Btn cl="link" on={() => open(true)}>
                Сохранить текущую
              </Btn>
            </div>
            {layouts.length ? (
              layouts.map((l) => (
                <div className="row" key={l.id}>
                  <Btn cl="grow layoutname" icon="LayoutGrid" on={() => set(l.config, true)}>
                    {l.name}
                  </Btn>
                  <Btn
                    cl="ib sm"
                    icon="Trash2"
                    title="Удалить раскладку"
                    on={() =>
                      confirm('Удалить «' + l.name + '»?') &&
                      run('/me/layouts/' + l.id + '/remove', {}, l.version)
                    }
                  />
                </div>
              ))
            ) : (
              <span className="sub">Соберите свой набор виджетов и инструментов для разных задач.</span>
            )}
          </div>
          <h3>Оформление</h3>
          <Tabs
            cl="segment"
            items={['Светлая', 'Тёмная']}
            value={Number(v.theme === 'dark')}
            set={(i) => set({ theme: i ? 'dark' : 'light' })}
          />
          <div className="row swatches">
            {ui.accents.map((accent, i) => (
              <button
                key={accent}
                type="button"
                title={['Фиолетовый', 'Синий', 'Зелёный', 'Розовый', 'Охра'][i]}
                className="swatch"
                style={{ background: accent }}
                onClick={(e) => {
                  set({ accent })
                  feedback(e.currentTarget)
                }}
              >
                {v.accent === accent && <I k="Check" />}
              </button>
            ))}
          </div>
          <Toggle title="Компактный режим" on={v.compact} set={() => set({ compact: !v.compact })} />
          <Field title="При входе открывать">
            <select value={v.start} onChange={(e) => set({ start: e.target.value })}>
              {ui.navigation
                .filter((x) => allowed.includes(x.id))
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.label}
                  </option>
                ))}
            </select>
          </Field>
        </>
      )}
      {tab === 1 && (
        <>
          <h3>Виджеты на обзоре</h3>
          <span className="sub">Меняйте порядок кнопками или перетаскивайте строки.</span>
          <div className="stack">
            {[...list, ...preset(role, 2).widgets.filter((j) => !list.includes(j))].map((j, i) => (
              <div
                className="row widgetrow"
                data-order={j}
                key={j}
                draggable={list.includes(j)}
                onDragStart={(e) => e.dataTransfer.setData('text/plain', String(i))}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  move(Number(e.dataTransfer.getData('text/plain')), i)
                }}
              >
                {list.includes(j) && (
                  <>
                    <I k="GripVertical" n={15} />
                    <Btn cl="ib sm" icon="ChevronUp" title="Выше" on={() => move(i, i - 1)} />
                    <Btn cl="ib sm" icon="ChevronDown" title="Ниже" on={() => move(i, i + 1)} />
                  </>
                )}
                <Toggle
                  title={ui.widgets[j]}
                  on={list.includes(j)}
                  set={() => set({ widgets: toggle(list, j) })}
                />
              </div>
            ))}
          </div>
          <h3>Карточки показателей</h3>
          {metrics.map((t, i) => (
            <Toggle
              key={t}
              title={t}
              on={v.metrics.includes(i)}
              set={() => set({ metrics: toggle(v.metrics, i) })}
            />
          ))}
        </>
      )}
      {tab === 2 && (
        <>
          <p className="hint">Скрытые пункты доступны через «Ещё разделы».</p>
          {ui.navigation
            .filter((x) => allowed.includes(x.id) && !['home', 'settings'].includes(x.id))
            .map((x) => (
              <Toggle
                key={x.id}
                title={x.label}
                on={!v.hidden.includes(x.id)}
                set={() => set({ hidden: toggle(v.hidden, x.id) })}
              />
            ))}
        </>
      )}
      {tab === 3 &&
        ui.tools.map((title, i) => (
          <Toggle
            key={title}
            title={title}
            on={v.aids[i]}
            set={() => set({ aids: v.aids.map((x, j) => (i === j ? !x : x)) })}
          />
        ))}
      {save && (
        <Modal
          title="Сохранить раскладку"
          close={() => open(false)}
          submit={(f) => run('/me/layouts', { name: field(f, 'title'), config: v })}
        >
          <Field title="Название" />
        </Modal>
      )}
    </Modal>
  )
}
export function Notices({ items }: { items: Notice[] }) {
  const { cfg, set, panel, run, switchAccount } = useApp()
  return (
    <Modal sheet title="Уведомления" close={() => panel('')}>
      <Toggle title="Индикатор на колокольчике" on={cfg.alerts} set={() => set({ alerts: !cfg.alerts })} />
      {items.length ? (
        items.map((n) => (
          <Btn
            key={n.id}
            icon={n.read ? 'CheckCheck' : 'Bell'}
            cl="choice"
            on={async () => {
              if (!n.read) await run('/me/notifications/' + n.id + '/read', {}, n.version)
              switchAccount(
                n.accountId!,
                n.kind === 'chat' ? 'inbox?chat=' + n.objectId : n.kind === 'post' ? 'calendar' : 'tasks',
              )
            }}
          >
            <Unit sub={stamp(n.createdAt)}>{n.title}</Unit>
          </Btn>
        ))
      ) : (
        <Empty>Всё просмотрено</Empty>
      )}
    </Modal>
  )
}
