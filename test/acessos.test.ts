import { beforeEach, describe, expect, it } from 'vitest'
import { at, barberLogin, Browser, CPFS, env, fresh, newClient, PASSWORD, rewind, shop, workday } from './helpers.ts'

beforeEach(fresh)

const week = [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: 780, closes: 1080 }))
const NEW = btoa('n'.repeat(32))

async function setup() {
  const s = await shop('Ana', 'Beto')
  const [ana, beto] = await Promise.all(s.barbers.map((b) => barberLogin(b.link)))
  return { ...s, ana, beto, A: s.barbers[0].id, B: s.barbers[1].id }
}

describe('barbeiro administra só a própria parte', () => {
  it('vê e muda os próprios horários, não os do colega', async () => {
    const { ana, A, B } = await setup()
    const mine = (await ana.get('/staff/barbers')).body.barbers
    expect(mine.map((b: any) => b.id)).toEqual([A])
    expect(mine[0].login).toBeNull()
    expect((await ana.call('PATCH', `/staff/barbers/${B}`, { name: 'X1', hours: week })).status).toBe(404)
    expect((await ana.post(`/staff/barbers/${B}/calendar-test`)).status).toBe(404)
    // Não consegue se desativar nem se reativar: isso é do dono.
    expect((await ana.call('PATCH', `/staff/barbers/${A}`, { name: 'Ana', active: false, hours: week })).status).toBe(200)
    const day = workday()
    const slots = (await ana.get(`/availability?date=${day}&services=corte&barber=${A}`)).body.slots
    expect(slots[0].at).toBe(at(day, '13:00'))
  })

  it('a folga pedida pelo barbeiro vale só para ele', async () => {
    const { admin, ana, beto, A, B } = await setup()
    const day = workday()
    const own = (await ana.post('/staff/time-off', { barberId: B, from: day, to: day })).body.id
    expect(await env.DB.prepare('SELECT barber_id FROM time_off').first()).toEqual({ barber_id: A })
    await ana.post('/staff/time-off', { from: day, to: day }) // sem dizer quem: não fecha a barbearia
    expect((await env.DB.prepare('SELECT count(*) AS n FROM time_off WHERE barber_id IS NULL').first())).toEqual({ n: 0 })
    const all = (await admin.post('/staff/time-off', { from: day, to: day })).body.id
    expect((await beto.call('DELETE', `/staff/time-off/${own}`)).status).toBe(404)
    expect((await ana.call('DELETE', `/staff/time-off/${all}`)).status).toBe(404)
    expect((await beto.get('/staff/barbers')).body.timeOff.map((o: any) => o.id)).toEqual([all])
    expect((await ana.call('DELETE', `/staff/time-off/${own}`)).status).toBe(200)
  })

  it('o fechamento mostra só os atendimentos dele', async () => {
    const { admin, ana, beto } = await setup()
    const day = workday()
    await ana.post('/staff/appointments', { guest: 'Um', services: ['corte'], startsAt: at(day, '11:00') })
    await beto.post('/staff/appointments', { guest: 'Dois', services: ['corte'], startsAt: at(day, '11:00') })
    const names = async (b: Browser) => (await b.get(`/staff/report?from=${day}&to=${day}`)).body
    expect((await names(ana)).appointments.map((a: any) => a.client)).toEqual(['Um'])
    expect((await names(ana)).barbers).toHaveLength(1)
    expect((await names(admin)).appointments).toHaveLength(2)
  })

  it('não alcança nenhuma função do dono', async () => {
    const { ana, A } = await setup()
    const id = (await ana.post('/staff/appointments', { services: ['corte'], startsAt: at(workday(), '11:00') })).body.id
    await ana.post(`/staff/appointments/${id}/cancel`, { note: 'x' })
    const res = await Promise.all([
      ana.get('/admin/clients'), ana.get('/admin/audit'), ana.get('/admin/services'),
      ana.call('PUT', '/admin/services/corte', {}), ana.post('/admin/barbers', { name: 'Novo', email: 'n@n.com' }),
      ana.post(`/admin/barbers/${A}/access`, { email: 'a@a.com' }), ana.post(`/staff/appointments/${id}/reopen`, { note: 'x' }),
    ])
    expect(res.map((r) => r.status)).toEqual(Array(7).fill(403))
  })

  it('corrige o próprio atendimento no mesmo dia, com motivo; depois, só o dono', async () => {
    const { ana, beto } = await setup()
    const now = Math.floor(Date.now() / 9e5) * 9e5
    const { id } = (await ana.post('/staff/appointments', { services: ['corte'], startsAt: now })).body
    const done = { services: ['corte'], totalCents: 4500, payment: 'pix' }
    expect((await ana.post(`/staff/appointments/${id}/complete`, done)).status).toBe(200)
    expect((await ana.post(`/staff/appointments/${id}/complete`, { ...done, payment: 'dinheiro' })).status).toBe(400)
    expect((await beto.post(`/staff/appointments/${id}/complete`, { ...done, note: 'x' })).status).toBe(404)
    expect((await ana.post(`/staff/appointments/${id}/complete`, { ...done, payment: 'dinheiro', note: 'era dinheiro' })).status).toBe(200)
    await rewind(id)
    expect((await ana.post(`/staff/appointments/${id}/complete`, { ...done, note: 'x' })).status).toBe(403)
  })
})

