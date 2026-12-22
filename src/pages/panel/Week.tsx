import { motion } from 'motion/react'
import { useEffect, useRef } from 'react'
import type { StaffAppointment, WorkDay } from '../../lib/api'
import { clock, dateOf, fromClock, hour, names, WEEKDAYS } from '../../lib/format'

/** Altura de uma hora, em rem. */
const HOUR = 4.4

/** Reparte lado a lado só quem está ao mesmo tempo. Quem está sozinho no horário usa a largura toda. */
function lanes(list: StaffAppointment[]) {
  const placed: { a: StaffAppointment; lane: number; count: number }[] = []
  let group: typeof placed = []
  let ends: number[] = []
  let widest = 1
  for (const a of list) {
    if (ends.every((end) => end <= a.starts_at)) { group = []; ends = [] }
    let lane = ends.findIndex((end) => end <= a.starts_at)
    if (lane < 0) lane = ends.length
    ends[lane] = a.ends_at
    group.push({ a, lane, count: 1 })
    placed.push(group.at(-1)!)
    for (const g of group) g.count = ends.length
    widest = Math.max(widest, ends.length)
  }
  return { placed, count: widest }
}

export function Week({ days, appointments, showBarber, onDay, onPick }: {
  days: WorkDay[]; appointments: StaffAppointment[]; showBarber: boolean; onDay: (date: string) => void; onPick: (a: StaffAppointment) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const today = dateOf(Date.now())
  // Cancelado não ocupa horário: aparece só na lista do dia.
  const list = appointments.filter((a) => a.status !== 'cancelled')
  const minute = (ms: number) => fromClock(hour(ms))
  const from = Math.floor(Math.min(...days.map((d) => d.opens ?? 1440), ...list.map((a) => minute(a.starts_at)), 600) / 60)
  const to = Math.ceil(Math.max(...days.map((d) => d.closes ?? 0), ...list.map((a) => minute(a.starts_at) + (a.ends_at - a.starts_at) / 60000), 720) / 60)
  const top = (m: number) => `${((m - from * 60) / 60) * HOUR}rem`
  const columns = days.map((d) => ({ d, ...lanes(list.filter((a) => dateOf(a.starts_at) === d.date)) }))
  const first = days[0].date
  // No celular a semana rola para o lado: começa no dia de hoje.
  useEffect(() => {
    const el = box.current!
    const now = el.querySelector('[aria-current=date]')
    el.scrollLeft = 0
    if (now) el.scrollLeft = now.getBoundingClientRect().left - el.querySelector('.week-hours')!.getBoundingClientRect().right
  }, [first])
  return (
    <div className="week" ref={box}>
      <div className="week-grid" style={{ gridTemplateColumns: `3rem ${columns.map((c) => (c.d.opens === null && !c.placed.length ? 'minmax(4.4rem, .45fr)' : `minmax(min(${Math.max(6.2, c.count * 4.6)}rem, var(--least)), 1fr)`)).join(' ')}` }}>
        <div className="week-hours" style={{ height: `${(to - from) * HOUR}rem` }}>
          {Array.from({ length: to - from }, (_, i) => <span key={i} style={{ top: `${i * HOUR}rem` }}>{clock((from + i) * 60)}</span>)}
        </div>
        {columns.map(({ d, placed }) => (
          <section key={d.date} className={d.opens === null ? 'week-day off' : 'week-day'} aria-label={WEEKDAYS[new Date(d.date).getUTCDay()]}>
            <button type="button" aria-current={d.date === today ? 'date' : undefined} onClick={() => onDay(d.date)}>
              <span>{WEEKDAYS[new Date(d.date).getUTCDay()].slice(0, 3)}</span><b>{Number(d.date.slice(8))}</b>
            </button>
            <div style={{ height: `${(to - from) * HOUR}rem`, backgroundSize: `100% ${HOUR}rem` }}>
              {d.opens === null
                ? <p>Folga{d.reason && <small>{d.reason}</small>}</p>
                : <><i style={{ top: 0, height: top(d.opens) }} /><i style={{ top: top(d.closes!), bottom: 0 }} /></>}
              {d.date === today && minute(Date.now()) > from * 60 && minute(Date.now()) < to * 60 && <hr style={{ top: top(minute(Date.now())) }} />}
              {placed.map(({ a, lane, count }) => (
                <motion.button
                  key={a.id} type="button" className={`event ${a.status}`} onClick={() => onPick(a)}
                  initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.25 }}
                  style={{ top: top(minute(a.starts_at)), height: `calc(${((a.ends_at - a.starts_at) / 3.6e6) * HOUR}rem - 2px)`, left: `${(lane / count) * 100}%`, width: `calc(${100 / count}% - 2px)` }}
                >
                  <b>{a.client.replace(/^Seu /, '').split(' ')[0]}</b><span>{hour(a.starts_at)} {names(a.performed.length ? a.performed : a.booked)}{showBarber && `, ${a.barber}`}</span>
                </motion.button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}
