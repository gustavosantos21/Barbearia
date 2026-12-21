import { event, mutate, violates } from './audit.ts'
import type { Viewer } from './auth.ts'
import { PAYMENTS } from './booking.ts'
import { DAY, type Env } from './config.ts'
import { isDate, localDate, startOfDay } from './time.ts'
import * as v from './validate.ts'

export interface Plan { id: string; name: string; price_cents: number; services: string; active: number; sort: number }
export interface Period { name: string; services: string[]; starts_at: number; ends_at: number }

/** Mesmo dia do mês seguinte. 31 de janeiro vira 28 ou 29 de fevereiro. */
export function nextMonth(date: string) {
  const [y, m, d] = date.split('-').map(Number)
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  return new Date(Date.UTC(y, m, Math.min(d, last))).toISOString().slice(0, 10)
}

/** Plano que vale no momento do atendimento, para usar dentro de um SELECT sobre appointments a. */
export const COVERAGE = `(SELECT json_object('name', plan_name, 'services', json(services)) FROM plan_payments
  WHERE client_id = a.client_id AND voided_at IS NULL AND starts_at <= a.starts_at AND ends_at > a.starts_at LIMIT 1)`

export async function coveredServices(env: Env, clientId: string | null, at: number): Promise<string[]> {
  if (!clientId) return []
  const row = await env.DB.prepare(
    'SELECT services FROM plan_payments WHERE client_id = ? AND voided_at IS NULL AND starts_at <= ? AND ends_at > ?',
  ).bind(clientId, at, at).first<{ services: string }>()
  return row ? JSON.parse(row.services) : []
}

/** Períodos pagos do cliente, do mais novo para o mais antigo. */
export async function periods(env: Env, clientId: string): Promise<Period[]> {
  const { results } = await env.DB.prepare(
    `SELECT plan_name AS name, services, starts_at, ends_at FROM plan_payments
     WHERE client_id = ? AND voided_at IS NULL ORDER BY starts_at DESC LIMIT 12`,
  ).bind(clientId).all<{ name: string; services: string; starts_at: number; ends_at: number }>()
  return results.map((r) => ({ ...r, services: JSON.parse(r.services) }))
}

/** Registra um pagamento recebido e libera um mês, emendado no anterior se ele ainda valer. */
export async function pay(env: Env, who: Viewer, clientId: string, b: Record<string, unknown>) {
  const [client, plan, last] = await Promise.all([
    env.DB.prepare("SELECT 1 FROM users WHERE id = ? AND role = 'client' AND deleted_at IS NULL").bind(clientId).first(),
    env.DB.prepare('SELECT * FROM plans WHERE id = ? AND active = 1').bind(String(b.planId)).first<Plan>(),
    env.DB.prepare('SELECT max(ends_at) AS ends_at FROM plan_payments WHERE client_id = ? AND voided_at IS NULL')
      .bind(clientId).first<{ ends_at: number | null }>(),
  ])
  if (!client) return v.fail(404, 'Cliente não encontrado.')
  if (!plan) return v.fail(404, 'Plano não encontrado.')
  if (typeof b.payment !== 'string' || !PAYMENTS.includes(b.payment)) return v.fail(400, 'Escolha a forma de pagamento.')
  const amount = v.int(b.amountCents, 'valor pago', 0, 1_000_000)
  const note = b.note ? v.str(b.note, 'o motivo', 200) : null
  if (amount !== plan.price_cents && !note) v.fail(400, 'O valor está diferente do plano. Escreva o motivo.')

  const now = Date.now()
  let from = localDate(Math.max(now, last?.ends_at ?? 0))
  if (b.from) {
    // Quem já era assinante antes do site entra com a data em que pagou.
    if (!isDate(b.from)) return v.fail(400, 'Confira a data de início.')
    from = b.from
    if (Math.abs(startOfDay(from) - now) > 62 * DAY) v.fail(400, 'A data de início precisa estar perto de hoje.')
    if (last?.ends_at && startOfDay(from) < last.ends_at) v.fail(409, 'Já existe um período pago nessa data. Deixe em branco para emendar.')
  }
  const [starts, ends] = [startOfDay(from), startOfDay(nextMonth(from))]
  const id = crypto.randomUUID()
  try {
    await mutate(env, [env.DB.prepare(
      `INSERT INTO plan_payments (id, client_id, plan_id, plan_name, services, amount_cents, payment, note, starts_at, ends_at, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, clientId, plan.id, plan.name, plan.services, amount, b.payment, note, starts, ends, who.id, now)],
    event(who, 'assinatura.paga', 'user', clientId, { plano: plan.name, valor: amount, pagamento: b.payment, inicio: starts, fim: ends, motivo: note }))
  } catch (e) {
    if (violates(e, 'plan_payments.')) return v.fail(409, 'Este pagamento acabou de ser registrado.')
    throw e
  }
  return { id, starts_at: starts, ends_at: ends }
}

/** Anula o último pagamento. A linha fica, marcada como estornada. */
export async function voidPayment(env: Env, who: Viewer, id: string, note: string) {
  const p = await env.DB.prepare('SELECT * FROM plan_payments WHERE id = ? AND voided_at IS NULL').bind(id)
    .first<{ client_id: string; plan_name: string; amount_cents: number; starts_at: number }>()
  if (!p) return v.fail(404, 'Pagamento não encontrado.')
  if (await env.DB.prepare('SELECT 1 FROM plan_payments WHERE client_id = ? AND voided_at IS NULL AND starts_at > ?').bind(p.client_id, p.starts_at).first())
    v.fail(409, 'Estorne primeiro o pagamento mais recente.')
  await mutate(env, [env.DB.prepare('UPDATE plan_payments SET voided_by = ?, voided_at = ?, void_note = ? WHERE id = ? AND voided_at IS NULL')
    .bind(who.id, Date.now(), note, id)],
  event(who, 'assinatura.estornada', 'user', p.client_id, { plano: p.plan_name, valor: p.amount_cents, motivo: note }))
}