describe('acesso mestre do dono', () => {
  it('reabre cancelado, se o horário ainda estiver livre, e concluído', async () => {
    const { admin, ana } = await setup()
    const startsAt = at(workday(), '11:00')
    const make = async () => (await ana.post('/staff/appointments', { services: ['corte'], startsAt })).body.id
    const id = await make()
    await ana.post(`/staff/appointments/${id}/cancel`, { note: 'engano' })
    const other = await make()
    expect((await admin.post(`/staff/appointments/${id}/reopen`, { note: 'x' })).status).toBe(409)
    await ana.post(`/staff/appointments/${other}/cancel`, { note: 'sai' })
    expect((await admin.post(`/staff/appointments/${id}/reopen`, {})).status).toBe(400)
    expect((await admin.post(`/staff/appointments/${id}/reopen`, { note: 'era engano' })).status).toBe(200)
    expect((await ana.post('/staff/appointments', { services: ['corte'], startsAt })).status).toBe(409)

    await rewind(id)
    await ana.post(`/staff/appointments/${id}/complete`, { services: ['corte'], totalCents: 4500, payment: 'pix' })
    expect((await admin.post(`/staff/appointments/${id}/reopen`, { note: 'cliente errado' })).status).toBe(200)
    expect(await env.DB.prepare('SELECT status, total_cents, payment FROM appointments WHERE id = ?').bind(id).first())
      .toEqual({ status: 'scheduled', total_cents: null, payment: null })
    expect((await admin.get(`/admin/audit?entity=${id}`)).body.entries[0]).toMatchObject({
      action: 'atendimento.reaberto', data: { motivo: 'cliente errado', antes: { situacao: 'done', cobrado: 4500 } },
    })
  })

  it('altera qualquer dado do cliente sem gravar o dado na auditoria', async () => {
    const { admin } = await setup()
    const c = await newClient()
    const { id } = (await admin.get('/admin/clients')).body.clients[0]
    const data = { name: 'Nome Corrigido', phone: '41988887777', email: 'cliente0@exemplo.com' }
    expect((await admin.call('PATCH', `/admin/clients/${id}`, data)).body.link).toBeNull()
    expect((await c.get('/me')).body.user).toMatchObject({ name: 'Nome Corrigido', phone: '41988887777', cpf: CPFS[0], birth: '1990-05-10' })
    expect((await admin.get('/admin/audit')).body.entries[0].data).toEqual({ campos: ['nome', 'celular'] })
  })

  it('troca o acesso do barbeiro e corta o de quem saiu', async () => {
    const { admin, ana, beto, A, B } = await setup()
    expect((await admin.get('/staff/barbers')).body.barbers[0].login).toBe('barbeiro0@exemplo.com')
    const { link } = (await admin.post(`/admin/barbers/${A}/access`, { email: 'ana.nova@exemplo.com' })).body
    expect((await ana.get('/staff/barbers')).status).toBe(401)
    expect((await (await barberLogin(link)).get('/me')).body.user.email).toBe('ana.nova@exemplo.com')
    await admin.call('PATCH', `/staff/barbers/${B}`, { name: 'Beto', active: false, hours: week })
    expect((await beto.get('/staff/barbers')).status).toBe(403)
  })

  it('recupera a própria conta com o código, e só com o e-mail dele', async () => {
    const { admin } = await setup()
    const b = new Browser()
    const ask = { recover: true, token: 'codigo-de-teste', email: 'dono@exemplo.com', password: NEW }
    expect((await b.post('/setup', { ...ask, token: 'errado' })).status).toBe(403)
    expect((await b.post('/setup', { ...ask, email: 'barbeiro0@exemplo.com' })).status).toBe(404)
    expect((await b.post('/setup', ask)).status).toBe(200)
    expect((await b.get('/admin/audit')).body.entries[0].action).toBe('conta.acesso_recuperado')
    expect((await admin.get('/admin/audit')).status).toBe(401)
    expect((await new Browser().post('/login', { email: 'dono@exemplo.com', password: PASSWORD })).status).toBe(401)
  })
})
