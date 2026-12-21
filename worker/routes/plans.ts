import { Hono } from 'hono'
import { event, mutate } from '../audit.ts'
import { openName, openPhone, type App } from '../auth.ts'
import { DAY } from '../config.ts'
import { pay, voidPayment, type Plan } from '../plans.ts'
import { body } from '../validate.ts'
import * as v from '../validate.ts'

/** Assinaturas. Fica dentro de /admin, que já confere o acesso do dono. */
export const plans = new Hono<App>()

plans.get('/plans', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT * FROM plans ORDER BY active DESC, sort, name').all<Plan>()
  return c.json({ plans: results.map((p) => ({ ...p, services: JSON.parse(p.services) })) })
})

plans.put('/plans/:id', async (c) => {
  const b = await body(c)
  const id = c.req.param('id')
  const old = await c.env.DB.prepare('SELECT name, price_cents, services, active FROM plans WHERE id = ?').bind(id).first<Plan>()
  if (!old) return v.fail(404, 'Plano não encontrado.')
  if (!Array.isArray(b.services) || !b.services.length) v.fail(400, 'Escolha pelo menos um serviço do plano.')
  const { results } = await c.env.DB.prepare('SELECT id FROM services WHERE id IN (SELECT value FROM json_each(?)) ORDER BY sort')
    .bind(JSON.stringify(b.services)).all<{ id: string }>()
  if (results.length !== new Set(b.services).size) v.fail(400, 'Serviço inválido no plano.')
  const next = {
    name: v.str(b.name, 'o nome do plano', 50, 2), price_cents: v.int(b.price_cents, 'preço', 0, 1_000_000),
    services: JSON.stringify(results.map((r) => r.id)), active: b.active ? 1 : 0,
  }
  await mutate(c.env, [c.env.DB.prepare('UPDATE plans SET name = ?, price_cents = ?, services = ?, active = ? WHERE id = ?').bind(...Object.values(next), id)],
    event(c.get('viewer'), 'plano.alterado', 'plan', id, { antes: old, depois: next }))
  return c.json({ ok: true })
})

/** Último período de cada assinante. Quem parou há mais de 90 dias sai da lista. */
plans.get('/subscribers', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT p.client_id AS id, p.plan_name AS plan, p.ends_at, u.name_enc, u.phone_enc FROM plan_payments p
     JOIN users u ON u.id = p.client_id AND u.deleted_at IS NULL
     WHERE p.voided_at IS NULL AND p.ends_at > ? AND NOT EXISTS (
       SELECT 1 FROM plan_payments n WHERE n.client_id = p.client_id AND n.voided_at IS NULL AND n.starts_at > p.starts_at)
     ORDER BY p.ends_at LIMIT 300`,
  ).bind(Date.now() - 90 * DAY).all<{ id: string; plan: string; ends_at: number; name_enc: string; phone_enc: string }>()
  return c.json({
    subscribers: await Promise.all(results.map(async ({ name_enc, phone_enc, ...r }) => ({
      ...r, name: await openName(c.env, r.id, name_enc), phone: await openPhone(c.env, r.id, phone_enc),
    }))),
  })
})

plans.get('/clients/:id/plan', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT id, plan_id, plan_name, amount_cents, payment, note, starts_at, ends_at, created_at, voided_at, void_note
     FROM plan_payments WHERE client_id = ? ORDER BY created_at DESC LIMIT 60`,
  ).bind(c.req.param('id')).all()
  return c.json({ payments: results })
})
plans.post('/clients/:id/plan', async (c) => c.json(await pay(c.env, c.get('viewer'), c.req.param('id'), await body(c)), 201))
plans.post('/plan-payments/:id/void', async (c) => {
  await voidPayment(c.env, c.get('viewer'), c.req.param('id'), v.str((await body(c)).note, 'o motivo', 200))
  return c.json({ ok: true })
})
