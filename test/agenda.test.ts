import { beforeEach, describe, expect, it } from 'vitest'
import { DAY } from '../worker/config.ts'
import { at, barberLogin, env, fresh, newClient, rewind, shop, workday } from './helpers.ts'

beforeEach(fresh)

const slots = async (b: { get: (p: string) => Promise<any> }, date: string, services = 'corte', barber = 'any') =>
  (await b.get(`/availability?date=${date}&services=${services}&barber=${barber}`)).body.slots as { at: number; barbers: string[] }[]

describe('horários', () => {
  it('soma os serviços, bloqueia o período e devolve ao cancelar', async () => {
    const { barbers } = await shop('Rafa')
    const c = await newClient()
    const day = workday()
    const start = at(day, '14:00')
    const { status, body } = await c.post('/appointments', { services: ['corte', 'barba'], barberId: barbers[0].id, startsAt: start })
    expect(status).toBe(201)
    // 45 + 30 min: ocupa das 14:00 às 15:15.
    const free = (await slots(c, day)).map((s) => s.at)
    expect(free).toContain(at(day, '13:15'))
    expect(free).not.toContain(at(day, '13:30'))
    expect(free).not.toContain(at(day, '15:00'))
    expect(free).toContain(at(day, '15:15'))
    expect((await c.post(`/appointments/${body.id}/cancel`)).status).toBe(200)
    expect((await slots(c, day)).map((s) => s.at)).toContain(start)
  })

  it('dois clientes ao mesmo tempo: só um leva o horário', async () => {
    const { barbers } = await shop('Rafa')
    const clients = await Promise.all([newClient(0), newClient(1), newClient(2)])
    const startsAt = at(workday(), '11:00')
    const res = await Promise.all(clients.map((c) => c.post('/appointments', { services: ['corte'], barberId: barbers[0].id, startsAt })))
    expect(res.map((r) => r.status).sort()).toEqual([201, 409, 409])
  })

  it('"qualquer barbeiro" escolhe quem está mais livre', async () => {
    const { barbers } = await shop('Ana', 'Beto')
    const c = await newClient()
    const day = workday()
    await c.post('/appointments', { services: ['corte'], barberId: barbers[0].id, startsAt: at(day, '10:00') })
    await c.post('/appointments', { services: ['corte'], barberId: 'any', startsAt: at(day, '15:00') })
    const mine = (await c.get('/appointments')).body.appointments
    expect(mine.find((a: any) => a.starts_at === at(day, '15:00')).barber).toBe('Beto')
  })

  it('respeita folga, pausa, passado e limite de dias', async () => {
    const { admin, barbers } = await shop('Rafa')
    const day = workday()
    const hours = [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: 600, closes: 1200, break_start: 720, break_end: 780 }))
    expect((await admin.call('PATCH', `/staff/barbers/${barbers[0].id}`, { name: 'Rafa', active: true, hours })).status).toBe(200)
    const free = (await slots(admin, day)).map((s) => s.at)
    expect(free).toContain(at(day, '11:15'))
    expect(free).not.toContain(at(day, '11:30'))
    expect(free).toContain(at(day, '13:00'))
    await admin.post('/staff/time-off', { from: day, to: day })
    expect(await slots(admin, day)).toEqual([])
    expect(await slots(admin, '2020-01-06')).toEqual([])
    const c = await newClient()
    expect((await c.post('/appointments', { services: ['corte'], startsAt: at('2020-01-06', '11:00') })).status).toBe(409)
  })

  it('o cliente não mexe em agendamento dos outros', async () => {
    await shop('Rafa')
    const [a, b] = [await newClient(0), await newClient(1)]
    const { id } = (await a.post('/appointments', { services: ['corte'], startsAt: at(workday(), '11:00') })).body
    expect((await b.post(`/appointments/${id}/cancel`)).status).toBe(404)
  })
})

