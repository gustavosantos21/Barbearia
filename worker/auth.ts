import type { Context, MiddlewareHandler } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { DAY, RULES, type Env } from './config.ts'
import { blindIndex, decryptOr, encrypt, hashPassword, mac, randomToken, sha256 } from './crypto.ts'
import { fail } from './validate.ts'

export type Role = 'client' | 'barber' | 'admin'
export interface Viewer { id: string; role: Role; barberId: string | null }
export type App = { Bindings: Env; Variables: { viewer: Viewer } }

const COOKIE = '__Host-sessao'

export async function startSession(c: Context<App>, userId: string) {
  const token = randomToken()
  await c.env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256(token), userId, Date.now() + RULES.sessionDays * DAY).run()
  setCookie(c, COOKIE, token, {
    path: '/', secure: true, httpOnly: true, sameSite: 'Lax', maxAge: (RULES.sessionDays * DAY) / 1000,
  })
}

export async function endSession(c: Context<App>) {
  const token = getCookie(c, COOKIE)
  if (token) await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run()
  deleteCookie(c, COOKIE, { path: '/', secure: true })
}

export async function viewer(c: Context<App>): Promise<Viewer | null> {
  const token = getCookie(c, COOKIE)
  if (!token) return null
  return c.env.DB.prepare(
    `SELECT u.id, u.role, b.id AS barberId FROM sessions s JOIN users u ON u.id = s.user_id
     LEFT JOIN barbers b ON b.user_id = u.id AND b.active = 1
     WHERE s.token_hash = ? AND s.expires_at > ? AND u.deleted_at IS NULL`,
  ).bind(await sha256(token), Date.now()).first<Viewer>()
}

export const requires = (...roles: Role[]): MiddlewareHandler<App> => async (c, next) => {
  const v = await viewer(c)
  if (!v) return fail(401, 'Entre na sua conta para continuar.')
  if (roles.length && !roles.includes(v.role)) return fail(403, 'Sua conta não tem acesso a esta área.')
  c.set('viewer', v)
  await next()
}

/** Conta mais uma vez e devolve o total dentro da janela. */
export async function hit(env: Env, scope: string, subject: string, windowMs: number) {
  const now = Date.now()
  const key = await mac(env, 'rate', `${scope}:${subject}`)
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (key, resets_at, hits) VALUES (?1, ?2, 1)
     ON CONFLICT (key) DO UPDATE SET
       hits = CASE WHEN resets_at <= ?3 THEN 1 ELSE hits + 1 END,
       resets_at = CASE WHEN resets_at <= ?3 THEN ?2 ELSE resets_at END
     RETURNING hits`,
  ).bind(key, now + windowMs, now).first<{ hits: number }>()
  return row!.hits
}
export async function rateLimit(c: Context<App>, scope: string, subject: string, max: number, windowMs: number) {
  if ((await hit(c.env, scope, subject, windowMs)) > max) fail(429, 'Muitas tentativas. Espere alguns minutos e tente de novo.')
}
export const clientIp = (c: Context<App>) => c.req.header('cf-connecting-ip') ?? 'local'

export interface UserRow {
  id: string; role: Role; name_enc: string | null; email_enc: string | null; phone_enc: string | null
  cpf_enc: string | null; birth_enc: string | null; created_at: number; deleted_at: number | null; reminders_at: number | null
}

const field = (id: string, name: string) => `users.${name}:${id}`

export async function openUser(env: Env, u: UserRow) {
  const [name, email, phone, cpf, birth] = await Promise.all([
    decryptOr(env, u.name_enc, field(u.id, 'name')),
    decryptOr(env, u.email_enc, field(u.id, 'email')),
    decryptOr(env, u.phone_enc, field(u.id, 'phone')),
    decryptOr(env, u.cpf_enc, field(u.id, 'cpf')),
    decryptOr(env, u.birth_enc, field(u.id, 'birth')),
  ])
  return { id: u.id, role: u.role, name: name ?? 'Conta excluída', email, phone, cpf, birth }
}

export const openName = async (env: Env, id: string | null, nameEnc: string | null) =>
  id && nameEnc ? decryptOr(env, nameEnc, field(id, 'name')) : null
export const openPhone = async (env: Env, id: string | null, phoneEnc: string | null) =>
  id && phoneEnc ? decryptOr(env, phoneEnc, field(id, 'phone')) : null

export const openEmail = async (env: Env, id: string | null, emailEnc: string | null) =>
  id && emailEnc ? decryptOr(env, emailEnc, field(id, 'email')) : null

export const maskCpf = (cpf: string | null) => (cpf ? `***.***.${cpf.slice(6, 9)}-**` : null)

export interface PersonalData { name?: string; email?: string; phone?: string; cpf?: string; birth?: string }

/** Colunas cifradas, e os índices de busca, para gravar. */
export async function sealUser(env: Env, id: string, data: PersonalData) {
  const cols: Record<string, string> = {}
  for (const key of ['name', 'email', 'phone', 'cpf', 'birth'] as const) {
    const value = data[key]
    if (value === undefined) continue
    cols[`${key}_enc`] = await encrypt(env, value, field(id, key))
    if (key === 'email' || key === 'phone' || key === 'cpf') cols[`${key}_idx`] = await blindIndex(env, key, value)
  }
  return cols
}

export function insertUser(env: Env, id: string, role: Role, cols: Record<string, string | number>) {
  const all: Record<string, string | number> = { id, role, created_at: Date.now(), ...cols }
  const names = Object.keys(all)
  return env.DB.prepare(`INSERT INTO users (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`)
    .bind(...Object.values(all))
}

export async function passwordCols(env: Env, derived: string) {
  const password_salt = randomToken()
  return { password_salt, password_hash: await hashPassword(env, password_salt, derived) }
}

/** Link de uso único para criar ou trocar a senha. O dono envia pelo WhatsApp. */
export async function passwordLink(env: Env, userId: string) {
  const token = randomToken()
  const statement = env.DB.prepare('INSERT INTO password_links (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256(token), userId, Date.now() + 2 * DAY)
  return { path: `/senha#${token}`, statement }
}
