import { Hono, type Context } from 'hono'
import { mutate, violates } from '../audit.ts'
import {
  clientIp, endSession, insertUser, openUser, passwordCols, rateLimit, requires, sealUser, startSession, viewer,
  type App, type UserRow,
} from '../auth.ts'
import { CONSENT_VERSION, MIN } from '../config.ts'
import { dropPending, pending, type GoogleUser } from '../google.ts'
import { setReminders } from '../reminders.ts'
import { periods } from '../plans.ts'
import { blindIndex, hashPassword, sameText, sha256 } from '../crypto.ts'
import { body } from '../validate.ts'
import * as v from '../validate.ts'

export const account = new Hono<App>()

async function pendingUser(c: Context<App>): Promise<GoogleUser> {
  return (await pending(c)) ?? v.fail(400, 'O tempo para concluir passou. Entre com o Google de novo.')
}

const taken = () => v.fail(409, 'Já existe uma conta com este e-mail ou CPF. Tente entrar.')

account.get('/me', async (c) => {
  const who = await viewer(c)
  if (!who) return c.json({ user: null })
  const row = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(who.id).first<UserRow>()
  return c.json({ user: { ...(await openUser(c.env, row!)), barberId: who.barberId, reminders: !!row!.reminders_at, periods: await periods(c.env, who.id) } })
})

account.post('/register', async (c) => {
  await rateLimit(c, 'register', clientIp(c), 10, 60 * MIN)
  const b = await body(c)
  if (b.consent !== true) v.fail(400, 'É preciso aceitar o aviso de privacidade.')
  const google = b.google ? await pendingUser(c) : null
  const id = crypto.randomUUID()
  const cols = {
    ...(await sealUser(c.env, id, {
      name: v.str(b.name, 'seu nome', 120, 3), email: google?.email ?? v.email(b.email), phone: v.phone(b.phone),
      cpf: v.cpf(b.cpf), birth: v.birth(b.birth),
    })),
    // Quem vem do Google não cria senha.
    ...(google ? { google_idx: await blindIndex(c.env, 'google', google.sub) } : await passwordCols(c.env, v.derivedPassword(b.password))),
    consent_version: CONSENT_VERSION, consent_at: Date.now(),
  }
  try {
    await mutate(c.env, [insertUser(c.env, id, 'client', cols)],
      { actorId: id, actorRole: 'client', action: 'conta.criada', entity: 'user', entityId: id, data: { aceite: CONSENT_VERSION, google: !!google } })
  } catch (e) {
    if (violates(e, 'users.')) taken()
    throw e
  }
  if (google) dropPending(c)
  await startSession(c, id)
  return c.json({ ok: true }, 201)
})

account.post('/login', async (c) => {
  const b = await body(c)
  const email = v.email(b.email)
  const derived = v.derivedPassword(b.password)
  await rateLimit(c, 'login-ip', clientIp(c), 40, 15 * MIN)
  await rateLimit(c, 'login', email, 8, 15 * MIN)
  const row = await c.env.DB.prepare(
    'SELECT id, role, password_salt, password_hash FROM users WHERE email_idx = ? AND deleted_at IS NULL',
  ).bind(await blindIndex(c.env, 'email', email)).first<{ id: string; role: string; password_salt: string | null; password_hash: string | null }>()
  const hash = await hashPassword(c.env, row?.password_salt ?? 'inexistente', derived)
  if (!row?.password_hash || !sameText(hash, row.password_hash)) return v.fail(401, 'E-mail ou senha não conferem.')
  if (b.google) {
    const google = await pendingUser(c)
    if (google.email !== email) v.fail(400, `Entre com ${google.email} para ligar esta conta ao Google.`)
    try {
      await mutate(c.env, [c.env.DB.prepare('UPDATE users SET google_idx = ? WHERE id = ?').bind(await blindIndex(c.env, 'google', google.sub), row.id)],
        { actorId: row.id, actorRole: row.role, action: 'conta.google_ligado', entity: 'user', entityId: row.id })
    } catch (e) {
      if (violates(e, 'users.')) v.fail(409, 'Esta conta Google já está ligada a outro cadastro.')
      throw e
    }
    dropPending(c)
  }
  await startSession(c, row.id)
  return c.json({ ok: true })
})

account.post('/logout', async (c) => {
  await endSession(c)
  return c.json({ ok: true })
})

/** O navegador precisa do e-mail para derivar a senha nova. */
account.post('/password-link', async (c) => {
  await rateLimit(c, 'link', clientIp(c), 30, 15 * MIN)
  const { token, password } = await body(c)
  const tokenHash = await sha256(String(token))
  const row = await c.env.DB.prepare(
    `SELECT u.* FROM password_links l JOIN users u ON u.id = l.user_id
     WHERE l.token_hash = ? AND l.expires_at > ? AND u.deleted_at IS NULL`,
  ).bind(tokenHash, Date.now()).first<UserRow>()
  if (!row) return v.fail(404, 'Este link venceu ou já foi usado. Peça outro para a barbearia.')
  if (password === undefined) {
    const { name, email } = await openUser(c.env, row)
    return c.json({ name, email })
  }
  const { password_salt, password_hash } = await passwordCols(c.env, v.derivedPassword(password))
  await mutate(c.env, [
    c.env.DB.prepare('UPDATE users SET password_salt = ?, password_hash = ? WHERE id = ?').bind(password_salt, password_hash, row.id),
    c.env.DB.prepare('DELETE FROM password_links WHERE user_id = ?').bind(row.id),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(row.id),
  ], { actorId: row.id, actorRole: row.role, action: 'conta.senha_trocada', entity: 'user', entityId: row.id })
  await startSession(c, row.id)
  return c.json({ ok: true })
})

