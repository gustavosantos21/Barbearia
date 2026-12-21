import { Hono } from 'hono'
import { event, mutate } from '../audit.ts'
import { openEmail, type App, type Viewer } from '../auth.ts'
import { calendarField, enqueue, serviceAccount, testCalendar } from '../calendar.ts'
import { DAY } from '../config.ts'
import { decryptOr, encrypt } from '../crypto.ts'
import { isDate, nextDate, startOfDay } from '../time.ts'
import { body } from '../validate.ts'
import * as v from '../validate.ts'
import { appointmentList, present, type ListedAppointment } from './staff.ts'

/**
 * Horários, folgas, Google Agenda e fechamento. As mesmas rotas servem aos dois acessos:
 * o barbeiro só alcança o que é dele, e o dono alcança a equipe toda.
 */
export const team = new Hono<App>()

/** Barbeiro a que o acesso se limita. `null` é o dono, sem limite. */
const scope = (who: Viewer) => (who.role === 'admin' ? null : who.barberId!)
const own = (who: Viewer, barberId: string) => {
  if (who.role !== 'admin' && barberId !== who.barberId) v.fail(404, 'Barbeiro não encontrado.')
}

team.get('/barbers', async (c) => {
  const only = scope(c.get('viewer'))
  const [barbers, hours, jobs, off] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT b.*, u.role, u.email_enc FROM barbers b LEFT JOIN users u ON u.id = b.user_id WHERE ?1 IS NULL OR b.id = ?1 ORDER BY b.active DESC, b.display_name').bind(only),
    c.env.DB.prepare('SELECT * FROM barber_hours ORDER BY weekday'),
    c.env.DB.prepare('SELECT barber_id, count(*) AS n, max(last_error) AS error FROM calendar_jobs GROUP BY barber_id'),
    c.env.DB.prepare('SELECT * FROM time_off WHERE ends_at > ?1 AND (?2 IS NULL OR barber_id IS NULL OR barber_id = ?2) ORDER BY starts_at').bind(Date.now(), only),
  ])
  type Barber = { id: string; user_id: string | null; display_name: string; calendar_enc: string | null; active: number; role: string | null; email_enc: string | null }
  return c.json({
    serviceEmail: serviceAccount(c.env)?.client_email ?? null,
    timeOff: off.results,
    barbers: await Promise.all((barbers.results as Barber[]).map(async ({ calendar_enc, email_enc, role, ...b }) => ({
      ...b,
      // E-mail de acesso: só o dono vê, e só o dos barbeiros.
      login: !only && role === 'barber' ? await openEmail(c.env, b.user_id, email_enc) : null,
      calendar: await decryptOr(c.env, calendar_enc, calendarField(b.id)),
      hours: (hours.results as { barber_id: string }[]).filter((h) => h.barber_id === b.id),
      pending: (jobs.results as { barber_id: string; n: number; error: string | null }[]).find((j) => j.barber_id === b.id) ?? null,
    }))),
  })
})

team.patch('/barbers/:id', async (c) => {
  const who = c.get('viewer')
  const id = c.req.param('id')
  const b = await body(c)
  own(who, id)
  const old = await c.env.DB.prepare('SELECT * FROM barbers WHERE id = ?').bind(id)
    .first<{ active: number; calendar_enc: string | null }>()
  if (!old) return v.fail(404, 'Barbeiro não encontrado.')
  const name = v.str(b.name, 'o nome do barbeiro', 40, 2)
  const calendar = b.calendar ? v.email(b.calendar) : null
  // Só o dono tira alguém do site.
  const active = who.role === 'admin' ? (b.active ? 1 : 0) : old.active
  if (!Array.isArray(b.hours) || b.hours.length > 7) v.fail(400, 'Horários inválidos.')
  const hours = (b.hours as Record<string, unknown>[]).map((h) => {
    const opens = v.int(h.opens, 'abertura', 0, 1440)
    const closes = v.int(h.closes, 'fechamento', 0, 1440)
    if (closes <= opens || opens % 15 || closes % 15) v.fail(400, 'O fechamento precisa ser depois da abertura.')
    let pause: [number | null, number | null] = [null, null]
    if (h.break_start != null || h.break_end != null) {
      const from = v.int(h.break_start, 'início da pausa', opens, closes)
      pause = [from, v.int(h.break_end, 'fim da pausa', from + 1, closes)]
    }
    return [v.int(h.weekday, 'dia da semana', 0, 6), opens, closes, ...pause]
  })
  if (new Set(hours.map((h) => h[0])).size !== hours.length) v.fail(400, 'Dia da semana repetido.')
  const { results: future } = await c.env.DB.prepare(
    "SELECT id FROM appointments WHERE barber_id = ? AND status = 'scheduled' AND starts_at > ?",
  ).bind(id, Date.now()).all<{ id: string }>()
  if (!active && future.length) v.fail(409, `Passe ou cancele os ${future.length} horários marcados antes de desativar.`)

  const oldCalendar = await decryptOr(c.env, old.calendar_enc, calendarField(id))
  await mutate(c.env, [
    c.env.DB.prepare('UPDATE barbers SET display_name = ?, active = ?, calendar_enc = ? WHERE id = ?')
      .bind(name, active, calendar && (await encrypt(c.env, calendar, calendarField(id))), id),
    c.env.DB.prepare('DELETE FROM barber_hours WHERE barber_id = ?').bind(id),
    ...hours.map((h) => c.env.DB.prepare('INSERT INTO barber_hours VALUES (?, ?, ?, ?, ?, ?)').bind(id, ...h)),
    // Agenda nova recebe também o que já estava marcado.
    ...(calendar && calendar !== oldCalendar ? future.slice(0, 200).map((a) => enqueue(c.env, a.id, id)) : []),
  ], event(who, 'equipe.barbeiro_alterado', 'barber', id, { nome: name, ativo: !!active, agenda_mudou: calendar !== oldCalendar, horarios: hours }))
  return c.json({ ok: true })
})

