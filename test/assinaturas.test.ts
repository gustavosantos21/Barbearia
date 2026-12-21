import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextMonth } from '../worker/plans.ts'
import { localDate, nextDate, startOfDay } from '../worker/time.ts'
import { at, barberLogin, Browser, CPFS, env, fresh, newClient, PASSWORD, rewind, shop, workday } from './helpers.ts'

beforeEach(fresh)
afterEach(() => vi.restoreAllMocks())
const today = () => localDate(Date.now())

async function setup() {
  const s = await shop('Ana', 'Beto')
  const client = await newClient()
  const { id } = (await s.admin.get('/admin/clients')).body.clients[0]
  const pay = (extra: object = {}) => s.admin.post(`/admin/clients/${id}/plan`, { planId: 'corte', amountCents: 8990, payment: 'pix', ...extra })
  return { ...s, client, id, pay, ana: await barberLogin(s.barbers[0].link) }
}

describe('assinatura', () => {
  it('soma um mês respeitando o fim do mês', () => {
    expect([nextMonth('2026-12-21'), nextMonth('2027-01-31'), nextMonth('2028-01-31')]).toEqual(['2027-01-21', '2027-02-28', '2028-02-29'])
  })

  it('o pagamento libera um mês e o seguinte emenda; só o último pode ser estornado', async () => {
    const { admin, client, id, pay } = await setup()
    const first = (await pay()).body
    expect(first).toMatchObject({ starts_at: startOfDay(today()), ends_at: startOfDay(nextMonth(today())) })
    const second = (await pay({ planId: 'completo', amountCents: 15990 })).body
    expect(second.starts_at).toBe(first.ends_at)
    expect((await client.get('/me')).body.user.periods.map((p: any) => p.name)).toEqual(['Corte e barba ilimitado', 'Corte ilimitado'])
    expect((await admin.post(`/admin/plan-payments/${first.id}/void`, { note: 'x' })).status).toBe(409)
    expect((await admin.post(`/admin/plan-payments/${second.id}/void`, {})).status).toBe(400)
    expect((await admin.post(`/admin/plan-payments/${second.id}/void`, { note: 'engano' })).status).toBe(200)
    expect((await admin.get('/admin/subscribers')).body.subscribers).toMatchObject([{ id, plan: 'Corte ilimitado', name: 'Leandro Cliente 0' }])
    await expect(env.DB.prepare('DELETE FROM plan_payments').run()).rejects.toThrow()
    expect((await admin.get('/admin/audit')).body.entries[0]).toMatchObject({ action: 'assinatura.estornada', data: { motivo: 'engano' } })
  })

  it('valor diferente pede motivo, e dois toques não viram dois meses com a mesma data', async () => {
    const { pay } = await setup()
    expect((await pay({ amountCents: 5000 })).status).toBe(400)
    expect((await pay({ payment: 'plano' })).status).toBe(400)
    expect((await pay({ from: today() })).status).toBe(201)
    expect((await pay({ from: today() })).status).toBe(409)
  })

  it('corta quantas vezes quiser sem pagar, e o que está fora do plano é cobrado', async () => {
    const { admin, client, ana, barbers, pay } = await setup()
    await pay({ from: localDate(Date.now() - 25 * 864e5) }) // alcança a data dos atendimentos no passado
    const day = workday()
    const make = async (h: string, services: string[]) => {
      const { id } = (await client.post('/appointments', { services, barberId: barbers[0].id, startsAt: at(day, h) })).body
      await rewind(id)
      return id
    }
    for (const h of ['10:00', '11:00']) {
      const id = await make(h, ['corte'])
      expect((await ana.post(`/staff/appointments/${id}/complete`, { services: ['corte'], totalCents: 0, payment: 'pix' })).status).toBe(200)
    }
    const id = await make('12:00', ['corte', 'barba'])
    expect((await ana.post(`/staff/appointments/${id}/complete`, { services: ['corte', 'barba'], totalCents: 0, payment: 'pix' })).status).toBe(400)
    expect((await ana.post(`/staff/appointments/${id}/complete`, { services: ['corte', 'barba'], totalCents: 3500, payment: 'pix' })).status).toBe(200)
    const past = localDate(Date.parse(`${day}T15:00:00Z`) - 20 * 864e5)
    const r = (await admin.get(`/staff/report?from=${past}&to=${today()}`)).body
    expect(r.barbers).toMatchObject([{ done: 3, by_plan: 3, total: 3500 }])
    expect(r.payments).toEqual([{ payment: 'pix', n: 1, total: 3500 }, { payment: 'plano', n: 2, total: 0 }])
    expect(r.club).toEqual({ n: 1, total: 8990 })
    expect((await ana.get(`/staff/report?from=${past}&to=${today()}`)).body.club).toBeNull()
    expect(r.appointments[2].plan).toEqual({ name: 'Corte ilimitado', services: ['corte'] })
  })

  it('assinatura vencida cobra normalmente', async () => {
    const { client, ana, barbers, pay } = await setup()
    await pay({ from: localDate(Date.now() - 60 * 864e5) })
    const { id } = (await client.post('/appointments', { services: ['corte'], barberId: barbers[0].id, startsAt: at(workday(), '10:00') })).body
    await rewind(id)
    expect((await ana.post(`/staff/appointments/${id}/complete`, { services: ['corte'], totalCents: 0, payment: 'pix' })).status).toBe(400)
    expect((await ana.post(`/staff/appointments/${id}/complete`, { services: ['corte'], totalCents: 4500, payment: 'pix' })).status).toBe(200)
  })

  it('encaixe de assinante é ligado ao cadastro, e o barbeiro não mexe em assinatura', async () => {
    const { ana, id, pay } = await setup()
    await pay()
    expect((await ana.post('/staff/find-client', { q: '41 90000-0000' })).status).toBe(404)
    const found = (await ana.post('/staff/find-client', { q: '529.982.247-25' })).body
    expect(found).toEqual({ id, name: 'Leandro Cliente 0', covered: ['corte'] })
    const now = Math.floor(Date.now() / 9e5) * 9e5
    const a = (await ana.post('/staff/appointments', { clientId: id, services: ['corte'], startsAt: now })).body
    expect((await ana.post(`/staff/appointments/${a.id}/complete`, { services: ['corte'], totalCents: 0, payment: 'plano' })).status).toBe(200)
    const res = await Promise.all([ana.get('/admin/subscribers'), ana.get('/admin/plans'), ana.post(`/admin/clients/${id}/plan`, {}), ana.call('PUT', '/admin/plans/corte', {})])
    expect(res.map((r) => r.status)).toEqual([403, 403, 403, 403])
  })

  it('mudar o plano não altera o que já foi pago', async () => {
    const { admin, client, pay } = await setup()
    await pay()
    expect((await admin.call('PUT', '/admin/plans/corte', { name: 'Corte ilimitado', price_cents: 9900, services: ['corte', 'bigode'], active: true })).status).toBe(200)
    expect((await client.get('/me')).body.user.periods[0].services).toEqual(['corte'])
    expect((await client.get('/public')).body.plans[0]).toEqual({ id: 'corte', name: 'Corte ilimitado', price_cents: 9900, services: ['corte', 'bigode'] })
  })
})

