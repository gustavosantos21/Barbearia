import type { Env } from './config.ts'

const utf8 = new TextEncoder()
const text = new TextDecoder()

export const toB64 = (bytes: ArrayBuffer | Uint8Array) => {
  let s = ''
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b)
  return btoa(s)
}
export const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
export const toB64Url = (bytes: ArrayBuffer | Uint8Array) =>
  toB64(bytes).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')

export const randomToken = () => toB64Url(crypto.getRandomValues(new Uint8Array(32)))

const keyCache = new Map<string, Promise<CryptoKey>>()
const cached = (id: string, make: () => Promise<CryptoKey>) => {
  let key = keyCache.get(id)
  if (!key) keyCache.set(id, (key = make()))
  return key
}

function dataKeys(env: Env) {
  const keys = (env.ENCRYPTION_KEYS ?? '').split(',').map((entry) => {
    const [id, value] = entry.trim().split(/:(.*)/s)
    return { id, value }
  })
  if (!keys[0]?.value) throw new Error('ENCRYPTION_KEYS não configurada')
  return keys
}
const aesKey = (value: string) =>
  cached(`aes:${value}`, async () => {
    const raw = fromB64(value)
    if (raw.length !== 32) throw new Error('ENCRYPTION_KEYS precisa de 32 bytes por chave')
    return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
  })

/**
 * Cifra um campo. `context` (tabela, coluna e id da linha) entra na autenticação:
 * um valor copiado para outra linha ou coluna deixa de abrir.
 * A última chave da lista é usada para gravar; todas servem para ler.
 */
export async function encrypt(env: Env, value: string, context: string) {
  const { id, value: raw } = dataKeys(env).at(-1)!
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: utf8.encode(context) },
    await aesKey(raw),
    utf8.encode(value),
  )
  return `${id}.${toB64(iv)}.${toB64(sealed)}`
}

export async function decrypt(env: Env, stored: string, context: string) {
  const [id, iv, sealed] = stored.split('.')
  const key = dataKeys(env).find((k) => k.id === id)
  if (!key) throw new Error(`Chave ${id} ausente em ENCRYPTION_KEYS`)
  return text.decode(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromB64(iv), additionalData: utf8.encode(context) },
      await aesKey(key.value),
      fromB64(sealed),
    ),
  )
}

export const decryptOr = async (env: Env, stored: string | null, context: string) =>
  stored ? decrypt(env, stored, context) : null

/** HMAC com uma chave própria por finalidade, derivada de HASH_KEY. */
export async function mac(env: Env, purpose: 'index' | 'password' | 'audit' | 'rate', value: string) {
  if (!env.HASH_KEY) throw new Error('HASH_KEY não configurada')
  const key = await cached(`mac:${purpose}:${env.HASH_KEY}`, async () => {
    const alg = { name: 'HMAC', hash: 'SHA-256' }
    const root = await crypto.subtle.importKey('raw', fromB64(env.HASH_KEY), alg, false, ['sign'])
    const derived = await crypto.subtle.sign('HMAC', root, utf8.encode(purpose))
    return crypto.subtle.importKey('raw', derived, alg, false, ['sign'])
  })
  return toB64Url(await crypto.subtle.sign('HMAC', key, utf8.encode(value)))
}

/** Índice para achar CPF, e-mail, telefone e afins sem decifrar a tabela. */
export const blindIndex = (env: Env, field: 'email' | 'phone' | 'cpf' | 'google' | 'whatsapp', value: string) =>
  mac(env, 'index', `${field}:${value}`)

export const sha256 = async (value: string) =>
  toB64Url(await crypto.subtle.digest('SHA-256', utf8.encode(value)))

export function sameText(a: string, b: string) {
  const x = utf8.encode(a)
  const y = utf8.encode(b)
  if (x.length !== y.length) return false
  let diff = 0
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i]
  return diff === 0
}

/**
 * A parte cara da senha (PBKDF2, 600 mil rodadas) roda no aparelho do cliente, porque o
 * plano gratuito dá 10 ms de CPU por requisição. Aqui o resultado ainda recebe sal e um
 * segredo que não fica no banco, então um vazamento do banco não basta para entrar.
 */
export const hashPassword = (env: Env, salt: string, derived: string) =>
  mac(env, 'password', `${salt}:${derived}`)
