import { Hono } from 'hono'
import { clientIp, rateLimit, startSession, type App } from '../auth.ts'
import { MIN } from '../config.ts'
import { blindIndex } from '../crypto.ts'
import { authUrl, finish, googleOn, keepPending, pending } from '../google.ts'
import { fail } from '../validate.ts'

/** Entrar com a conta Google. São páginas, não chamadas: por isso respondem com desvios. */
export const google = new Hono<App>()

google.get('/start', async (c) => {
  if (!googleOn(c.env)) return c.redirect('/entrar')
  return c.redirect(await authUrl(c, c.req.query('back') === '/agendar' ? '/agendar' : ''))
})

google.get('/callback', async (c) => {
  if (!googleOn(c.env)) return c.redirect('/entrar')
  await rateLimit(c, 'google', clientIp(c), 30, 15 * MIN)
  const done = await finish(c)
  if (!done) return c.redirect('/entrar?google=erro')
  const { user, back } = done
  const known = await c.env.DB.prepare('SELECT id, role FROM users WHERE google_idx = ? AND deleted_at IS NULL')
    .bind(await blindIndex(c.env, 'google', user.sub)).first<{ id: string; role: string }>()
  if (known) {
    await startSession(c, known.id)
    return c.redirect(back || (known.role === 'client' ? '/conta' : '/painel'))
  }
  await keepPending(c, user)
  const next = back ? '&volta=agendar' : ''
  // Conta antiga com o mesmo e-mail: o cadastro não confirma e-mail, então a senha é que prova de quem ela é.
  const same = await c.env.DB.prepare('SELECT 1 FROM users WHERE email_idx = ?').bind(await blindIndex(c.env, 'email', user.email)).first()
  return c.redirect(same ? `/entrar?google=ligar${next}` : `/criar-conta?google=novo${next}`)
})

/** Nome e e-mail que o Google informou, para completar o cadastro. */
google.get('/pending', async (c) => {
  const user = await pending(c)
  if (!user) return fail(404, 'O tempo para concluir passou. Entre com o Google de novo.')
  return c.json({ name: user.name, email: user.email })
})
