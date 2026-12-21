import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import type { App } from './auth.ts'
import { MIN, type Env } from './config.ts'
import { decrypt, encrypt, fromB64, randomToken, sha256 } from './crypto.ts'

/** O que o Google informa: o código da conta, o nome e o e-mail. Nada mais é pedido. */
export interface GoogleUser { sub: string; email: string; name: string }

export const googleOn = (env: Env) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET)

/** Guarda um dado por alguns minutos no aparelho, cifrado: nada vai para o banco antes do aceite. */
async function keep(c: Context<App>, name: string, value: object, ms: number) {
  setCookie(c, `__Host-${name}`, await encrypt(c.env, JSON.stringify({ ...value, exp: Date.now() + ms }), `cookie.${name}`),
    { path: '/', secure: true, httpOnly: true, sameSite: 'Lax', maxAge: ms / 1000 })
}
async function kept<T>(c: Context<App>, name: string): Promise<T | null> {
  const raw = getCookie(c, `__Host-${name}`)
  const value = raw && await decrypt(c.env, raw, `cookie.${name}`).then(JSON.parse).catch(() => null)
  return value && value.exp > Date.now() ? value : null
}
const drop = (c: Context<App>, name: string) => deleteCookie(c, `__Host-${name}`, { path: '/', secure: true })

export const keepPending = (c: Context<App>, user: GoogleUser) => keep(c, 'google', user, 20 * MIN)
export const pending = (c: Context<App>) => kept<GoogleUser>(c, 'google')
export const dropPending = (c: Context<App>) => drop(c, 'google')

interface Trip { state: string; nonce: string; verifier: string; back: string }
const callback = (c: Context<App>) => `${new URL(c.req.url).origin}/api/google/callback`

export async function authUrl(c: Context<App>, back: string) {
  const trip: Trip = { state: randomToken(), nonce: randomToken(), verifier: randomToken(), back }
  await keep(c, 'ida', trip, 10 * MIN)
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: c.env.GOOGLE_CLIENT_ID!, redirect_uri: callback(c), response_type: 'code', scope: 'openid email profile',
    state: trip.state, nonce: trip.nonce, code_challenge: await sha256(trip.verifier), code_challenge_method: 'S256', prompt: 'select_account',
  })}`
}

/** Volta do Google. O id_token vem direto do servidor deles por HTTPS, então dispensa conferir a assinatura. */
export async function finish(c: Context<App>): Promise<{ user: GoogleUser; back: string } | null> {
  const trip = await kept<Trip>(c, 'ida')
  drop(c, 'ida')
  const { code, state } = c.req.query()
  if (!trip || !code || state !== trip.state) return null
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      code, client_id: c.env.GOOGLE_CLIENT_ID!, client_secret: c.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: callback(c), grant_type: 'authorization_code', code_verifier: trip.verifier,
    }),
  })
  if (!res.ok) {
    console.error('Google recusou o login', res.status, ((await res.json().catch(() => null)) as { error?: string } | null)?.error)
    return null
  }
  const { id_token } = (await res.json()) as { id_token?: string }
  const part = id_token?.split('.')[1]
  if (!part) return null
  const p = JSON.parse(new TextDecoder().decode(fromB64(part.replaceAll('-', '+').replaceAll('_', '/'))))
  if (p.aud !== c.env.GOOGLE_CLIENT_ID || !['https://accounts.google.com', 'accounts.google.com'].includes(p.iss)
    || p.nonce !== trip.nonce || p.exp * 1000 < Date.now() || p.email_verified !== true || !p.sub || !p.email) return null
  return { user: { sub: String(p.sub), email: String(p.email).toLowerCase(), name: String(p.name ?? '') }, back: trip.back }
}