describe('semana da agenda', () => {
  it('traz sete dias, com domingo e feriado de folga', async () => {
    const { admin, ana } = await setup()
    let monday = nextDate(today())
    while (new Date(`${monday}T00:00:00Z`).getUTCDay() !== 1) monday = nextDate(monday)
    await admin.post('/staff/time-off', { from: monday, to: monday, reason: 'Feriado' })
    await ana.post('/staff/appointments', { services: ['corte'], startsAt: at(nextDate(monday), '10:00') })
    const { days, appointments } = (await ana.get(`/staff/agenda?date=${monday}&days=7`)).body
    expect(appointments).toHaveLength(1)
    expect(days).toHaveLength(7)
    expect(days[0]).toEqual({ date: monday, opens: null, closes: null, reason: 'Feriado' })
    expect(days[1]).toMatchObject({ opens: 600, closes: 1200 })
    expect(days[5]).toMatchObject({ opens: 540, closes: 1140 })
    expect(days[6]).toMatchObject({ opens: null, reason: null })
  })
})

describe('entrar com o Google', () => {
  const on = { ...env, GOOGLE_CLIENT_ID: 'site', GOOGLE_CLIENT_SECRET: 'segredo' }
  class Tab {
    jar = new Map<string, string>()
    async go(method: string, path: string, body?: unknown) {
      const { default: worker } = await import('../worker/index.ts')
      const { createExecutionContext, waitOnExecutionContext } = await import('cloudflare:test')
      const ctx = createExecutionContext()
      const res = await worker.fetch(new Request(`https://barbearia.test/api${path}`, {
        method, redirect: 'manual', body: body ? JSON.stringify(body) : undefined,
        headers: { origin: 'https://barbearia.test', cookie: [...this.jar].map((x) => x.join('=')).join('; ') },
      }), on, ctx)
      await waitOnExecutionContext(ctx)
      for (const c of res.headers.getSetCookie()) { const [, k, val] = /^([^=]+)=([^;]*)/.exec(c)!; if (val) this.jar.set(k, val); else this.jar.delete(k) }
      return { status: res.status, to: res.headers.get('location'), body: res.headers.get('content-type')?.includes('json') ? await res.json() as any : null }
    }
    /** Faz o papel do Google: devolve o token com os dados pedidos. */
    async google(person: object, change: (claims: any) => void = () => {}) {
      const url = new URL((await this.go('GET', '/google/start?back=/agendar')).to!)
      expect(url.searchParams.get('scope')).toBe('openid email profile')
      const claims = { aud: 'site', iss: 'https://accounts.google.com', nonce: url.searchParams.get('nonce'), exp: Date.now() / 1000 + 60, email_verified: true, ...person }
      change(claims)
      const payload = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(claims)))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ id_token: `a.${payload}.b` }))
      return this.go('GET', `/google/callback?code=x&state=${url.searchParams.get('state')}`)
    }
  }
  const joao = { sub: '123', email: 'joao@gmail.com', name: 'João Teste' }
  const rest = { google: true, name: 'João Teste', phone: '41999990005', cpf: CPFS[1], birth: '1990-01-01', consent: true }

  it('pede os dados que faltam e o aceite antes de criar a conta', async () => {
    const t = new Tab()
    expect((await t.google(joao)).to).toBe('/criar-conta?google=novo&volta=agendar')
    expect(await env.DB.prepare('SELECT count(*) AS n FROM users').first()).toEqual({ n: 0 })
    expect((await t.go('GET', '/google/pending')).body).toEqual({ name: 'João Teste', email: 'joao@gmail.com' })
    expect((await t.go('POST', '/register', { ...rest, consent: false })).status).toBe(400)
    expect((await t.go('POST', '/register', { ...rest, email: 'outro@x.com' })).status).toBe(201)
    expect((await t.go('GET', '/me')).body.user.email).toBe('joao@gmail.com')
    const again = new Tab()
    expect((await again.google(joao)).to).toBe('/agendar')
    expect((await again.go('GET', '/me')).body.user.name).toBe('João Teste')
  })

  it('conta antiga com o mesmo e-mail só é ligada com a senha dela', async () => {
    await newClient()
    const t = new Tab()
    const person = { ...joao, email: 'cliente0@exemplo.com' }
    expect((await t.google(person)).to).toBe('/entrar?google=ligar&volta=agendar')
    expect((await t.go('GET', '/me')).body.user).toBeNull()
    expect((await t.go('POST', '/login', { google: true, email: 'cliente0@exemplo.com', password: btoa('z'.repeat(32)) })).status).toBe(401)
    expect((await t.go('POST', '/login', { google: true, email: 'cliente0@exemplo.com', password: PASSWORD })).status).toBe(200)
    expect((await new Tab().google(person)).to).toBe('/agendar')
  })

  it('recusa resposta forjada, e-mail não confirmado e volta sem ida', async () => {
    for (const bad of [(c: any) => { c.nonce = 'x' }, (c: any) => { c.aud = 'outro' }, (c: any) => { c.email_verified = false }, (c: any) => { c.exp = 1 }])
      expect((await new Tab().google(joao, bad)).to).toBe('/entrar?google=erro')
    expect((await new Tab().go('GET', '/google/callback?code=x&state=y')).to).toBe('/entrar?google=erro')
    expect((await new Tab().go('POST', '/register', rest)).status).toBe(400)
  })

  it('fica desligado sem as chaves', async () => {
    expect((await new Browser().get('/public')).body.google).toBe(false)
  })
})
