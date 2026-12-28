import type { Shift } from '../../packages/contracts/types'
import { Btn, I, Modal, money, name } from './ui'
import './shift-result.css'

function Cup() {
  return (
    <svg className="shift-cup" viewBox="0 0 220 106" aria-hidden="true">
      <g className="shift-sparks">
        <path
          d="M37 32l2.5 7.5L47 42l-7.5 2.5L37 52l-2.5-7.5L27 42l7.5-2.5ZM169 1l2 6 6 2-6 2-2 6-2-6-6-2 6-2ZM183 52l3 9 9 3-9 3-3 9-3-9-9-3 9-3Z"
          fill="#ffdf84"
        />
        <path
          d="M54 68l2 6 6 2-6 2-2 6-2-6-6-2 6-2ZM145 67l1.5 4.5L151 73l-4.5 1.5L145 79l-1.5-4.5L139 73l4.5-1.5Z"
          fill="white"
        />
        <g fill="none" strokeLinecap="round" strokeWidth="4">
          <path d="M52 16l5 6M186 39l7-5M75 87l-3 4" stroke="#afaaff" />
          <path d="M11 68l5-4M166 89l-4-4M72 4l1 3" stroke="#76e7e2" />
          <path d="M211 50l-2-3M34 87l3 3" stroke="#ffb6cb" />
        </g>
      </g>
      <g className="shift-prize">
        <ellipse cx="110" cy="96" rx="37" ry="5" fill="#16084a" opacity=".22" />
        <path
          d="M85 22H69q0 32 26 32m40-32h16q0 32-26 32"
          stroke="#ffc752"
          strokeWidth="6"
          fill="none"
          strokeLinejoin="round"
        />
        <path d="M104 54h12q-2 20 9 24v4H95v-4q11-4 9-24" fill="#f3a322" />
        <path d="M108 60h4v17h-10q6-5 6-17" fill="#ffe895" />
        <path d="M81 15h58c0 31-10 48-29 48S81 46 81 15" fill="#f09721" />
        <path d="M81 15h52q-1 44-25 44T81 15" fill="#ffcd43" />
        <path d="M87 18q0 21 9 29l4-3q-6-8-6-26" fill="#ffec94" />
        <rect x="77" y="11" width="66" height="8" rx="4" fill="#ffda60" />
        <rect x="78" y="11" width="64" height="3" rx="1.5" fill="#fff1b0" />
        <path d="M110 23l4.5 9 10 1.6-7.2 7 1.7 10-9-4.7-9 4.7 1.7-10-7.2-7 10-1.6Z" fill="#e58a12" />
        <path d="M110 24l4 8 9 1.5-6.5 6.3 1.5 9-8-4.3-8 4.3 1.5-9-6.5-6.3 9-1.5Z" fill="#fff9cd" />
        <rect x="90" y="78" width="40" height="15" rx="3" fill="#292157" />
        <rect x="99" y="81" width="22" height="8" rx="2" fill="#ffcf50" />
        <rect x="86" y="92" width="48" height="4" rx="2" fill="#ffb839" />
      </g>
    </svg>
  )
}
const amount = (minor: number) => money(minor, minor % 100 ? 2 : 0)

function duration(start: string, end: string) {
  const minutes = Math.max(0, Math.floor((Date.parse(end) - Date.parse(start)) / 60000))
  if (!minutes) return '< 1 мин'
  if (minutes < 60) return minutes + ' мин'
  return Math.floor(minutes / 60) + ' ч ' + (minutes % 60) + ' мин'
}

export function ShiftResult({ shift, close }: { shift: Shift; close: () => void }) {
  const { summary, startedAt, endedAt, earningsMinor } = shift
  if (!summary || !startedAt || !endedAt || earningsMinor === undefined) return null
  const { commissionBps, netMinor, salesCount, salesMinor, refundsMinor } = summary
  const date = (value: string) =>
    new Date(value).toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    })
  const stats = [
    ['MessagesSquare', 'Сообщения', shift.sentCount],
    ['ShoppingBag', 'Продажи', salesCount],
    ['ArrowRightLeft', 'Передачи', shift.transfers ?? 0],
    ['Clock3', 'Длительность', duration(startedAt, endedAt)],
  ] as const
  return (
    <Modal
      title="Итоги смены"
      close={close}
      foot={
        <Btn cl="primary" on={close}>
          Готово
        </Btn>
      }
    >
      <div className="shift-result">
        <div className="shift-banner">
          <Cup />
          <h3>Смена завершена!</h3>
          <p>
            {name(shift.userId)} · {date(startedAt)} · {startedAt.slice(11, 16)}–
            {startedAt.slice(0, 10) !== endedAt.slice(0, 10) && date(endedAt) + ' '}
            {endedAt.slice(11, 16)} UTC
          </p>
        </div>
        <dl className="shift-money">
          <div>
            <dt>Выручка за смену</dt>
            <dd>{amount(netMinor)}</dd>
          </div>
          <div>
            <dt>
              Ваша доля
              {commissionBps !== undefined && ' · ' + (commissionBps / 100).toLocaleString('ru-RU') + '%'}
            </dt>
            <dd>{amount(earningsMinor)}</dd>
          </div>
        </dl>
        {refundsMinor > 0 && (
          <p className="shift-refunds">
            Продажи {amount(salesMinor)} · Возвраты {amount(-refundsMinor)}
          </p>
        )}
        <dl className="shift-stats">
          {stats.map(([icon, title, value]) => (
            <div key={icon}>
              <dt>
                <I k={icon} n={16} />
                {title}
              </dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Modal>
  )
}
