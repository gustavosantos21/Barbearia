import { Hono } from 'hono'
import type { App } from '../auth.ts'
import type { Env } from '../config.ts'
import { sameText } from '../crypto.ts'
import { answer, remindersOn, sendText, setReminders, STOP, trackStatus } from '../reminders.ts'

/** Avisos da Meta: mensagem entregue, lida ou recusada, e o que os clientes respondem. */
export const whatsapp = new Hono<App>()

whatsapp.get('/', (c) => {
  const q = c.req.query()
  if (!remindersOn(c.env) || q['hub.mode'] !== 'subscribe' || !sameText(q['hub.verify_token'] ?? '', c.env.WHATSAPP_VERIFY_TOKEN!))
    return c.text('Recusado', 403)
  return c.text(q['hub.challenge'] ?? '')
})

async function signed(env: Env, raw: ArrayBuffer, header = '') {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.WHATSAPP_APP_SECRET!), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const hex = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, raw))].map((b) => b.toString(16).padStart(2, '0')).join('')
  return sameText(`sha256=${hex}`, header)
}

interface Change {
  metadata?: { phone_number_id?: string }
  statuses?: { id: string; status: string; errors?: { code?: number }[] }[]
  // Quem usa nome de usuário no WhatsApp pode chegar sem o celular, só com o código.
  messages?: { from?: string; from_user_id?: string; type: string; button?: { payload?: string } }[]
}

whatsapp.post('/', async (c) => {
  if (!remindersOn(c.env)) return c.text('Desligado', 404)
  const raw = await c.req.arrayBuffer()
  if (!(await signed(c.env, raw, c.req.header('x-hub-signature-256')))) return c.text('Recusado', 403)
  const data = JSON.parse(new TextDecoder().decode(raw)) as { entry?: { changes?: { value?: Change }[] }[] }
  const site = new URL(c.req.url).origin
  for (const { value } of (data.entry ?? []).flatMap((e) => e.changes ?? [])) {
    if (!value || value.metadata?.phone_number_id !== c.env.WHATSAPP_PHONE_ID) continue
    for (const s of value.statuses ?? []) await trackStatus(c.env, s.id, s.status, s.errors?.[0]?.code)
    for (const m of value.messages ?? []) {
      const from = m.from ? { to: m.from } : m.from_user_id ? { recipient: m.from_user_id } : null
      const reply = (sending: Promise<unknown>) =>
        c.executionCtx.waitUntil(sending.catch((e) => console.error('Resposta no WhatsApp falhou', (e as Error).message)))
      const payload = m.button?.payload
      if (payload?.startsWith(STOP)) {
        const owner = await c.env.DB.prepare('SELECT u.id, u.role FROM appointments a JOIN users u ON u.id = a.client_id WHERE a.id = ? AND u.deleted_at IS NULL')
          .bind(payload.slice(STOP.length)).first<{ id: string; role: string }>()
        if (owner) await setReminders(c.env, owner, false)
        if (from) reply(sendText(c.env, from, `Pronto, você não recebe mais lembretes. Seu horário continua marcado. Para voltar a receber: ${site}/conta`))
      } else if (from && m.type !== 'system' && m.type !== 'reaction') reply(answer(c.env, from, site))
    }
  }
  return c.text('ok')
})
