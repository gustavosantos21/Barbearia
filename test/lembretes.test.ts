import { createExecutionContext, createScheduledController, waitOnExecutionContext } from 'cloudflare:test'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import worker from '../worker/index.ts'
import { at, env, fresh, newClient, shop, workday } from './helpers.ts'

const HOUR = 3_600_000
const on = { ...env, WHATSAPP_TOKEN: 'token', WHATSAPP_PHONE_ID: '111', WHATSAPP_APP_SECRET: 'segredo', WHATSAPP_VERIFY_TOKEN: 'conferir' }
let sent: any[] = []
let refuse: { status: number; code: number } | null = null

beforeEach(async () => {
  await fresh()
  sent = []; refuse = null
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    expect(String(input)).toBe('https://graph.facebook.com/v27.0/111/messages')
    expect(new Headers(init!.headers).get('authorization')).toBe('Bearer token')
    if (refuse) return Response.json({ error: { code: refuse.code } }, { status: refuse.status })
    sent.push(JSON.parse(String(init!.body)))
    return Response.json({ messages: [{ id: `wamid.${sent.length}` }] })
  })
})
afterEach(() => vi.restoreAllMocks())

async function tick(environment: typeof env = on) {
  const ctx = createExecutionContext()
  await worker.scheduled!(createScheduledController(), environment, ctx)
  await waitOnExecutionContext(ctx)
}
/** Traz o horário, e o lembrete dele, para daqui a tantas horas. */
async function bring(id: string, hours: number) {
  const starts = Date.now() + hours * HOUR
  await env.DB.batch([
    env.DB.prepare('UPDATE reminders SET starts_at = ?1, next_at = ?1 - ?2 WHERE appointment_id = ?3').bind(starts, 24 * HOUR, id),
    env.DB.prepare('UPDATE appointments SET starts_at = ?1, ends_at = ?1 + 2700000 WHERE id = ?2').bind(starts, id),
  ])
}
const reminder = (id: string) => env.DB.prepare('SELECT status, error FROM reminders WHERE appointment_id = ? ORDER BY rowid DESC').bind(id).first()

async function webhook(value: object, secret = 'segredo') {
  const raw = JSON.stringify({ entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '111' }, ...value } }] }] })
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const hex = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)))].map((b) => b.toString(16).padStart(2, '0')).join('')
  const ctx = createExecutionContext()
  const res = await worker.fetch(new Request('https://barbearia.test/api/whatsapp', { method: 'POST', body: raw, headers: { 'x-hub-signature-256': `sha256=${hex}` } }), on, ctx)
  await waitOnExecutionContext(ctx)
  return res.status
}

async function booked(allow = true) {
  const { admin, barbers } = await shop('Ana', 'Beto')
  const client = await newClient()
  for (const b of [admin, client]) b.environment = on
  if (allow) await client.call('PUT', '/me/reminders', { on: true })
  const { id } = (await client.post('/appointments', { services: ['corte'], barberId: barbers[0].id, startsAt: at(workday(), '11:00') })).body
  return { admin, barbers, client, id }
}

it('envia um único lembrete, um dia antes, só com o necessário', async () => {
  const { id } = await booked()
  await tick()
  expect(sent).toHaveLength(0)
  await bring(id, 23.9)
  await Promise.all([tick(), tick()])
  await tick()
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ to: '5541999990000', type: 'template', template: { name: 'lembrete_horario', language: { code: 'pt_BR' } } })
  const [text, stop] = sent[0].template.components
  expect(text.parameters.map((p: any) => p.text)).toEqual(['Leandro', expect.stringMatching(/^\S+, \d{1,2} de \S+, às \d{2}:\d{2}$/), 'Ana'])
  expect(stop.parameters[0].payload).toBe(`parar:${id}`)
  expect(JSON.stringify(sent[0])).not.toMatch(/Cliente 0|529|exemplo|Corte/)
  // O código da mensagem contém o celular, então não pode ficar legível.
  expect(JSON.stringify((await env.DB.prepare('SELECT * FROM reminders').all()).results)).not.toContain('wamid')
})

it('não envia sem autorização, depois de cancelar, em cima da hora ou desligado', async () => {
  const { id, client } = await booked(false)
  await bring(id, 20)
  await tick(env)
  expect(await reminder(id)).toEqual({ status: 'waiting', error: null })
  await tick()
  expect(await reminder(id)).toEqual({ status: 'skipped', error: null })

  await client.call('PUT', '/me/reminders', { on: true })
  await env.DB.prepare("UPDATE reminders SET status = 'waiting', next_at = 0").run()
  await bring(id, 2)
  await tick()
  await bring(id, 20)
  expect((await client.post(`/appointments/${id}/cancel`)).status).toBe(200)
  await tick()
  expect(sent).toHaveLength(0)
})

