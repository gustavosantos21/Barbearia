import { event, mutate } from './audit.ts'
import { hit, openName, openPhone } from './auth.ts'
import { DAY, MIN, RULES, SHOP, type Env } from './config.ts'
import { blindIndex } from './crypto.ts'

/**
 * Lembrete pelo WhatsApp oficial (Cloud API da Meta), sem intermediário. Fica desligado até
 * existirem os quatro segredos: sem a assinatura, o botão de parar não funcionaria.
 */
export const remindersOn = (env: Env) =>
  !!(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_ID && env.WHATSAPP_APP_SECRET && env.WHATSAPP_VERIFY_TOKEN)

/** Modelo aprovado pela Meta. O texto está em docs/LEMBRETES.md. */
const TEMPLATE = 'lembrete_horario'
export const STOP = 'parar:'

/**
 * Entra na mesma transação do agendamento. Quem marca com menos de um dia de antecedência
 * acabou de escolher o horário, então não recebe.
 */
export const remind = (env: Env, appointmentId: string, startsAt: number) => {
  const at = startsAt - RULES.reminderMin * MIN
  return env.DB.prepare(
    `INSERT INTO reminders (appointment_id, starts_at, next_at)
     SELECT id, ?2, ?3 FROM appointments WHERE id = ?1 AND client_id IS NOT NULL AND ?3 > ?4
     ON CONFLICT DO NOTHING`,
  ).bind(appointmentId, startsAt, at, Date.now())
}

const day = new Intl.DateTimeFormat('pt-BR', { timeZone: SHOP.timeZone, weekday: 'long', day: 'numeric', month: 'long' })
const time = new Intl.DateTimeFormat('pt-BR', { timeZone: SHOP.timeZone, hour: '2-digit', minute: '2-digit' })

class WhatsAppError extends Error {
  final: boolean
  constructor(message: string, final: boolean) { super(message); this.final = final }
}
/** O número não recebe a mensagem, então insistir não adianta. O resto é problema da conta ou passageiro. */
const FINAL = [131008, 131009, 131021, 131026, 131030, 131050]
const EXPLAIN: Record<number, string> = {
  190: 'O acesso ao WhatsApp venceu. Gere outro código de acesso na Meta.',
  131026: 'Este celular não recebe WhatsApp.',
  131042: 'A Meta não conseguiu cobrar. Confira o cartão cadastrado.',
  132001: 'O modelo da mensagem não foi encontrado ou ainda não foi aprovado pela Meta.',
  132015: 'A Meta pausou o modelo da mensagem.',
}
export const explain = (code?: number) => (code && EXPLAIN[code]) || `O WhatsApp respondeu com erro${code ? ` ${code}` : ''}.`