team.post('/barbers/:id/calendar-test', async (c) => {
  const id = c.req.param('id')
  own(c.get('viewer'), id)
  const b = await c.env.DB.prepare('SELECT calendar_enc FROM barbers WHERE id = ?').bind(id).first<{ calendar_enc: string | null }>()
  const calendar = await decryptOr(c.env, b?.calendar_enc ?? null, calendarField(id))
  if (!calendar) return v.fail(400, 'Salve o e-mail da agenda antes de testar.')
  try {
    await testCalendar(c.env, calendar)
  } catch (e) {
    return v.fail(502, (e as Error).message)
  }
  // Tenta de novo, já, tudo o que tinha falhado.
  await c.env.DB.prepare('UPDATE calendar_jobs SET attempts = 0, next_at = ? WHERE barber_id = ?').bind(Date.now(), id).run()
  return c.json({ ok: true })
})

team.post('/time-off', async (c) => {
  const who = c.get('viewer')
  const b = await body(c)
  if (!isDate(b.from) || !isDate(b.to) || b.to < b.from) return v.fail(400, 'Confira as datas da folga.')
  const id = crypto.randomUUID()
  const barber = scope(who) ?? (b.barberId ? String(b.barberId) : null)
  const [from, to] = [startOfDay(b.from), startOfDay(nextDate(b.to))]
  if (to - from > 370 * DAY) v.fail(400, 'Período longo demais.')
  const reason = b.reason ? v.str(b.reason, 'o motivo', 80) : null
  await mutate(c.env, [c.env.DB.prepare('INSERT INTO time_off VALUES (?, ?, ?, ?, ?)').bind(id, barber, from, to, reason)],
    event(who, 'equipe.folga_incluida', 'time_off', id, { barbeiro: barber, de: b.from, ate: b.to }))
  const n = await c.env.DB.prepare(
    "SELECT count(*) AS n FROM appointments WHERE status = 'scheduled' AND starts_at < ? AND ends_at > ? AND (? IS NULL OR barber_id = ?)",
  ).bind(to, from, barber, barber).first<{ n: number }>()
  return c.json({ id, conflicts: n!.n }, 201)
})

team.delete('/time-off/:id', async (c) => {
  const id = c.req.param('id')
  const only = scope(c.get('viewer'))
  const off = await c.env.DB.prepare('SELECT barber_id, starts_at, ends_at FROM time_off WHERE id = ?').bind(id)
    .first<{ barber_id: string | null; starts_at: number; ends_at: number }>()
  if (!off || (only && off.barber_id !== only)) return v.fail(404, 'Folga não encontrada.')
  await mutate(c.env, [c.env.DB.prepare('DELETE FROM time_off WHERE id = ?').bind(id)],
    event(c.get('viewer'), 'equipe.folga_removida', 'time_off', id, { barbeiro: off.barber_id, inicio: off.starts_at, fim: off.ends_at }))
  return c.json({ ok: true })
})

team.get('/report', async (c) => {
  const { from, to } = c.req.query()
  if (!isDate(from) || !isDate(to) || to < from) return v.fail(400, 'Confira o período.')
  const [start, end] = [startOfDay(from), startOfDay(nextDate(to))]
  if (end - start > 93 * DAY) v.fail(400, 'Escolha um período de até 3 meses.')
  const offset = Math.max(0, Number(c.req.query('offset')) || 0)
  const only = scope(c.get('viewer'))
  const range = 'a.starts_at >= ? AND a.starts_at < ? AND (? IS NULL OR a.barber_id = ?)'
  const [barbers, payments, rows, club] = await c.env.DB.batch([
    c.env.DB.prepare(
      `SELECT b.id, b.display_name AS name, sum(a.status = 'done') AS done, sum(a.status = 'no_show') AS no_show,
         sum(a.status = 'cancelled') AS cancelled, sum(a.status = 'scheduled' AND a.ends_at < ?) AS unclosed,
         sum(a.status = 'done' AND EXISTS (SELECT 1 FROM appointment_items WHERE appointment_id = a.id AND revision = a.revision AND covered = 1)) AS by_plan,
         coalesce(sum(a.total_cents), 0) AS total
       FROM appointments a JOIN barbers b ON b.id = a.barber_id WHERE ${range} GROUP BY b.id ORDER BY total DESC`,
    ).bind(Date.now(), start, end, only, only),
    c.env.DB.prepare(`SELECT payment, count(*) AS n, sum(total_cents) AS total FROM appointments a
      WHERE ${range} AND status = 'done' GROUP BY payment ORDER BY total DESC`).bind(start, end, only, only),
    c.env.DB.prepare(`${appointmentList} WHERE ${range} ORDER BY a.starts_at LIMIT 101 OFFSET ?`).bind(start, end, only, only, offset),
    // Entra no dia em que o pagamento foi registrado, não no período que ele cobre.
    c.env.DB.prepare('SELECT count(*) AS n, coalesce(sum(amount_cents), 0) AS total FROM plan_payments WHERE voided_at IS NULL AND created_at >= ? AND created_at < ?').bind(start, end),
  ])
  const list = rows.results as unknown as ListedAppointment[]
  return c.json({
    barbers: barbers.results, payments: payments.results, club: only ? null : club.results[0], more: list.length > 100,
    appointments: await Promise.all(list.slice(0, 100).map((r) => present(c.env, r, false))),
  })
})