it('remarcar troca o lembrete, e encaixe sem cadastro ou marcado na véspera não tem', async () => {
  const { id, admin, barbers, client } = await booked()
  await client.post(`/appointments/${id}/move`, { startsAt: at(workday(1), '15:00') })
  const { results } = await env.DB.prepare('SELECT starts_at FROM reminders WHERE appointment_id = ? ORDER BY starts_at').bind(id).all()
  expect(results.map((r) => r.starts_at)).toEqual([at(workday(), '11:00'), at(workday(1), '15:00')])
  await env.DB.prepare('UPDATE reminders SET next_at = 0').run()
  await tick()
  expect(sent).toHaveLength(1)
  expect(sent[0].template.components[0].parameters[1].text).toContain('às 15:00')

  const guest = { barberId: barbers[1].id, services: ['corte'] }
  await admin.post('/staff/appointments', { ...guest, guest: 'Avulso', startsAt: at(workday(), '12:00') })
  const { id: me } = (await client.get('/me')).body.user
  await admin.post('/staff/appointments', { ...guest, clientId: me, startsAt: Math.ceil(Date.now() / 9e5) * 9e5 + 20 * HOUR })
  expect(await env.DB.prepare('SELECT count(*) AS n FROM reminders WHERE appointment_id <> ?').bind(id).first()).toEqual({ n: 0 })
})

it('problema na conta tenta de novo e avisa o dono; número sem WhatsApp desiste', async () => {
  const { id, admin } = await booked()
  await bring(id, 20)
  refuse = { status: 401, code: 190 }
  await tick()
  expect(await reminder(id)).toMatchObject({ status: 'waiting' })
  expect((await admin.get('/admin/reminders')).body).toEqual({ on: true, error: expect.stringContaining('venceu') })
  expect((await admin.post('/admin/reminders/test')).status).toBe(502)

  refuse = null
  await tick()
  expect(sent).toHaveLength(0) // ainda na espera de 15 minutos
  expect((await admin.post('/admin/reminders/test')).status).toBe(200)
  expect(sent.pop().to).toBe('5541999990099')
  refuse = { status: 400, code: 131026 }
  await tick()
  expect(await reminder(id)).toMatchObject({ status: 'failed' })
})

it('mostra na agenda se foi lido, sem voltar atrás com aviso fora de ordem', async () => {
  const { id, admin } = await booked()
  await bring(id, 20)
  await tick()
  const { starts_at } = (await env.DB.prepare('SELECT starts_at FROM appointments').first<{ starts_at: number }>())!
  const day = new Date(starts_at - 3 * HOUR).toISOString().slice(0, 10)
  const seen = async () => (await admin.get(`/staff/agenda?date=${day}`)).body.appointments[0].reminder
  expect(await seen()).toBe('sent')
  expect(await webhook({ statuses: [{ id: 'wamid.1', status: 'read' }] })).toBe(200)
  await webhook({ statuses: [{ id: 'wamid.1', status: 'delivered' }] })
  expect(await seen()).toBe('read')
})

it('recusa aviso sem a assinatura da Meta e só confirma o endereço com o código certo', async () => {
  const { id } = await booked()
  const stop = { messages: [{ from: '5541999990000', type: 'button', button: { payload: `parar:${id}` } }] }
  expect(await webhook(stop, 'outro')).toBe(403)
  expect(await env.DB.prepare('SELECT reminders_at IS NOT NULL AS ok FROM users WHERE role = ?').bind('client').first()).toEqual({ ok: 1 })
  const check = (code: string) => worker.fetch(new Request(`https://barbearia.test/api/whatsapp?hub.mode=subscribe&hub.verify_token=${code}&hub.challenge=42`), on, createExecutionContext())
  expect(await (await check('conferir')).text()).toBe('42')
  expect((await check('errado')).status).toBe(403)
})

it('o botão desliga os lembretes, e outra resposta recebe um aviso por dia', async () => {
  const { id, client, admin } = await booked()
  await webhook({ messages: [{ from: '5541999990000', type: 'button', button: { payload: `parar:${id}` } }] })
  expect((await client.get('/me')).body.user.reminders).toBe(false)
  expect((await admin.get('/admin/audit')).body.entries[0].action).toBe('conta.lembrete_desligado')
  expect(sent.pop().text.body).toContain('Seu horário continua marcado')

  for (let i = 0; i < 2; i++) await webhook({ messages: [{ from_user_id: 'BR.123', type: 'text' }] })
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ recipient: 'BR.123' })
  expect(sent[0].text.body).toContain('https://wa.me/5541998176216')
})