/**
 * Primeiro acesso do dono. Depois disso, o mesmo código serve para o dono recuperar a própria
 * conta, já que ninguém acima dele pode mandar um link de senha.
 */
account.post('/setup', async (c) => {
  await rateLimit(c, 'setup', clientIp(c), 10, 60 * MIN)
  const b = await body(c)
  if (!c.env.SETUP_TOKEN || !sameText(String(b.token ?? ''), c.env.SETUP_TOKEN)) v.fail(403, 'Código de primeiro acesso inválido.')
  if (b.recover) {
    const owner = await c.env.DB.prepare("SELECT id FROM users WHERE role = 'admin' AND email_idx = ?")
      .bind(await blindIndex(c.env, 'email', v.email(b.email))).first<{ id: string }>()
    if (!owner) return v.fail(404, 'Este e-mail não é o da conta do dono.')
    const { password_salt, password_hash } = await passwordCols(c.env, v.derivedPassword(b.password))
    await mutate(c.env, [
      c.env.DB.prepare('UPDATE users SET password_salt = ?, password_hash = ?, google_idx = NULL WHERE id = ?').bind(password_salt, password_hash, owner.id),
      c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(owner.id),
    ], { actorId: owner.id, actorRole: 'admin', action: 'conta.acesso_recuperado', entity: 'user', entityId: owner.id })
    await startSession(c, owner.id)
    return c.json({ ok: true })
  }
  const id = crypto.randomUUID()
  const cols = {
    ...(await sealUser(c.env, id, { name: v.str(b.name, 'seu nome', 120, 3), email: v.email(b.email), phone: v.phone(b.phone) })),
    ...(await passwordCols(c.env, v.derivedPassword(b.password))),
  }
  if (await c.env.DB.prepare("SELECT 1 FROM users WHERE role = 'admin'").first()) v.fail(409, 'O primeiro acesso já foi feito.')
  try {
    await mutate(c.env, [insertUser(c.env, id, 'admin', cols)],
      { actorId: id, actorRole: 'admin', action: 'conta.primeiro_acesso', entity: 'user', entityId: id })
  } catch (e) {
    if (violates(e, 'users.')) taken()
    throw e
  }
  await startSession(c, id)
  return c.json({ ok: true }, 201)
})

account.patch('/me', requires(), async (c) => {
  const { id, role } = c.get('viewer')
  const b = await body(c)
  const cols = await sealUser(c.env, id, {
    name: v.str(b.name, 'seu nome', 120, 3), phone: v.phone(b.phone),
    ...(role === 'client' ? { birth: v.birth(b.birth) } : {}),
  })
  await mutate(c.env, [
    c.env.DB.prepare(`UPDATE users SET ${Object.keys(cols).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
      .bind(...Object.values(cols), id),
  ], { actorId: id, actorRole: role, action: 'conta.dados_alterados', entity: 'user', entityId: id })
  return c.json({ ok: true })
})

account.put('/me/reminders', requires(), async (c) => {
  await setReminders(c.env, c.get('viewer'), (await body(c)).on === true)
  return c.json({ ok: true })
})

/** LGPD: a pessoa leva uma cópia de tudo o que guardamos sobre ela. */
account.get('/me/export', requires(), async (c) => {
  const { id } = c.get('viewer')
  const row = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow & { consent_at: number; consent_version: string }>()
  const { results } = await c.env.DB.prepare(
    `SELECT a.id, a.starts_at, a.status, a.total_cents, a.payment, b.display_name AS barber,
       (SELECT group_concat(service_name, ' + ' ORDER BY rowid) FROM appointment_items WHERE appointment_id = a.id
        AND revision = CASE a.status WHEN 'done' THEN a.revision ELSE 1 END) AS services
     FROM appointments a JOIN barbers b ON b.id = a.barber_id WHERE a.client_id = ? ORDER BY a.starts_at`,
  ).bind(id).all()
  const { results: paid } = await c.env.DB.prepare(
    'SELECT plan_name, amount_cents, payment, starts_at, ends_at, created_at, voided_at FROM plan_payments WHERE client_id = ? ORDER BY created_at',
  ).bind(id).all()
  c.header('content-disposition', 'attachment; filename="meus-dados.json"')
  return c.json({
    conta: await openUser(c.env, row!), criada_em: row!.created_at,
    aceite_privacidade: { versao: row!.consent_version, em: row!.consent_at }, lembrete_whatsapp_autorizado_em: row!.reminders_at, agendamentos: results, assinatura: paid,
  })
})

/** Apaga os dados pessoais. O histórico de atendimentos fica, sem dizer de quem era. */
account.delete('/me', requires('client'), async (c) => {
  const { id, role } = c.get('viewer')
  const open = await c.env.DB.prepare("SELECT 1 FROM appointments WHERE client_id = ? AND status = 'scheduled'").bind(id).first()
  if (open) v.fail(409, 'Cancele seus horários em aberto antes de excluir a conta.')
  await mutate(c.env, [
    c.env.DB.prepare(
      `UPDATE users SET deleted_at = ?, name_enc = NULL, email_enc = NULL, phone_enc = NULL, cpf_enc = NULL, birth_enc = NULL,
       email_idx = NULL, phone_idx = NULL, cpf_idx = NULL, google_idx = NULL, password_salt = NULL, password_hash = NULL, reminders_at = NULL WHERE id = ?`,
    ).bind(Date.now(), id),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM password_links WHERE user_id = ?').bind(id),
  ], { actorId: id, actorRole: role, action: 'conta.excluida', entity: 'user', entityId: id })
  await endSession(c)
  return c.json({ ok: true })
})
