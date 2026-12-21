import { Hono } from 'hono'
import { event, mutate } from '../audit.ts'
import type { App } from '../auth.ts'
import { DAY, type Env } from '../config.ts'
import { body } from '../validate.ts'
import * as v from '../validate.ts'

/** Cópia de segurança que o dono baixa. Os dados pessoais vão como estão no banco: criptografados. */
export const backup = new Hono<App>()

/** Acessos temporários ficam de fora: não servem para recuperar nada. */
const SKIP = ['sessions', 'password_links', 'rate_limits', 'd1_migrations']
const PAGE = 500
const EVERY = 7 * DAY

/** Das tabelas mais novas para as mais antigas: quem é citado é lido depois de quem cita. */
async function tables(env: Env) {
  const { results } = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY rowid DESC").all<{ name: string }>()
  return results.map((t) => t.name).filter((name) => /^[a-z]\w*$/.test(name) && !name.startsWith('sqlite_') && !SKIP.includes(name))
}

backup.get('/', async (c) => {
  const [last, client] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT at FROM audit_log WHERE action = 'copia.baixada' ORDER BY seq DESC LIMIT 1"),
    c.env.DB.prepare("SELECT 1 FROM users WHERE role = 'client' LIMIT 1"),
  ])
  const at = (last.results[0] as { at: number } | undefined)?.at ?? null
  return c.json({ last: at, due: client.results.length > 0 && Date.now() - (at ?? 0) > EVERY, tables: await tables(c.env) })
})

backup.get('/:table', async (c) => {
  const table = c.req.param('table')
  if (!(await tables(c.env)).includes(table)) return v.fail(404, 'Tabela não encontrada.')
  const { results } = await c.env.DB.prepare(`SELECT rowid AS _pos, * FROM ${table} WHERE rowid > ? ORDER BY rowid LIMIT ${PAGE}`)
    .bind(Number(c.req.query('after')) || 0).all<Record<string, unknown>>()
  return c.json({ rows: results.map(({ _pos, ...row }) => row), next: results.length === PAGE ? results.at(-1)!._pos : null })
})

backup.post('/', async (c) => {
  const rows = v.int((await body(c)).rows, 'registros', 0, 100_000_000)
  await mutate(c.env, [], event(c.get('viewer'), 'copia.baixada', 'backup', null, { registros: rows }))
  return c.json({ ok: true })
})
