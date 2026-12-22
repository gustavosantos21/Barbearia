import { Hono } from 'hono'
import { requires, type App } from '../auth.ts'
import { availability, book, cancel, getAppointment, lengthOf, move, pickServices } from '../booking.ts'
import { DAY, MIN, RULES, SHOP } from '../config.ts'
import { googleOn } from '../google.ts'
import { isOpen, keyState } from '../launch.ts'
import { remindersOn } from '../reminders.ts'
import { isDate, localDate, nextDate, startOfDay } from '../time.ts'
import { body, fail } from '../validate.ts'

export const client = new Hono<App>()

client.get('/public', async (c) => {
  const [open, keys] = await Promise.all([isOpen(c.env, c.req.url), keyState(c.env)])
  const [services, barbers, hours, plans] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT id, name, kind, duration_min, price_cents, provisional FROM services WHERE active = 1 ORDER BY sort, name'),
    c.env.DB.prepare('SELECT id, display_name AS name FROM barbers WHERE active = 1 ORDER BY display_name'),
    c.env.DB.prepare(`SELECT weekday, min(opens) AS opens, max(closes) AS closes
      FROM barber_hours h JOIN barbers b ON b.id = h.barber_id AND b.active = 1 GROUP BY weekday ORDER BY weekday`),
    c.env.DB.prepare('SELECT id, name, price_cents, services FROM plans WHERE active = 1 ORDER BY sort, name'),
  ])
  const today = localDate(Date.now())
  return c.json({
    shop: SHOP, open, keys, barbers: barbers.results,
    hours: hours.results, google: googleOn(c.env), reminders: remindersOn(c.env),
    // Preço fictício nunca aparece no site publicado.
    services: (services.results as { price_cents: number | null; provisional: number }[])
      .map(({ provisional, ...s }) => (provisional && !open ? { ...s, price_cents: null } : s)),
    plans: (plans.results as { services: string }[]).map((p) => ({ ...p, services: JSON.parse(p.services) })),
    today, lastDay: localDate(Date.now() + RULES.horizonDays * DAY), changeMin: RULES.changeMin,
  })
})

client.get('/availability', async (c) => {
  const { date, services, barber, ignore } = c.req.query()
  if (!isDate(date)) return fail(400, 'Data inválida.')
  const picked = await pickServices(c.env, (services ?? '').split(',').filter(Boolean))
  return c.json({ slots: await availability(c.env, date, lengthOf(picked), barber && barber !== 'any' ? barber : null, ignore) })
})

client.get('/appointments', requires(), async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT a.id, a.starts_at, a.ends_at, a.status, a.total_cents, a.payment, a.barber_id, b.display_name AS barber,
       (SELECT json_group_array(json_object('id', service_id, 'name', service_name, 'price_cents', price_cents) ORDER BY rowid)
        FROM appointment_items WHERE appointment_id = a.id
        AND revision = CASE a.status WHEN 'done' THEN a.revision ELSE 1 END) AS services
     FROM appointments a JOIN barbers b ON b.id = a.barber_id
     WHERE a.client_id = ? ORDER BY a.starts_at DESC LIMIT 100`,
  ).bind(c.get('viewer').id).all<{ services: string }>()
  return c.json({ appointments: results.map((r) => ({ ...r, services: JSON.parse(r.services) })) })
})

client.post('/appointments', requires(), async (c) => {
  if (!(await isOpen(c.env, c.req.url))) return fail(409, 'O agendamento pelo site ainda não abriu.')
  const who = c.get('viewer')
  const b = await body(c)
  const services = await pickServices(c.env, b.services)
  const at = Number(b.startsAt)
  if (!Number.isSafeInteger(at) || Math.abs(at) > 8e15) return fail(400, 'Horário inválido.')
  const open = await c.env.DB.prepare(
    "SELECT count(*) AS n FROM appointments WHERE client_id = ? AND status = 'scheduled' AND starts_at > ?",
  ).bind(who.id, Date.now()).first<{ n: number }>()
  if (open!.n >= RULES.maxOpenPerClient)
    fail(409, `Você já tem ${open!.n} horários marcados. Cancele um para marcar outro.`)

  const date = localDate(at)
  const any = !b.barberId || b.barberId === 'any'
  const slots = await availability(c.env, date, lengthOf(services), any ? null : String(b.barberId))
  let barbers = slots.find((s) => s.at === at)?.barbers ?? []
  if (!barbers.length) return fail(409, 'Esse horário acabou de ser ocupado. Escolha outro.')
  if (barbers.length > 1) {
    // "Qualquer barbeiro": vai para quem tem o dia mais livre.
    const { results } = await c.env.DB.prepare('SELECT barber_id, count(*) AS n FROM slots WHERE slot_at >= ? AND slot_at < ? GROUP BY barber_id')
      .bind(startOfDay(date), startOfDay(nextDate(date))).all<{ barber_id: string; n: number }>()
    const load = new Map(results.map((r) => [r.barber_id, r.n]))
    barbers = [...barbers].sort((x, y) => (load.get(x) ?? 0) - (load.get(y) ?? 0))
  }
  const id = await book(c.env, who, { clientId: who.id, barberId: barbers[0], startsAt: at, services })
  return c.json({ id }, 201)
})

async function own(c: { env: App['Bindings'] }, userId: string, id: string) {
  const a = await getAppointment(c.env, id)
  if (!a || a.client_id !== userId) return fail(404, 'Agendamento não encontrado.')
  if (a.status === 'scheduled' && a.starts_at - Date.now() < RULES.changeMin * MIN)
    fail(409, `Faltam menos de ${RULES.changeMin / 60} horas. Fale com a barbearia pelo WhatsApp.`)
  return a
}

client.post('/appointments/:id/cancel', requires(), async (c) => {
  await cancel(c.env, c.get('viewer'), await own(c, c.get('viewer').id, c.req.param('id')), null)
  return c.json({ ok: true })
})

client.post('/appointments/:id/move', requires(), async (c) => {
  const a = await own(c, c.get('viewer').id, c.req.param('id'))
  const b = await body(c)
  const at = Number(b.startsAt)
  if (!Number.isSafeInteger(at) || Math.abs(at) > 8e15) return fail(400, 'Horário inválido.')
  const slots = await availability(c.env, localDate(at), a.ends_at - a.starts_at, a.barber_id, a.id)
  if (!slots.some((s) => s.at === at)) fail(409, 'Esse horário acabou de ser ocupado. Escolha outro.')
  await move(c.env, c.get('viewer'), a, a.barber_id, at)
  return c.json({ ok: true })
})
