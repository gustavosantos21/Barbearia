import { Hono } from 'hono'
import { openName, openPhone, rateLimit, requires, type App, type Viewer } from '../auth.ts'
import { book, cancel, complete, getAppointment, move, noShow, pickServices, reopen, SLOT } from '../booking.ts'
import { DAY, MIN, type Env } from '../config.ts'
import { blindIndex, decryptOr } from '../crypto.ts'
import { COVERAGE, coveredServices } from '../plans.ts'
import { isDate, nextDate, startOfDay, weekday } from '../time.ts'
import { body, digits, fail, int, str } from '../validate.ts'

export const staff = new Hono<App>()
staff.use(requires('barber', 'admin'))
staff.use(async (c, next) => {
  const who = c.get('viewer')
  if (who.role === 'barber' && !who.barberId) fail(403, 'Seu acesso de barbeiro está desativado.')
  await next()
})

const note = (v: unknown) => (v ? str(v, 'o motivo', 200) : null)

export const appointmentList = `
  SELECT a.*, b.display_name AS barber, u.name_enc, u.phone_enc, c.role AS created_role,
    (SELECT json_group_array(json_object('id', service_id, 'name', service_name, 'price_cents', price_cents) ORDER BY rowid)
     FROM appointment_items WHERE appointment_id = a.id AND revision = 1) AS booked,
    (SELECT json_group_array(json_object('id', service_id, 'name', service_name, 'price_cents', price_cents, 'covered', covered) ORDER BY rowid)
     FROM appointment_items WHERE appointment_id = a.id AND revision = a.revision AND phase = 'performed') AS performed, ${COVERAGE} AS plan,
    (SELECT status FROM reminders WHERE appointment_id = a.id AND starts_at = a.starts_at) AS reminder
  FROM appointments a JOIN barbers b ON b.id = a.barber_id
  LEFT JOIN users u ON u.id = a.client_id JOIN users c ON c.id = a.created_by`

export interface ListedAppointment {
  id: string; client_id: string | null; guest_enc: string | null; name_enc: string | null; phone_enc: string | null
  booked: string; performed: string; plan: string | null; revision: number
}
export async function present(env: Env, a: ListedAppointment, withPhone = true) {
  const { guest_enc, name_enc, phone_enc, booked, performed, plan, ...rest } = a
  return {
    ...rest,
    client: (await openName(env, a.client_id, name_enc)) ?? (await decryptOr(env, guest_enc, `appointments.guest:${a.id}`))
      ?? (a.client_id ? 'Conta excluída' : 'Cliente avulso'),
    phone: withPhone ? await openPhone(env, a.client_id, phone_enc) : undefined,
    booked: JSON.parse(booked), performed: JSON.parse(performed), plan: plan ? JSON.parse(plan) : null,
  }
}

staff.get('/agenda', async (c) => {
  const who = c.get('viewer')
  const { date } = c.req.query()
  if (!isDate(date)) return fail(400, 'Data inválida.')
  const barber = who.role === 'admin' ? c.req.query('barber') || null : who.barberId
  const count = int(Number(c.req.query('days') ?? 1), 'dias', 1, 7)
  const dates = [date]
  while (dates.length < count) dates.push(nextDate(dates.at(-1)!))
  const [from, to] = [startOfDay(date), startOfDay(nextDate(dates.at(-1)!))]
  const [list, hours, off] = await c.env.DB.batch([c.env.DB.prepare(
    `${appointmentList} WHERE a.starts_at >= ? AND a.starts_at < ? AND (? IS NULL OR a.barber_id = ?) ORDER BY a.starts_at, b.display_name`,
  ).bind(from, to, barber, barber),
  c.env.DB.prepare(`SELECT h.barber_id, h.weekday, h.opens, h.closes FROM barber_hours h
    JOIN barbers b ON b.id = h.barber_id AND b.active = 1 WHERE ?1 IS NULL OR b.id = ?1`).bind(barber),
  c.env.DB.prepare('SELECT barber_id, starts_at, ends_at, reason FROM time_off WHERE starts_at < ?1 AND ends_at > ?2 AND (?3 IS NULL OR barber_id IS NULL OR barber_id = ?3)')
    .bind(to, from, barber)])
  const times = hours.results as { barber_id: string; weekday: number; opens: number; closes: number }[]
  const away = off.results as { barber_id: string | null; starts_at: number; ends_at: number; reason: string | null }[]
  return c.json({
    appointments: await Promise.all((list.results as unknown as ListedAppointment[]).map((r) => present(c.env, r))),
    // Dia sem ninguém trabalhando, como o domingo, é folga.
    days: dates.map((d) => {
      const start = startOfDay(d)
      const offs = away.filter((o) => o.starts_at <= start && o.ends_at >= startOfDay(nextDate(d)))
      const open = times.filter((h) => h.weekday === weekday(d) && !offs.some((o) => !o.barber_id || o.barber_id === h.barber_id))
      return open.length
        ? { date: d, opens: Math.min(...open.map((h) => h.opens)), closes: Math.max(...open.map((h) => h.closes)), reason: null }
        : { date: d, opens: null, closes: null, reason: offs[0]?.reason ?? null }
    }),
  })
})