async function send(env: Env, message: object) {
  const res = await fetch(`https://graph.facebook.com/v27.0/${env.WHATSAPP_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...message }),
    signal: AbortSignal.timeout(8000),
  })
  const data = await res.json<{ messages?: { id: string }[]; error?: { code?: number } }>().catch(() => null)
  const id = data?.messages?.[0]?.id
  if (!res.ok || !id) throw new WhatsAppError(explain(data?.error?.code), FINAL.includes(data?.error?.code ?? 0))
  return id
}

interface Reminder { appointmentId: string; phone: string; name: string; startsAt: number; barber: string }
const sendReminder = (env: Env, r: Reminder) => send(env, {
  to: `55${r.phone}`, type: 'template',
  template: {
    name: TEMPLATE, language: { code: 'pt_BR' },
    components: [
      // Só o primeiro nome, o dia, a hora e o barbeiro vão para a Meta.
      { type: 'body', parameters: [r.name.split(' ')[0], `${day.format(r.startsAt)}, às ${time.format(r.startsAt)}`, r.barber].map((text) => ({ type: 'text', text })) },
      { type: 'button', sub_type: 'quick_reply', index: '1', parameters: [{ type: 'payload', payload: STOP + r.appointmentId }] },
    ],
  },
})

export const sendTest = (env: Env, name: string, phone: string) =>
  sendReminder(env, { appointmentId: 'teste', name, phone, barber: 'Barbeiro de teste', startsAt: Date.now() + DAY })

export const sendText = (env: Env, to: { to: string } | { recipient: string }, body: string) =>
  send(env, { ...to, type: 'text', text: { body } })

/** Roda a cada 5 minutos. Avançar o next_at antes do envio impede que duas rodadas peguem o mesmo lembrete. */
export async function processReminders(env: Env, limit = 10) {
  if (!remindersOn(env)) return
  const now = Date.now()
  const { results } = await env.DB.prepare(
    `UPDATE reminders SET next_at = ?1 + ${15 * MIN} WHERE rowid IN (
       SELECT rowid FROM reminders WHERE status = 'waiting' AND next_at <= ?1 AND starts_at > ?2 ORDER BY starts_at LIMIT ?3)
     RETURNING appointment_id, starts_at`,
  ).bind(now, now + RULES.reminderLastMin * MIN, limit).all<{ appointment_id: string; starts_at: number }>()

  await Promise.all(results.map(async (r) => {
    const save = (status: string, idx: string | null, error: string | null) =>
      env.DB.prepare('UPDATE reminders SET status = ?, message_idx = ?, error = ? WHERE appointment_id = ? AND starts_at = ?')
        .bind(status, idx, error, r.appointment_id, r.starts_at).run()
    try {
      const a = await env.DB.prepare(
        `SELECT a.client_id, u.name_enc, u.phone_enc, b.display_name AS barber
         FROM appointments a JOIN users u ON u.id = a.client_id JOIN barbers b ON b.id = a.barber_id
         WHERE a.id = ? AND a.starts_at = ? AND a.status = 'scheduled' AND u.reminders_at IS NOT NULL AND u.deleted_at IS NULL`,
      ).bind(r.appointment_id, r.starts_at).first<{ client_id: string; name_enc: string; phone_enc: string | null; barber: string }>()
      const phone = a && await openPhone(env, a.client_id, a.phone_enc)
      if (!a || !phone) return void await save('skipped', null, null)
      const name = (await openName(env, a.client_id, a.name_enc)) ?? 'cliente'
      const id = await sendReminder(env, { appointmentId: r.appointment_id, phone, name, startsAt: r.starts_at, barber: a.barber })
      await save('sent', await blindIndex(env, 'whatsapp', id), null)
    } catch (e) {
      const known = e instanceof WhatsAppError
      if (!known) console.error('Lembrete não enviado', (e as Error).message)
      await save(known && e.final ? 'failed' : 'waiting', null, known ? e.message : 'O WhatsApp não respondeu.')
    }
  }))
}

/** Os avisos podem chegar repetidos ou fora de ordem, então a situação só avança. */
const BEFORE: Record<string, string[]> = {
  delivered: ['sent'], read: ['sent', 'delivered'], failed: ['sent'],
}
export async function trackStatus(env: Env, messageId: string, status: string, code?: number) {
  if (!BEFORE[status]) return
  await env.DB.prepare('UPDATE reminders SET status = ?, error = ? WHERE message_idx = ? AND status IN (SELECT value FROM json_each(?))')
    .bind(status, status === 'failed' ? explain(code) : null, await blindIndex(env, 'whatsapp', messageId), JSON.stringify(BEFORE[status])).run()
}

export async function setReminders(env: Env, user: { id: string; role: string }, on: boolean) {
  const now = await env.DB.prepare('SELECT reminders_at FROM users WHERE id = ?').bind(user.id).first<{ reminders_at: number | null }>()
  if (!now || (now.reminders_at !== null) === on) return
  await mutate(env, [env.DB.prepare('UPDATE users SET reminders_at = ? WHERE id = ?').bind(on ? Date.now() : null, user.id)],
    event(user, on ? 'conta.lembrete_ligado' : 'conta.lembrete_desligado', 'user', user.id))
}

/** Resposta de quem escreveu para o número dos lembretes, no máximo uma por dia para cada pessoa. */
export async function answer(env: Env, from: { to: string } | { recipient: string }, site: string) {
  if ((await hit(env, 'whatsapp', Object.values(from)[0], DAY)) > 1) return
  await sendText(env, from, `Este número só envia lembretes, e ninguém lê as respostas.\n\nPara remarcar ou cancelar: ${site}/conta\nPara falar com a ${SHOP.name}: https://wa.me/${SHOP.phone}`)
}
