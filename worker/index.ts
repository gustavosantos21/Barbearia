import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import type { App } from './auth.ts'
import { processJobs } from './calendar.ts'
import type { Env } from './config.ts'
import { processReminders } from './reminders.ts'
import { account } from './routes/account.ts'
import { admin } from './routes/admin.ts'
import { backup } from './routes/backup.ts'
import { client } from './routes/client.ts'
import { google } from './routes/google.ts'
import { plans } from './routes/plans.ts'
import { staff } from './routes/staff.ts'
import { team } from './routes/team.ts'
import { whatsapp } from './routes/whatsapp.ts'

const app = new Hono<App>().basePath('/api')

// Antes da conferência de origem: quem chama é a Meta, e a prova é a assinatura.
app.route('/whatsapp', whatsapp)

app.use(async (c, next) => {
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
    // Só o próprio site pode enviar mudanças em nome de quem está logado.
    const origin = c.req.header('origin')
    if (!origin || !URL.canParse(origin) || new URL(origin).host !== new URL(c.req.url).host)
      throw new HTTPException(403, { message: 'Origem não permitida.' })
  }
  await next()
  c.header('cache-control', 'no-store')
  c.header('x-content-type-options', 'nosniff')
  // Envia a mudança ao Google logo depois da resposta; o cron cobre o que falhar.
  if (c.req.method !== 'GET' && c.res.ok) c.executionCtx.waitUntil(processJobs(c.env))
})

app.route('/', account)
app.route('/', client)
app.route('/staff', staff) // confere o acesso antes das rotas de team
app.route('/staff', team)
app.route('/admin', admin) // confere o acesso antes das rotas de plans
app.route('/admin', plans)
app.route('/admin/backup', backup)
app.route('/google', google)

app.notFound((c) => c.json({ error: 'Endereço não encontrado.' }, 404))
app.onError((e, c) => {
  if (e instanceof HTTPException) return c.json({ error: e.message }, e.status)
  console.error(e)
  return c.json({ error: 'Algo deu errado do nosso lado. Tente de novo.' }, 500)
})

export default {
  fetch: app.fetch,
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(processJobs(env))
    ctx.waitUntil(processReminders(env))
    const now = Date.now()
    ctx.waitUntil(env.DB.batch(['sessions', 'password_links'].map((t) =>
      env.DB.prepare(`DELETE FROM ${t} WHERE expires_at < ?`).bind(now),
    ).concat(env.DB.prepare('DELETE FROM rate_limits WHERE resets_at < ?').bind(now))))
  },
} satisfies ExportedHandler<Env>