async function mine(env: Env, who: Viewer, id: string) {
  const a = await getAppointment(env, id)
  if (!a || (who.role !== 'admin' && a.barber_id !== who.barberId)) return fail(404, 'Agendamento não encontrado.')
  return a
}

async function activeBarber(env: Env, id: unknown) {
  const b = await env.DB.prepare('SELECT id FROM barbers WHERE id = ? AND active = 1').bind(String(id)).first<{ id: string }>()
  return b?.id ?? fail(404, 'Barbeiro não encontrado.')
}

function when(v: unknown) {
  const at = int(v, 'horário', Date.now() - DAY, Date.now() + 90 * DAY)
  if (at % SLOT) fail(400, 'Use horários de 15 em 15 minutos.')
  return at
}

/** Acha um cliente pelo CPF ou celular completo, para ligar o encaixe ao cadastro e à assinatura dele. */
staff.post('/find-client', async (c) => {
  await rateLimit(c, 'find', c.get('viewer').id, 60, 15 * MIN)
  const q = digits((await body(c)).q)
  const row = await c.env.DB.prepare("SELECT id, name_enc FROM users WHERE (cpf_idx = ? OR phone_idx = ?) AND role = 'client' AND deleted_at IS NULL LIMIT 1")
    .bind(await blindIndex(c.env, 'cpf', q), await blindIndex(c.env, 'phone', q)).first<{ id: string; name_enc: string }>()
  if (!row) return fail(404, 'Ninguém com esse CPF ou celular.')
  return c.json({ id: row.id, name: await openName(c.env, row.id, row.name_enc), covered: await coveredServices(c.env, row.id, Date.now()) })
})

/** Encaixe: cliente que chegou sem marcar também entra na conta do dia. */
staff.post('/appointments', async (c) => {
  const who = c.get('viewer')
  const b = await body(c)
  const barberId = who.role === 'admin' ? await activeBarber(c.env, b.barberId) : who.barberId!
  const clientId = b.clientId ? String(b.clientId) : null
  if (clientId && !(await c.env.DB.prepare("SELECT 1 FROM users WHERE id = ? AND role = 'client' AND deleted_at IS NULL").bind(clientId).first()))
    fail(404, 'Cliente não encontrado.')
  const id = await book(c.env, who, {
    clientId, guest: b.guest && !clientId ? str(b.guest, 'o nome', 80) : undefined, barberId,
    startsAt: when(b.startsAt), services: await pickServices(c.env, b.services),
  })
  return c.json({ id }, 201)
})

staff.post('/appointments/:id/complete', async (c) => {
  const who = c.get('viewer')
  const b = await body(c)
  await complete(c.env, who, await mine(c.env, who, c.req.param('id')), {
    services: await pickServices(c.env, b.services, true), totalCents: int(b.totalCents, 'valor cobrado', 0, 1_000_000),
    payment: String(b.payment), note: note(b.note),
  })
  return c.json({ ok: true })
})

staff.post('/appointments/:id/no-show', async (c) => {
  const who = c.get('viewer')
  await noShow(c.env, who, await mine(c.env, who, c.req.param('id')), note((await body(c)).note))
  return c.json({ ok: true })
})

staff.post('/appointments/:id/cancel', async (c) => {
  const who = c.get('viewer')
  await cancel(c.env, who, await mine(c.env, who, c.req.param('id')), str((await body(c)).note, 'o motivo', 200))
  return c.json({ ok: true })
})

staff.post('/appointments/:id/reopen', requires('admin'), async (c) => {
  const who = c.get('viewer')
  await reopen(c.env, who, await mine(c.env, who, c.req.param('id')), str((await body(c)).note, 'o motivo', 200))
  return c.json({ ok: true })
})

/** Passa o atendimento para outro barbeiro, outro horário, ou os dois. */
staff.post('/appointments/:id/move', async (c) => {
  const who = c.get('viewer')
  const a = await mine(c.env, who, c.req.param('id'))
  const b = await body(c)
  await move(c.env, who, a, await activeBarber(c.env, b.barberId ?? a.barber_id), b.startsAt === undefined ? a.starts_at : when(b.startsAt))
  return c.json({ ok: true })
})
