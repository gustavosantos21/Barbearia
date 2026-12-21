import { DAY, MIN, SHOP } from './config.ts'

const parts = new Intl.DateTimeFormat('en-CA', {
  timeZone: SHOP.timeZone, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
})

function local(ms: number) {
  const p = Object.fromEntries(parts.formatToParts(ms).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) }
}

/** "2026-12-21" no fuso da barbearia. */
export const localDate = (ms: number) => local(ms).date

export const isDate = (s: unknown): s is string =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) &&
  new Date(`${s}T00:00:00Z`).toISOString().startsWith(s)

/** Meia-noite local de uma data, em milissegundos UTC. */
export function startOfDay(date: string) {
  const utc = Date.parse(`${date}T00:00:00Z`)
  const seen = local(utc)
  const offset = (Date.parse(`${seen.date}T00:00:00Z`) + seen.minutes * MIN) - utc
  return utc - offset
}

export const nextDate = (date: string) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + DAY).toISOString().slice(0, 10)

export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()
