import { applyD1Migrations, createExecutionContext, reset, waitOnExecutionContext } from 'cloudflare:test'
import { env as raw } from 'cloudflare:workers'
import worker from '../worker/index.ts'
import type { Env } from '../worker/config.ts'
import { DAY } from '../worker/config.ts'
import { localDate, startOfDay, weekday } from '../worker/time.ts'

export const env = raw as unknown as Env & { MIGRATIONS: Parameters<typeof applyD1Migrations>[1] }

export async function fresh() {
  await reset()
  await applyD1Migrations(env.DB, env.MIGRATIONS)
}

export const PASSWORD = btoa('x'.repeat(32))

export class Browser {
  cookie = ''
  constructor(public environment: Env = env) {}
  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const ctx = createExecutionContext()
    const res = await worker.fetch(new Request(`https://barbearia.test/api${path}`, {
      method,
      headers: { origin: 'https://barbearia.test', 'content-type': 'application/json', cookie: this.cookie, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }), this.environment, ctx)
    await waitOnExecutionContext(ctx)
    const set = res.headers.get('set-cookie')
    if (set) this.cookie = set.split(';')[0]
    return { status: res.status, body: (await res.json()) as any, setCookie: set }
  }
  get = (path: string) => this.call('GET', path)
  post = (path: string, body: unknown = {}) => this.call('POST', path, body)
}

export const CPFS = ['52998224725', '11144477735', '12345678909']
export async function newClient(n = 0) {
  const b = new Browser()
  const res = await b.post('/register', {
    name: `Leandro Cliente ${n}`, email: `cliente${n}@exemplo.com`, phone: `4199999000${n}`,
    cpf: CPFS[n], birth: '1990-05-10', password: PASSWORD, consent: true,
  })
  return Object.assign(b, { res })
}

export async function shop(...names: string[]) {
  const admin = new Browser()
  await admin.post('/setup', { token: 'codigo-de-teste', name: 'Dono Santos', email: 'dono@exemplo.com', phone: '41999990099', password: PASSWORD })
  await env.DB.prepare('UPDATE services SET provisional = 0').run() // o dono já confirmou os preços
  const barbers: { id: string; link: string }[] = []
  for (const [i, name] of names.entries())
    barbers.push((await admin.post('/admin/barbers', { name, email: `barbeiro${i}@exemplo.com` })).body)
  return { admin, barbers }
}

export async function barberLogin(link: string) {
  const b = new Browser()
  await b.post('/password-link', { token: link.split('#')[1], password: PASSWORD })
  return b
}

/** Próximo dia útil a partir de depois de amanhã. */
export function workday(skip = 0) {
  let t = Date.now() + 2 * DAY
  for (;; t += DAY) {
    const d = localDate(t)
    if (weekday(d) !== 0 && skip-- === 0) return d
  }
}
export const at = (date: string, hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return startOfDay(date) + (h * 60 + m) * 60_000
}
/** Leva um agendamento para o passado, para poder encerrá-lo. */
export const rewind = (id: string) =>
  env.DB.prepare('UPDATE appointments SET starts_at = starts_at - ?1, ends_at = ends_at - ?1 WHERE id = ?2').bind(20 * DAY, id).run()
