import { Hono } from 'hono'
import { mutate, verify, violates, type AuditRow } from '../audit.ts'
import { insertUser, maskCpf, openName, openUser, passwordLink, requires, sealUser, type App, type UserRow } from '../auth.ts'
import { calendarField, enqueue, serviceAccount, testCalendar } from '../calendar.ts'
import { DAY, DEFAULT_HOURS } from '../config.ts'
import { blindIndex, decryptOr, encrypt } from '../crypto.ts'
import { isDate, nextDate, startOfDay } from '../time.ts'
import { body } from '../validate.ts'
import * as v from '../validate.ts'
import { appointmentList, present, type ListedAppointment } from './staff.ts'

export const admin = new Hono<App>()
admin.use(requires('admin'))

const event = (viewer: { id: string; role: string }, action: string, entity: string, entityId: string | null, data?: Record<string, unknown>) =>
  ({ actorId: viewer.id, actorRole: viewer.role, action, entity, entityId, data })

// ---------- Equipe ----------

admin.get('/barbers', async (c) => {
  const [barbers, hours, jobs, off] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT * FROM barbers ORDER BY active DESC, display_name'),
    c.env.DB.prepare('SELECT * FROM barber_hours ORDER BY weekday'),
    c.env.DB.prepare('SELECT barber_id, count(*) AS n, max(last_error) AS error FROM calendar_jobs GROUP BY barber_id'),
    c.env.DB.prepare('SELECT * FROM time_off WHERE ends_at > ? ORDER BY starts_at').bind(Date.now()),
  ])
  type Barber = { id: string; user_id: string | null; display_name: string; calendar_enc: string | null; active: number }
  return c.json({
    serviceEmail: serviceAccount(c.env)?.client_email ?? null,
    timeOff: off.results,
    barbers: await Promise.all((barbers.results as Barber[]).map(async ({ calendar_enc, ...b }) => ({
      ...b,
      calendar: await decryptOr(c.env, calendar_enc, calendarField(b.id)),
      hours: (hours.results as { barber_id: string }[]).filter((h) => h.barber_id === b.id),
      pending: (jobs.results as { barber_id: string; n: number; error: string | null }[]).find((j) => j.barber_id === b.id) ?? null,
    }))),
  })
})

admin.post('/barbers', async (c) => {
  const who = c.get('viewer')
  const b = await body(c)
  const name = v.str(b.name, 'o nome do barbeiro', 40, 2)
  const id = crypto.randomUUID()
  const statements: D1PreparedStatement[] = []
  let userId = who.id
  let link: string | null = null
  if (!b.self) {
    userId = crypto.randomUUID()
    const access = await passwordLink(c.env, userId)
    link = access.path
    statements.push(insertUser(c.env, userId, 'barber', await sealUser(c.env, userId, { name, email: v.email(b.email) })), access.statement)
  }
  statements.push(
    c.env.DB.prepare('INSERT INTO barbers (id, user_id, display_name, created_at) VALUES (?, ?, ?, ?)').bind(id, userId, name, Date.now()),
    ...DEFAULT_HOURS.map((h) => c.env.DB.prepare('INSERT INTO barber_hours (barber_id, weekday, opens, closes) VALUES (?, ?, ?, ?)')
      .bind(id, h.weekday, h.opens, h.closes)),
  )
  try {
    await mutate(c.env, statements, event(who, 'equipe.barbeiro_incluido', 'barber', id, { nome: name }))
  } catch (e) {
    if (violates(e, 'users.')) v.fail(409, 'Este e-mail já tem uma conta.')
    if (violates(e, 'barbers.')) v.fail(409, 'Você já está na equipe.')
    throw e
  }
  return c.json({ id, link }, 201)
})

