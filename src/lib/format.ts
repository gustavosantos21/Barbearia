import type { Item, Period, Status } from './api'

const zone = { timeZone: 'America/Sao_Paulo' }
const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const time = new Intl.DateTimeFormat('pt-BR', { ...zone, hour: '2-digit', minute: '2-digit' })
const long = new Intl.DateTimeFormat('pt-BR', { ...zone, weekday: 'long', day: 'numeric', month: 'long' })
const short = new Intl.DateTimeFormat('pt-BR', { ...zone, day: '2-digit', month: '2-digit' })
const stamp = new Intl.DateTimeFormat('pt-BR', { ...zone, day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
const iso = new Intl.DateTimeFormat('en-CA', zone)

const upper = (s: string) => s[0].toUpperCase() + s.slice(1)
export const brl = (cents: number | null) => (cents === null ? 'Consulte' : money.format(cents / 100))
export const hour = (ms: number) => time.format(ms)
export const longDay = (ms: number) => upper(long.format(ms))
export const shortDay = (ms: number) => short.format(ms)
export const dateTime = (ms: number) => stamp.format(ms)
export const dateOf = (ms: number) => iso.format(ms)

/** Meio-dia da data, para formatar sem cair no dia vizinho. */
export const noon = (date: string) => Date.parse(`${date}T15:00:00Z`)
export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10)
export const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()
export const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']

export const minutes = (n: number) => (n < 60 ? `${n} min` : `${Math.floor(n / 60)}h${n % 60 ? String(n % 60).padStart(2, '0') : ''}`)
export const clock = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`
export const fromClock = (s: string) => { const [h, m] = s.split(':').map(Number); return h * 60 + m }

/** Data e hora escritas no fuso da barbearia, em ms. Confere o resultado caso o horário de verão volte. */
export function fromLocal(date: string, clockText: string) {
  const guess = Date.parse(`${date}T${clockText}:00-03:00`)
  const shift = fromClock(hour(guess)) - fromClock(clockText)
  return guess - (shift > 720 ? shift - 1440 : shift < -720 ? shift + 1440 : shift) * 60000
}

export const names = (items: Item[]) => items.map((i) => i.name).join(' + ')
export const sum = (items: { price_cents: number | null }[]) =>
  items.some((i) => i.price_cents === null) ? null : items.reduce((t, i) => t + i.price_cents!, 0)

/** Serviços que a assinatura cobre numa data. */
export const coveredAt = (periods: Period[], at: number) => periods.find((p) => p.starts_at <= at && p.ends_at > at)?.services ?? []
/** Assinatura que não alcança a data. Depois de 90 dias parada, a pessoa já não é tratada como assinante. */
export function lapsed(periods: Period[], at: number) {
  const last = periods[0]
  return last && last.ends_at <= at && at - last.ends_at < 90 * 864e5 ? last : null
}
/** Valor a pagar, já sem o que a assinatura cobre. */
export function due(items: { id: string; price_cents: number | null }[], covered: string[]) {
  const rest = items.filter((i) => !covered.includes(i.id))
  if (items.length && !rest.length) return 'Incluso no seu plano'
  return `${brl(sum(rest))}${rest.length < items.length ? ', o resto está no seu plano' : ''}`
}

/** Último dia de um período, que termina à meia-noite. */
export const dayBefore = (ms: number) => shortDay(ms - 1)
export function planState(ends: number) {
  const days = Math.ceil((ends - Date.now()) / 864e5)
  if (days <= 0) return `Venceu em ${dayBefore(ends)}`
  return days <= 5 ? `Vence em ${dayBefore(ends)}, ${days === 1 ? 'hoje' : `faltam ${days} dias`}` : `Em dia até ${dayBefore(ends)}`
}

const digits = (s: string) => s.replace(/\D/g, '')
export const maskCpf = (s: string) => digits(s).slice(0, 11)
  .replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1-$2')
export const maskPhone = (s: string) => digits(s).slice(0, 11)
  .replace(/^(\d{2})(\d)/, '($1) $2').replace(/(\d{4,5})(\d{4})$/, '$1-$2')

/** "45,50" ou "45" em centavos. */
export function toCents(s: string) {
  const n = Number(s.trim().replace(/\.(?=\d{3})/g, '').replace(',', '.'))
  return s.trim() && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null
}
export const fromCents = (c: number | null) => (c === null ? '' : (c / 100).toFixed(2).replace('.', ','))

export const STATUS: Record<Status, string> = { scheduled: 'Marcado', done: 'Concluído', no_show: 'Não veio', cancelled: 'Cancelado' }
export const PAYMENTS: Record<string, string> = { pix: 'Pix', dinheiro: 'Dinheiro', debito: 'Débito', credito: 'Crédito', outro: 'Outro', plano: 'Plano' }
/** "5541999990000" vira "(41) 99999-0000". */
export const phoneText = (phone: string) => phone.replace(/^55(?=\d{10,11}$)/, '').replace(/^(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3')

export const whatsapp = (phone: string, text = '') =>
  `https://wa.me/${phone.startsWith('55') && phone.length > 11 ? phone : `55${phone}`}${text ? `?text=${encodeURIComponent(text)}` : ''}`

/** Junta dias seguidos com o mesmo horário: "Segunda a sexta". */
export function openingHours(hours: { weekday: number; opens: number; closes: number }[]) {
  const groups: { from: number; to: number; time: string }[] = []
  for (const h of hours) {
    const time = `${clock(h.opens)} às ${clock(h.closes)}`
    const last = groups.at(-1)
    if (last && last.time === time && last.to === h.weekday - 1) last.to = h.weekday
    else groups.push({ from: h.weekday, to: h.weekday, time })
  }
  return groups.map((g) => ({ time: g.time, days: g.from === g.to ? WEEKDAYS[g.from] : `${WEEKDAYS[g.from]} a ${WEEKDAYS[g.to].toLowerCase()}` }))
}
