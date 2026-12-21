import { Hono } from 'hono'
import { event, mutate, verify, violates, type AuditRow } from '../audit.ts'
import { insertUser, maskCpf, openName, openUser, passwordLink, rateLimit, requires, sealUser, type App, type UserRow } from '../auth.ts'
import { DEFAULT_HOURS, MIN } from '../config.ts'
import { blindIndex } from '../crypto.ts'
import { remindersOn, sendTest } from '../reminders.ts'
import { body } from '../validate.ts'
import * as v from '../validate.ts'

export const admin = new Hono<App>()
admin.use(requires('admin'))

// ---------- Equipe ----------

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

/** Link de senha do barbeiro, trocando o e-mail de acesso se ele mudou. */
admin.post('/barbers/:id/access', async (c) => {
  const row = await c.env.DB.prepare("SELECT u.* FROM users u JOIN barbers b ON b.user_id = u.id WHERE b.id = ? AND u.role = 'barber'")
    .bind(c.req.param('id')).first<UserRow>()
  if (!row) return v.fail(404, 'Barbeiro não encontrado.')
  const email = v.email((await body(c)).email)
  const changed = email !== (await openUser(c.env, row)).email
  const { path, statement } = await passwordLink(c.env, row.id)
  const cols = changed ? await sealUser(c.env, row.id, { email }) : null
  try {
    await mutate(c.env, [
      ...(cols ? [
        c.env.DB.prepare('UPDATE users SET email_enc = ?, email_idx = ?, password_salt = NULL, password_hash = NULL, google_idx = NULL WHERE id = ?')
          .bind(cols.email_enc, cols.email_idx, row.id),
        c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(row.id),
        c.env.DB.prepare('DELETE FROM password_links WHERE user_id = ?').bind(row.id),
      ] : []),
      statement,
    ], event(c.get('viewer'), 'equipe.acesso', 'user', row.id, { email: changed }))
  } catch (e) {
    if (violates(e, 'users.')) v.fail(409, 'Este e-mail já tem uma conta.')
    throw e
  }
  return c.json({ link: path })
})

// ---------- Lembretes no WhatsApp ----------

admin.get('/reminders', async (c) => {
  const row = await c.env.DB.prepare(
    `SELECT error FROM reminders WHERE status = 'waiting' AND error IS NOT NULL AND starts_at > ? ORDER BY next_at DESC LIMIT 1`,
  ).bind(Date.now()).first<{ error: string }>()
  return c.json({ on: remindersOn(c.env), error: row?.error ?? null })
})

/** Manda um lembrete de exemplo para o celular do próprio dono. */
admin.post('/reminders/test', async (c) => {
  const who = c.get('viewer')
  if (!remindersOn(c.env)) v.fail(400, 'O WhatsApp ainda não foi configurado na hospedagem.')
  await rateLimit(c, 'reminder-test', who.id, 10, 60 * MIN)
  const me = await openUser(c.env, (await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(who.id).first<UserRow>())!)
  if (!me.phone) return v.fail(400, 'Cadastre seu celular em Minha conta.')
  await sendTest(c.env, me.name, me.phone).catch((e) => v.fail(502, (e as Error).message))
  // A conta voltou a funcionar: tenta já o que estava esperando.
  await c.env.DB.prepare("UPDATE reminders SET next_at = ? WHERE status = 'waiting' AND error IS NOT NULL").bind(Date.now()).run()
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
    (SELECT max(starts_at) FROM appointments WHERE client_id = u.id AND status = 'done') AS last_visit,
    (SELECT json_object('name', plan_name, 'ends_at', ends_at) FROM plan_payments WHERE client_id = u.id AND voided_at IS NULL ORDER BY starts_at DESC LIMIT 1) AS plan
    FROM users u WHERE u.role = 'client' AND u.deleted_at IS NULL`
  let query = c.env.DB.prepare(`${base} ORDER BY u.created_at DESC LIMIT 31 OFFSET ?`).bind(offset)
  if (q) {
    const d = v.digits(q)
    query = c.env.DB.prepare(`${base} AND (u.email_idx = ? OR u.cpf_idx = ? OR u.phone_idx = ?) LIMIT 31`).bind(
      await blindIndex(c.env, 'email', q.toLowerCase()), await blindIndex(c.env, 'cpf', d), await blindIndex(c.env, 'phone', d))
  }
  const { results } = await query.all<UserRow & { visits: number; last_visit: number | null; plan: string | null }>()
  return c.json({
    more: results.length > 30,
    clients: await Promise.all(results.slice(0, 30).map(async (r) => {
      const { cpf, birth: _birth, ...u } = await openUser(c.env, r)
      return { ...u, cpf: maskCpf(cpf), visits: r.visits, lastVisit: r.last_visit, since: r.created_at, plan: r.plan ? JSON.parse(r.plan) : null }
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

/** O dono corrige qualquer dado do cliente. O e-mail entra na senha, então trocar exige senha nova. */
admin.patch('/clients/:id', async (c) => {
  const id = c.req.param('id')
  const b = await body(c)
  const row = await c.env.DB.prepare("SELECT * FROM users WHERE id = ? AND role = 'client' AND deleted_at IS NULL").bind(id).first<UserRow>()
  if (!row) return v.fail(404, 'Cliente não encontrado.')
  const old = await openUser(c.env, row)
  const email = v.email(b.email)
  const cpf = b.cpf ? v.cpf(b.cpf) : old.cpf!
  const name = v.str(b.name, 'o nome', 120, 3)
  const phone = v.phone(b.phone)
  const birth = b.birth ? v.birth(b.birth) : old.birth!
  const newEmail = email !== old.email
  const cols: Record<string, string | null> = await sealUser(c.env, id, { name, phone, birth, email, cpf })
  if (newEmail) Object.assign(cols, { password_salt: null, password_hash: null, google_idx: null })
  const access = newEmail ? await passwordLink(c.env, id) : null
  try {
    await mutate(c.env, [
      c.env.DB.prepare(`UPDATE users SET ${Object.keys(cols).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...Object.values(cols), id),
      ...(access ? [c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id), access.statement] : []),
    ], event(c.get('viewer'), 'cliente.dados_corrigidos', 'user', id, {
      campos: Object.entries({ nome: name !== old.name, celular: phone !== old.phone, nascimento: birth !== old.birth, 'e-mail': newEmail, cpf: cpf !== old.cpf }).filter((x) => x[1]).map((x) => x[0]),
    }))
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

// ---------- Auditoria ----------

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
