import { MIN, SHOP, type Env } from './config.ts'
import { decrypt, decryptOr, fromB64, toB64Url } from './crypto.ts'
import { openName } from './auth.ts'

/**
 * Cada barbeiro compartilha a própria agenda com a conta de serviço da barbearia, com a
 * permissão "Fazer alterações nos eventos". Não há login do Google para expirar.
 */
interface ServiceAccount { client_email: string; private_key: string }

export function serviceAccount(env: Env): ServiceAccount | null {
  if (!env.GOOGLE_SERVICE_ACCOUNT) return null
  try {
    const sa = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT)
    return sa.client_email && sa.private_key ? sa : null
  } catch {
    console.error('GOOGLE_SERVICE_ACCOUNT não é um JSON válido')
    return null
  }
}

export const calendarField = (barberId: string) => `barbers.calendar:${barberId}`

let token: { value: string; expires: number; email: string } | null = null

async function accessToken(sa: ServiceAccount) {
  if (token && token.email === sa.client_email && token.expires > Date.now() + MIN) return token.value
  const enc = (v: unknown) => toB64Url(new TextEncoder().encode(JSON.stringify(v)))
  const now = Math.floor(Date.now() / 1000)
  const unsigned = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({
    iss: sa.client_email, aud: 'https://oauth2.googleapis.com/token',
    scope: 'https://www.googleapis.com/auth/calendar.events', iat: now, exp: now + 3600,
  })}`
  const key = await crypto.subtle.importKey(
    'pkcs8', fromB64(sa.private_key.replace(/-----[^-]+-----|\s/g, '')),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'],
  )
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned))
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${toB64Url(signature)}`,
    }),
    signal: AbortSignal.timeout(8000),
  })
  if (!res.ok) {
    await res.body?.cancel()
    throw new Error(`Google recusou a conta de serviço (${res.status})`)
  }
  const data = await res.json<{ access_token: string; expires_in: number }>()
  token = { value: data.access_token, expires: Date.now() + data.expires_in * 1000, email: sa.client_email }
  return token.value
}

async function google(sa: ServiceAccount, method: string, calendar: string, path: string, body?: unknown, timeout = 8000) {
  return fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendar)}/events${path}`, {
    method,
    headers: { authorization: `Bearer ${await accessToken(sa)}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeout),
  })
}

/** O Google aceita ids com 0-9 e a-v, então o id do agendamento serve sem os traços. */
const eventId = (appointmentId: string) => `bs${appointmentId.replaceAll('-', '')}`

async function putEvent(sa: ServiceAccount, calendar: string, id: string, event: object) {
  let res = await google(sa, 'PUT', calendar, `/${id}`, event)
  if (res.status === 404) {
    await res.body?.cancel()
    res = await google(sa, 'POST', calendar, '', { id, ...event })
  }
  await res.body?.cancel()
  if (!res.ok) throw new Error(explain(res.status))
}

async function deleteEvent(sa: ServiceAccount, calendar: string, id: string) {
  const res = await google(sa, 'DELETE', calendar, `/${id}`)
  await res.body?.cancel()
  if (!res.ok && res.status !== 404 && res.status !== 410) throw new Error(explain(res.status))
}

const explain = (status: number) =>
  status === 404 ? 'O Google não encontrou esta agenda. Confira o e-mail e o compartilhamento.'
  : status === 403 ? 'A agenda foi compartilhada sem a permissão "Fazer alterações nos eventos".'
  : `O Google respondeu com erro ${status}.`

/** Cria e apaga um evento para confirmar que a permissão de escrita funciona. */
export async function testCalendar(env: Env, calendar: string) {
  const sa = serviceAccount(env)
  if (!sa) throw new Error('A conta de serviço do Google ainda não foi configurada.')
  const id = eventId(crypto.randomUUID())
  const at = Date.now()
  await putEvent(sa, calendar, id, {
    summary: `Teste ${SHOP.name}`, status: 'confirmed', transparency: 'transparent',
    start: { dateTime: new Date(at).toISOString() }, end: { dateTime: new Date(at + 15 * MIN).toISOString() },
  })
  await deleteEvent(sa, calendar, id)
}

export interface Busy { from: number; to: number }
const busyCache = new Map<string, { at: number; busy: Busy[] }>()

/**
 * Compromissos pessoais que o barbeiro marcou direto no Google. Pede só início e fim, nunca o
 * título. Se o Google estiver fora do ar, o agendamento segue com os dados do próprio sistema.
 */
