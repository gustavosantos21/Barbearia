import type { Context } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { RULES } from './config.ts'
import { isDate, localDate } from './time.ts'

export const fail = (status: 400 | 401 | 403 | 404 | 409 | 429 | 502, message: string): never => {
  throw new HTTPException(status, { message })
}

/** Corpo da requisição. Os campos chegam sem tipo e passam pelos validadores abaixo. */
export async function body(c: Context): Promise<Record<string, any>> {
  const data = await c.req.json().catch(() => null)
  return data && typeof data === 'object' && !Array.isArray(data) ? data : fail(400, 'Pedido inválido.')
}

export const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '')

export function str(v: unknown, label: string, max = 120, min = 1) {
  const s = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : ''
  if (s.length < min) fail(400, `Preencha ${label}.`)
  if (s.length > max) fail(400, `O campo ${label} passou de ${max} caracteres.`)
  return s
}

export function int(v: unknown, label: string, min: number, max: number) {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max)
    fail(400, `Valor inválido em ${label}.`)
  return v as number
}

export function email(v: unknown) {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : ''
  if (s.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) fail(400, 'Confira o e-mail.')
  return s
}

export function phone(v: unknown) {
  let s = digits(v)
  if (s.length > 11 && s.startsWith('55')) s = s.slice(2)
  if (!/^[1-9]{2}9?\d{8}$/.test(s)) fail(400, 'Confira o telefone com DDD.')
  return s
}

export function isCpf(s: string) {
  if (!/^\d{11}$/.test(s) || /^(\d)\1{10}$/.test(s)) return false
  const check = (n: number) => {
    let sum = 0
    for (let i = 0; i < n; i++) sum += Number(s[i]) * (n + 1 - i)
    return ((sum * 10) % 11) % 10 === Number(s[n])
  }
  return check(9) && check(10)
}

export function cpf(v: unknown) {
  const s = digits(v)
  if (!isCpf(s)) fail(400, 'Confira o CPF.')
  return s
}

export function birth(v: unknown, now = Date.now()) {
  if (!isDate(v) || v < '1900-01-01' || v > localDate(now)) return fail(400, 'Confira a data de nascimento.')
  const limit = `${Number(localDate(now).slice(0, 4)) - RULES.minimumAge}${localDate(now).slice(4)}`
  if (v > limit)
    fail(400, `Para menores de ${RULES.minimumAge} anos, a conta precisa ser do responsável.`)
  return v
}

/** Resultado do PBKDF2 feito no navegador: 32 bytes em base64. */
export function derivedPassword(v: unknown) {
  if (typeof v !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(v)) fail(400, 'Senha inválida.')
  return v as string
}
