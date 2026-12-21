import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { toB64 } from '../worker/crypto.ts'
import { at, barberLogin, Browser, env, fresh, newClient, shop, workday } from './helpers.ts'

type Call = { method: string; calendar: string; id: string; body: any }
let calls: Call[] = []
let down = false
let personal: object[] = []
let google: typeof env

beforeEach(async () => {
  await fresh()
  calls = []; down = false; personal = []
  const pair = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'],
  )) as CryptoKeyPair
  const pem = toB64((await crypto.subtle.exportKey('pkcs8', pair.privateKey)) as ArrayBuffer)
  google = { ...env, GOOGLE_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'robo@projeto.iam.gserviceaccount.com', private_key: `-----BEGIN PRIVATE KEY-----\n${pem}\n-----END PRIVATE KEY-----\n` }) }
  const events = new Set<string>()
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input))
    if (url.host === 'oauth2.googleapis.com') return Response.json({ access_token: 't', expires_in: 3600 })
    if (down) return new Response('', { status: 503 })
    const [, calendar, id = ''] = url.pathname.match(/calendars\/([^/]+)\/events\/?(.*)/)!.map(decodeURIComponent)
    const method = init!.method!
    if (method === 'GET') return Response.json({ items: personal })
    const body = init!.body ? JSON.parse(String(init!.body)) : null
    const key = `${calendar}/${id || body.id}`
    if (method === 'PUT' && !events.has(key)) return new Response('', { status: 404 })
    method === 'DELETE' ? events.delete(key) : events.add(key)
    calls.push({ method, calendar, id: id || body.id, body })
    return method === 'DELETE' ? new Response(null, { status: 204 }) : Response.json({})
  })
})
afterEach(() => vi.restoreAllMocks())

async function withCalendars() {
  const s = await shop('Ana', 'Beto')
  s.admin.environment = google
  const hours = [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: 600, closes: 1200 }))
  for (const [i, b] of s.barbers.entries())
    await s.admin.call('PATCH', `/staff/barbers/${b.id}`, { name: ['Ana', 'Beto'][i], active: true, hours, calendar: `agenda${i}@gmail.com` })
  const client = await newClient()
  client.environment = google
  return { ...s, client }
}

it('cria na agenda do barbeiro, transfere e apaga', async () => {
  const { admin, barbers, client } = await withCalendars()
  const { id } = (await client.post('/appointments', { services: ['corte', 'barba'], barberId: barbers[0].id, startsAt: at(workday(), '11:00') })).body
  expect(calls).toHaveLength(1)
  expect(calls[0]).toMatchObject({ method: 'POST', calendar: 'agenda0@gmail.com', body: { summary: 'Corte + Barba · Leandro' } })
  // Nada de sobrenome, telefone ou CPF no Google.
  expect(JSON.stringify(calls[0].body)).not.toMatch(/Cliente 0|99999|529/)

  calls = []
  await admin.post(`/staff/appointments/${id}/move`, { barberId: barbers[1].id })
  expect(calls.map((c) => `${c.method} ${c.calendar}`).sort()).toEqual(['DELETE agenda0@gmail.com', 'POST agenda1@gmail.com'])

  calls = []
  await client.post(`/appointments/${id}/cancel`)
  expect(calls.map((c) => `${c.method} ${c.calendar}`)).toEqual(['DELETE agenda1@gmail.com'])
  expect(await env.DB.prepare('SELECT count(*) AS n FROM calendar_jobs').first()).toEqual({ n: 0 })
})

it('Google fora do ar não impede o agendamento, e o envio é refeito', async () => {
  const { admin, barbers, client } = await withCalendars()
  down = true
  const res = await client.post('/appointments', { services: ['corte'], barberId: barbers[0].id, startsAt: at(workday(), '11:00') })
  expect(res.status).toBe(201)
  expect((await admin.get('/staff/barbers')).body.barbers[0].pending).toMatchObject({ n: 1, error: expect.stringContaining('503') })
  down = false
  expect((await admin.post(`/staff/barbers/${barbers[0].id}/calendar-test`)).status).toBe(200)
  expect(calls.some((c) => c.body?.summary?.startsWith('Corte'))).toBe(true)
})

it('compromisso pessoal no Google fecha o horário no site', async () => {
  const { barbers } = await withCalendars()
  const day = workday()
  personal = [
    { id: 'dentista', start: { dateTime: new Date(at(day, '14:00')).toISOString() }, end: { dateTime: new Date(at(day, '15:00')).toISOString() } },
    { id: 'aniversario', transparency: 'transparent', start: { date: day }, end: { date: day } },
  ]
  const free = (await new Browser(google).get(`/availability?date=${day}&services=corte&barber=${barbers[0].id}`)).body.slots.map((s: any) => s.at)
  expect(free).toContain(at(day, '13:15'))
  expect(free).not.toContain(at(day, '14:00'))
  expect(free).toContain(at(day, '15:00'))
})

it('o barbeiro entra pelo link', async () => {
  const { barbers } = await withCalendars()
  expect((await (await barberLogin(barbers[0].link)).get('/staff/agenda?date=2026-12-21')).status).toBe(200)
})
