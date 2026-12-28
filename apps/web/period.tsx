import { useEffect } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { useApp, I } from './ui'
const dateOr = (v: string | null, other: string) =>
  v && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) ? v : other
export const addDays = (d: string, n: number) =>
  new Date(Date.parse(d) + 86400000 * n).toISOString().slice(0, 10)
export function usePeriod() {
  const { me } = useApp(),
    location = useLocation(),
    storage = 'period.' + (me.organization || '') + me.id + '.' + location.pathname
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
  function change(values: Record<string, string>) {
    if (p.has('tab')) values.tab = p.get('tab')!
    set(values)
  }
  const picker = (
    <div className="row wrap">
      <div className="row period">
        <I k="CalendarDays" n={16} />
        <select
          aria-label="Период"
          value={p.has('from') ? '0' : days}
          onChange={(e) => change(e.target.value === '0' ? { from, to } : { days: e.target.value })}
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
              if (f) change({ from: f, to: f > to ? f : to })
            }}
          />
          <input
            aria-label="По"
            value={to}
            type="date"
            min={from}
            onChange={(e) => {
              if (e.target.value >= from) change({ from, to: e.target.value })
            }}
          />
        </>
      )}
    </div>
  )
  return { picker, query, from, to, filter: p.get('filter') || '', link: '?from=' + from + '&to=' + to }
}