describe('atendimento', () => {
  async function booked() {
    const s = await shop('Ana', 'Beto')
    const ana = await barberLogin(s.barbers[0].link)
    const client = await newClient()
    const startsAt = at(workday(), '11:00')
    const { id } = (await client.post('/appointments', { services: ['corte'], barberId: s.barbers[0].id, startsAt })).body
    return { ...s, ana, client, id, startsAt }
  }

  it('transfere para outro barbeiro, menos se ele estiver ocupado', async () => {
    const { ana, client, barbers, id, startsAt } = await booked()
    const other = (await client.post('/appointments', { services: ['corte'], barberId: barbers[1].id, startsAt })).body.id
    expect((await ana.post(`/staff/appointments/${id}/move`, { barberId: barbers[1].id })).status).toBe(409)
    await client.post(`/appointments/${other}/cancel`)
    expect((await ana.post(`/staff/appointments/${id}/move`, { barberId: barbers[1].id })).status).toBe(200)
    // Já não é dela.
    expect((await ana.post(`/staff/appointments/${id}/move`, { barberId: barbers[0].id })).status).toBe(404)
  })

  it('registra o que foi feito e aponta diferença com o que foi marcado', async () => {
    const { admin, ana, id } = await booked()
    await admin.call('PUT', '/admin/services/barba', { name: 'Barba', kind: 'barba', duration_min: 30, price_cents: 3000, active: true, sort: 2 })
    await admin.call('PUT', '/admin/services/corte', { name: 'Corte', kind: 'corte', duration_min: 45, price_cents: 4500, active: true, sort: 1 })
    const done = { services: ['corte', 'barba'], totalCents: 7000, payment: 'pix' }
    expect((await ana.post(`/staff/appointments/${id}/complete`, { ...done, totalCents: 7500 })).status).toBe(409) // ainda não chegou a hora
    await rewind(id)
    expect((await ana.post(`/staff/appointments/${id}/complete`, done)).status).toBe(400) // fora da tabela, sem motivo
    expect((await ana.post(`/staff/appointments/${id}/complete`, { ...done, note: 'desconto' })).status).toBe(200)
    // Depois de encerrado, só o administrador corrige, e com motivo.
    expect((await ana.post(`/staff/appointments/${id}/complete`, { ...done, note: 'x' })).status).toBe(403)
    expect((await admin.post(`/staff/appointments/${id}/complete`, { ...done, totalCents: 7500 })).status).toBe(400)
    expect((await admin.post(`/staff/appointments/${id}/complete`, { ...done, totalCents: 7500, note: 'valor digitado errado' })).status).toBe(200)

    const d = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10)
    const report = (await admin.get(`/staff/report?from=${d(-25)}&to=${d(1)}`)).body
    expect(report.barbers).toEqual([expect.objectContaining({ name: 'Ana', done: 1, total: 7500 })])
    expect(report.appointments[0].booked.map((s: any) => s.name)).toEqual(['Corte'])
    expect(report.appointments[0].performed.map((s: any) => s.name).sort()).toEqual(['Barba', 'Corte'])
    const trail = (await admin.get(`/admin/audit?entity=${id}`)).body.entries.map((e: any) => e.action)
    expect(trail).toEqual(['atendimento.corrigido', 'atendimento.concluido', 'agendamento.criado'])
  })

  it('aceita encaixe sem cadastro com o nome cifrado', async () => {
    const { ana } = await booked()
    const day = workday(1)
    expect((await ana.post('/staff/appointments', { guest: 'Zé da Esquina', services: ['bigode'], startsAt: at(day, '09:15') })).status).toBe(201)
    expect((await ana.get(`/staff/agenda?date=${day}`)).body.appointments[0]).toMatchObject({ client: 'Zé da Esquina', barber: 'Ana' })
    expect(JSON.stringify((await env.DB.prepare('SELECT * FROM appointments').all()).results)).not.toContain('Zé')
  })
})

it('os preços fictícios ficam marcados até o dono salvar o valor real', async () => {
  const { admin } = await shop()
  await env.DB.prepare('UPDATE services SET provisional = 1').run()
  const marks = async () => Object.fromEntries((await admin.get('/admin/services')).body.services.map((s: any) => [s.id, [s.price_cents, s.provisional]]))
  expect(await marks()).toEqual({ corte: [4500, 1], barba: [3500, 1], bigode: [1500, 1] })
  await admin.call('PUT', '/admin/services/corte', { name: 'Corte', kind: 'corte', duration_min: 40, price_cents: 5000, active: true, sort: 1 })
  expect(await marks()).toEqual({ corte: [5000, 0], barba: [3500, 1], bigode: [1500, 1] })
  expect((await admin.get('/public')).body.services[0]).toMatchObject({ price_cents: 5000, duration_min: 40 })
})

describe('auditoria', () => {
  it('não pode ser alterada nem apagada pelo banco', async () => {
    await shop('Ana')
    await expect(env.DB.prepare("UPDATE audit_log SET action = 'x'").run()).rejects.toThrow('auditoria')
    await expect(env.DB.prepare('DELETE FROM audit_log').run()).rejects.toThrow('auditoria')
  })

  it('a corrente aguenta gravações simultâneas e denuncia adulteração', async () => {
    const { admin } = await shop('Ana')
    await Promise.all([newClient(0), newClient(1), newClient(2)])
    expect((await admin.get('/admin/audit/verify')).body).toMatchObject({ brokenAt: null, checked: 5 })
    // Alguém com acesso total ao banco tira a trava e edita um registro.
    await env.DB.exec('DROP TRIGGER audit_log_no_update')
    await env.DB.prepare("UPDATE audit_log SET data = '{}' WHERE seq = 3").run()
    expect((await admin.get('/admin/audit/verify')).body.brokenAt).toBe(3)
  })
})
