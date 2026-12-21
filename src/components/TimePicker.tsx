import { motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import type { Shop, Slot } from '../lib/api'
import { addDays, hour, longDay, noon, weekdayOf, WEEKDAYS } from '../lib/format'
import { useLoad } from '../lib/state'
import { Alert, Loading } from './ui'

export function TimePicker({ shop, services, barber, value, onChange, ignore = '', firstDay }: {
  shop: Shop; services: string[]; barber: string; value: number | null; onChange: (at: number | null) => void; ignore?: string; firstDay?: string
}) {
  const days: string[] = []
  for (let d = shop.today; d <= shop.lastDay; d = addDays(d, 1)) if (shop.hours.some((h) => h.weekday === weekdayOf(d))) days.push(d)
  const [day, setDay] = useState(firstDay && days.includes(firstDay) ? firstDay : days[0])
  const query = new URLSearchParams({ date: day ?? '', services: services.join(','), barber, ignore })
  const { data, error, loading } = useLoad<{ slots: Slot[] }>(day ? `/availability?${query}` : null)
  // Hoje pode já estar cheio ou fechado: pula sozinho para o próximo dia, uma vez.
  const jumped = useRef(false)
  useEffect(() => {
    if (loading || !data || jumped.current) return
    jumped.current = true
    if (!data.slots.length && day === shop.today && days[1]) setDay(days[1])
  }, [data, loading])

  if (!days.length) return <p className="empty">A agenda ainda não abriu. Fale com a barbearia pelo WhatsApp.</p>
  const groups = [['Manhã', 0, 12], ['Tarde', 12, 18], ['Noite', 18, 24]] as const
  const hourOf = (at: number) => Number(hour(at).slice(0, 2))
  return (
    <div>
      <div className="days" role="radiogroup" aria-label="Dia">
        {days.map((d) => (
          <button key={d} type="button" role="radio" aria-checked={d === day} onClick={() => { jumped.current = true; setDay(d); onChange(null) }}>
            {d === day && <motion.i layoutId="day" transition={{ type: 'spring', stiffness: 400, damping: 34 }} />}
            <span>{d === shop.today ? 'Hoje' : WEEKDAYS[weekdayOf(d)].slice(0, 3)}</span><b>{Number(d.slice(8))}</b>
          </button>
        ))}
      </div>
      <h3>{longDay(noon(day))}</h3>
      <Alert>{error}</Alert>
      {loading ? <Loading /> : data && !data.slots.length ? <p className="empty">Nenhum horário livre neste dia. Tente outro.</p> : (
        groups.map(([name, from, to]) => {
          const slots = data?.slots.filter((s) => hourOf(s.at) >= from && hourOf(s.at) < to) ?? []
          return slots.length > 0 && (
            <div key={name} className="period">
              <h4>{name}</h4>
              <div className="slots">
                {slots.map((s, i) => (
                  <motion.button
                    key={s.at} type="button" aria-pressed={s.at === value} onClick={() => onChange(s.at)} whileTap={{ scale: 0.93 }}
                    initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 12) * 0.015 }}
                  >{hour(s.at)}</motion.button>
                ))}
              </div>
            </div>
          )
        })
      )}
    </div>
  )
}