export async function busyTimes(env: Env, barberId: string, calendarEnc: string | null, from: number, to: number) {
  const sa = serviceAccount(env)
  if (!sa || !calendarEnc) return []
  const cacheKey = `${barberId}:${from}:${calendarEnc}`
  const hit = busyCache.get(cacheKey)
  if (hit && Date.now() - hit.at < MIN) return hit.busy
  try {
    const calendar = await decrypt(env, calendarEnc, calendarField(barberId))
    const query = new URLSearchParams({
      timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(),
      singleEvents: 'true', maxResults: '250', timeZone: 'UTC',
      fields: 'items(id,status,transparency,start,end)',
    })
    const res = await google(sa, 'GET', calendar, `?${query}`, undefined, 3000)
    if (!res.ok) {
      await res.body?.cancel()
      throw new Error(explain(res.status))
    }
    type When = { dateTime?: string; date?: string }
    const { items = [] } = await res.json<{
      items?: { id: string; status?: string; transparency?: string; start: When; end: When }[]
    }>()
    const busy = items
      .filter((e) => !/^bs[0-9a-f]{32}$/.test(e.id) && e.status !== 'cancelled' && e.transparency !== 'transparent')
      // Evento de dia inteiro vem só com a data; o intervalo pedido já é um dia local.
      .map((e) => e.start.dateTime && e.end.dateTime
        ? { from: Date.parse(e.start.dateTime), to: Date.parse(e.end.dateTime) }
        : { from, to })
    if (busyCache.size > 500) busyCache.clear()
    busyCache.set(cacheKey, { at: Date.now(), busy })
    return busy
  } catch (e) {
    console.error('Leitura do Google Agenda falhou', (e as Error).message)
    return []
  }
}

/** Entra na mesma transação do agendamento, então nenhuma mudança fica sem ir para a agenda. */
export const enqueue = (env: Env, appointmentId: string, barberId: string) =>
  env.DB.prepare(
    `INSERT INTO calendar_jobs (appointment_id, barber_id, next_at)
     SELECT ?1, id, ?3 FROM barbers WHERE id = ?2 AND calendar_enc IS NOT NULL
     ON CONFLICT (appointment_id, barber_id) DO UPDATE SET version = version + 1, attempts = 0, next_at = ?3`,
  ).bind(appointmentId, barberId, Date.now())

const MAX_ATTEMPTS = 12

export async function processJobs(env: Env, limit = 5) {
  const sa = serviceAccount(env)
  if (!sa) return
  const now = Date.now()
  const { results: jobs } = await env.DB.prepare(
    `UPDATE calendar_jobs SET leased_until = ?1 + 60000 WHERE rowid IN (
       SELECT rowid FROM calendar_jobs WHERE next_at <= ?1 AND leased_until <= ?1 AND attempts < ${MAX_ATTEMPTS}
       ORDER BY next_at LIMIT ?2)
     RETURNING appointment_id, barber_id, version, attempts`,
  ).bind(now, limit).all<{ appointment_id: string; barber_id: string; version: number; attempts: number }>()

  await Promise.all(jobs.map(async (job) => {
    const where = 'WHERE appointment_id = ? AND barber_id = ?'
    try {
      const a = await env.DB.prepare(
        `SELECT a.*, b.calendar_enc, u.name_enc,
           (SELECT group_concat(service_name, ' + ' ORDER BY rowid) FROM appointment_items
            WHERE appointment_id = a.id AND revision = 1) AS services
         FROM appointments a JOIN barbers b ON b.id = ?2 LEFT JOIN users u ON u.id = a.client_id
         WHERE a.id = ?1`,
      ).bind(job.appointment_id, job.barber_id).first<{
        id: string; barber_id: string; client_id: string | null; guest_enc: string | null; name_enc: string | null
        status: string; starts_at: number; ends_at: number; calendar_enc: string | null; services: string
      }>()
      if (a?.calendar_enc) {
        const calendar = await decrypt(env, a.calendar_enc, calendarField(job.barber_id))
        if (a.status !== 'cancelled' && a.barber_id === job.barber_id) {
          const name = (await openName(env, a.client_id, a.name_enc))
            ?? (await decryptOr(env, a.guest_enc, `appointments.guest:${a.id}`)) ?? 'Cliente'
          await putEvent(sa, calendar, eventId(a.id), {
            // Só o primeiro nome vai para o Google.
            summary: `${a.services} · ${name.split(' ')[0]}`,
            description: `Agendado pelo site da ${SHOP.name}. Para mudar ou cancelar, use o painel.`,
            location: SHOP.address, status: 'confirmed',
            start: { dateTime: new Date(a.starts_at).toISOString(), timeZone: SHOP.timeZone },
            end: { dateTime: new Date(a.ends_at).toISOString(), timeZone: SHOP.timeZone },
          })
        } else {
          await deleteEvent(sa, calendar, eventId(a.id))
        }
      }
      // Se o agendamento mudou durante o envio, a versão subiu e o item continua na fila.
      await env.DB.batch([
        env.DB.prepare(`DELETE FROM calendar_jobs ${where} AND version = ?`).bind(job.appointment_id, job.barber_id, job.version),
        env.DB.prepare(`UPDATE calendar_jobs SET leased_until = 0 ${where}`).bind(job.appointment_id, job.barber_id),
      ])
    } catch (e) {
      const wait = Math.min(2 ** job.attempts, 360) * MIN
      await env.DB.prepare(
        `UPDATE calendar_jobs SET leased_until = 0, attempts = attempts + 1, next_at = ?, last_error = ? ${where}`,
      ).bind(Date.now() + wait, (e as Error).message.slice(0, 200), job.appointment_id, job.barber_id).run()
    }
  }))
}