admin.patch('/barbers/:id', async (c) => {
  const who = c.get('viewer')
  const id = c.req.param('id')
  const b = await body(c)
  const old = await c.env.DB.prepare('SELECT * FROM barbers WHERE id = ?').bind(id)
    .first<{ active: number; calendar_enc: string | null }>()
  if (!old) return v.fail(404, 'Barbeiro não encontrado.')
  const name = v.str(b.name, 'o nome do barbeiro', 40, 2)
  const calendar = b.calendar ? v.email(b.calendar) : null
  const active = b.active ? 1 : 0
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

admin.post('/barbers/:id/calendar-test', async (c) => {
  const id = c.req.param('id')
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

admin.post('/time-off', async (c) => {
  const who = c.get('viewer')
  const b = await body(c)
  if (!isDate(b.from) || !isDate(b.to) || b.to < b.from) return v.fail(400, 'Confira as datas da folga.')
  const id = crypto.randomUUID()
  const barber = b.barberId ? String(b.barberId) : null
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

admin.delete('/time-off/:id', async (c) => {
  const id = c.req.param('id')
  await mutate(c.env, [c.env.DB.prepare('DELETE FROM time_off WHERE id = ?').bind(id)],
    event(c.get('viewer'), 'equipe.folga_removida', 'time_off', id))
  return c.json({ ok: true })
})

// ---------- Serviços ----------

admin.get('/services', async (c) =>
  c.json({ services: (await c.env.DB.prepare('SELECT * FROM services ORDER BY active DESC, sort, name').all()).results }))

admin.put('/services/:id', async (c) => {
  const b = await body(c)
  const id = c.req.param('id') === 'novo' ? crypto.randomUUID() : c.req.param('id')
  const old = await c.env.DB.prepare('SELECT name, price_cents, duration_min, active FROM services WHERE id = ?').bind(id).first()
  if (!old && c.req.param('id') !== 'novo') v.fail(404, 'Serviço não encontrado.')
  if (!['corte', 'barba', 'bigode', 'outro'].includes(b.kind)) v.fail(400, 'Tipo de serviço inválido.')
  const next = {
    name: v.str(b.name, 'o nome do serviço', 50, 2), kind: b.kind as string,
    duration_min: v.int(b.duration_min, 'duração', 5, 480),
    price_cents: b.price_cents === null ? null : v.int(b.price_cents, 'preço', 0, 1_000_000),
    active: b.active ? 1 : 0, sort: v.int(b.sort ?? 99, 'ordem', 0, 999),
  }
  await mutate(c.env, [c.env.DB.prepare(
    `INSERT INTO services (id, name, kind, duration_min, price_cents, active, sort) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
     ON CONFLICT (id) DO UPDATE SET name = ?2, kind = ?3, duration_min = ?4, price_cents = ?5, active = ?6, sort = ?7, provisional = 0`,
  ).bind(id, ...Object.values(next))], event(c.get('viewer'), old ? 'servico.alterado' : 'servico.incluido', 'service', id, { antes: old, depois: next }))
  return c.json({ id })
})

// ---------- Clientes ----------

admin.get('/clients', async (c) => {
  const q = (c.req.query('q') ?? '').trim()
  const offset = Math.max(0, Number(c.req.query('offset')) || 0)
  const base = `SELECT u.*, (SELECT count(*) FROM appointments WHERE client_id = u.id AND status = 'done') AS visits,
    (SELECT max(starts_at) FROM appointments WHERE client_id = u.id AND status = 'done') AS last_visit
    FROM users u WHERE u.role = 'client' AND u.deleted_at IS NULL`
  let query = c.env.DB.prepare(`${base} ORDER BY u.created_at DESC LIMIT 31 OFFSET ?`).bind(offset)
  if (q) {
    const d = v.digits(q)
    query = c.env.DB.prepare(`${base} AND (u.email_idx = ? OR u.cpf_idx = ? OR u.phone_idx = ?) LIMIT 31`).bind(
      await blindIndex(c.env, 'email', q.toLowerCase()), await blindIndex(c.env, 'cpf', d), await blindIndex(c.env, 'phone', d))
  }
  const { results } = await query.all<UserRow & { visits: number; last_visit: number | null }>()
  return c.json({
    more: results.length > 30,
    clients: await Promise.all(results.slice(0, 30).map(async (r) => {
      const { cpf, birth: _birth, ...u } = await openUser(c.env, r)
      return { ...u, cpf: maskCpf(cpf), visits: r.visits, lastVisit: r.last_visit, since: r.created_at }
    })),
  })
})

/** Ver o CPF completo é permitido, mas fica registrado quem viu e quando. */
admin.post('/clients/:id/reveal', async (c) => {
  const row = await c.env.DB.prepare("SELECT * FROM users WHERE id = ? AND role = 'client' AND deleted_at IS NULL").bind(c.req.param('id')).first<UserRow>()
  if (!row) return v.fail(404, 'Cliente não encontrado.')
  await mutate(c.env, [], event(c.get('viewer'), 'cliente.cpf_visualizado', 'user', row.id))
  const { cpf, birth } = await openUser(c.env, row)
  return c.json({ cpf, birth })
})

/** CPF e e-mail só o administrador corrige. O e-mail entra na senha, então trocar exige senha nova. */
admin.patch('/clients/:id', async (c) => {
  const id = c.req.param('id')
  const b = await body(c)
  const row = await c.env.DB.prepare("SELECT * FROM users WHERE id = ? AND role = 'client' AND deleted_at IS NULL").bind(id).first<UserRow>()
  if (!row) return v.fail(404, 'Cliente não encontrado.')
  const old = await openUser(c.env, row)
  const email = v.email(b.email)
  const cpf = b.cpf ? v.cpf(b.cpf) : old.cpf!
  const newEmail = email !== old.email
  const cols: Record<string, string | null> = await sealUser(c.env, id, { email, cpf })
  if (newEmail) Object.assign(cols, { password_salt: null, password_hash: null })
  const access = newEmail ? await passwordLink(c.env, id) : null
  try {
    await mutate(c.env, [
      c.env.DB.prepare(`UPDATE users SET ${Object.keys(cols).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...Object.values(cols), id),
      ...(access ? [c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id), access.statement] : []),
    ], event(c.get('viewer'), 'cliente.dados_corrigidos', 'user', id, { email: newEmail, cpf: cpf !== old.cpf }))
  } catch (e) {
    if (violates(e, 'users.')) v.fail(409, 'Outra conta já usa este e-mail ou CPF.')
    throw e
  }
  return c.json({ link: access?.path ?? null })
})

admin.post('/users/:id/password-link', async (c) => {
  const id = c.req.param('id')
  if (!(await c.env.DB.prepare('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL').bind(id).first())) v.fail(404, 'Conta não encontrada.')
  const { path, statement } = await passwordLink(c.env, id)
  await mutate(c.env, [statement], event(c.get('viewer'), 'conta.link_de_senha', 'user', id))
  return c.json({ link: path })
})

// ---------- Fechamento e auditoria ----------

admin.get('/report', async (c) => {
  const { from, to } = c.req.query()
  if (!isDate(from) || !isDate(to) || to < from) return v.fail(400, 'Confira o período.')
  const [start, end] = [startOfDay(from), startOfDay(nextDate(to))]
  if (end - start > 93 * DAY) v.fail(400, 'Escolha um período de até 3 meses.')
  const offset = Math.max(0, Number(c.req.query('offset')) || 0)
  const range = 'a.starts_at >= ? AND a.starts_at < ?'
  const [barbers, payments, rows] = await c.env.DB.batch([
    c.env.DB.prepare(
      `SELECT b.id, b.display_name AS name, sum(a.status = 'done') AS done, sum(a.status = 'no_show') AS no_show,
         sum(a.status = 'cancelled') AS cancelled, sum(a.status = 'scheduled' AND a.ends_at < ?) AS unclosed,
         coalesce(sum(a.total_cents), 0) AS total
       FROM appointments a JOIN barbers b ON b.id = a.barber_id WHERE ${range} GROUP BY b.id ORDER BY total DESC`,
    ).bind(Date.now(), start, end),
    c.env.DB.prepare(`SELECT payment, count(*) AS n, sum(total_cents) AS total FROM appointments a
      WHERE ${range} AND status = 'done' GROUP BY payment ORDER BY total DESC`).bind(start, end),
    c.env.DB.prepare(`${appointmentList} WHERE ${range} ORDER BY a.starts_at LIMIT 101 OFFSET ?`).bind(start, end, offset),
  ])
  const list = rows.results as unknown as ListedAppointment[]
  return c.json({
    barbers: barbers.results, payments: payments.results, more: list.length > 100,
    appointments: await Promise.all(list.slice(0, 100).map((r) => present(c.env, r, false))),
  })
})

admin.get('/audit', async (c) => {
  const before = Number(c.req.query('before')) || Number.MAX_SAFE_INTEGER
  const entity = c.req.query('entity') || null
  const { results } = await c.env.DB.prepare(
    `SELECT l.*, u.name_enc, b.display_name AS barber FROM audit_log l
     LEFT JOIN users u ON u.id = l.actor_id LEFT JOIN barbers b ON b.user_id = l.actor_id
     WHERE l.seq < ? AND (? IS NULL OR l.entity_id = ?) ORDER BY l.seq DESC LIMIT 51`,
  ).bind(before, entity, entity).all<AuditRow & { name_enc: string | null; barber: string | null }>()
  return c.json({
    more: results.length > 50,
    entries: await Promise.all(results.slice(0, 50).map(async (r) => ({
      seq: r.seq, at: r.at, action: r.action, entity: r.entity, entityId: r.entity_id, data: JSON.parse(r.data),
      role: r.actor_role, actor: r.barber ?? (await openName(c.env, r.actor_id, r.name_enc)) ?? 'Conta excluída',
    }))),
  })
})

admin.get('/audit/verify', async (c) => c.json(await verify(c.env, Math.max(0, Number(c.req.query('after')) || 0))))
