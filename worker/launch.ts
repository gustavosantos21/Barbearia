import type { Env } from './config.ts'
import { fromB64 } from './crypto.ts'

/** A cópia de teste no computador funciona com preços fictícios. O site publicado, não. */
const isLocal = (url: string) => new URL(url).hostname === 'localhost'

/** O cliente só marca horário depois que o dono confirma os preços e inclui um barbeiro. */
export async function isOpen(env: Env, url: string) {
  if (isLocal(url)) return true
  const row = await env.DB.prepare(
    `SELECT NOT EXISTS (SELECT 1 FROM services WHERE active = 1 AND provisional = 1)
       AND EXISTS (SELECT 1 FROM services WHERE active = 1) AND EXISTS (SELECT 1 FROM barbers WHERE active = 1) AS ready`,
  ).first<{ ready: number }>()
  return !!row!.ready
}

const is32 = (value: string | undefined) => {
  try { return fromB64(value ?? '').length === 32 } catch { return false }
}

/**
 * 'new': site recém-publicado, falta cadastrar as chaves. 'lost': já há contas, mas alguma chave
 * sumiu; aí gerar outra deixaria os dados ilegíveis, e o certo é repor a guardada.
 */
export async function keyState(env: Env): Promise<'ok' | 'new' | 'lost'> {
  const aes = (env.ENCRYPTION_KEYS ?? '').split(',')
  if (aes.every((k) => is32(k.trim().split(/:(.*)/s)[1])) && is32(env.HASH_KEY) && (env.SETUP_TOKEN ?? '').length >= 12) return 'ok'
  return (await env.DB.prepare('SELECT 1 FROM users LIMIT 1').first()) ? 'lost' : 'new'
}
