import { mutate, violates } from './audit.ts'
import type { Viewer } from './auth.ts'
import { busyTimes, enqueue, type Busy } from './calendar.ts'
import { DAY, MIN, RULES, type Env } from './config.ts'
import { encrypt } from './crypto.ts'
import { coveredServices } from './plans.ts'
import { remind } from './reminders.ts'
import { localDate, nextDate, startOfDay, weekday } from './time.ts'
import { fail } from './validate.ts'

export interface Service {
  id: string; name: string; kind: string; duration_min: number; price_cents: number | null; active: number; sort: number
}
export interface Appointment {
  id: string; client_id: string | null; guest_enc: string | null; barber_id: string
  starts_at: number; ends_at: number; status: 'scheduled' | 'done' | 'no_show' | 'cancelled'
  revision: number; total_cents: number | null
}

const SLOT = RULES.slotMin * MIN

export async function pickServices(env: Env, ids: unknown, includeInactive = false) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 10 || ids.some((i) => typeof i !== 'string'))
    return fail(400, 'Escolha pelo menos um serviço.')
  const unique = [...new Set(ids as string[])]
  const { results } = await env.DB.prepare(
    'SELECT * FROM services WHERE (active = 1 OR ?) AND id IN (SELECT value FROM json_each(?)) ORDER BY sort, name',
  ).bind(includeInactive ? 1 : 0, JSON.stringify(unique)).all<Service>()
  if (results.length !== unique.length) fail(409, 'Um dos serviços saiu do cardápio. Escolha de novo.')
  return results
}

/** Duração total, arredondada para blocos de 15 minutos. */
export const lengthOf = (services: Service[]) =>
  Math.ceil(services.reduce((sum, s) => sum + s.duration_min, 0) / RULES.slotMin) * SLOT

const blocks = (from: number, to: number) => {
  const list: number[] = []
  for (let t = from; t < to; t += SLOT) list.push(t)
  return list
}

/** Horários livres de um dia: início em ms e quais barbeiros atendem. */
export async function availability(env: Env, date: string, length: number, barberId: string | null, ignore = '') {
  const now = Date.now()
  const today = localDate(now)
  if (date < today || date > localDate(now + RULES.horizonDays * DAY)) return []
  const from = startOfDay(date)
  const to = startOfDay(nextDate(date))
  const [hours, off, taken] = (await env.DB.batch([
    env.DB.prepare(
      `SELECT b.id, b.calendar_enc, h.opens, h.closes, h.break_start, h.break_end
       FROM barbers b JOIN barber_hours h ON h.barber_id = b.id AND h.weekday = ?
       WHERE b.active = 1 AND (? IS NULL OR b.id = ?) ORDER BY b.display_name`,
    ).bind(weekday(date), barberId, barberId),
    env.DB.prepare('SELECT barber_id, starts_at, ends_at FROM time_off WHERE starts_at < ? AND ends_at > ?').bind(to, from),
    env.DB.prepare('SELECT barber_id, slot_at FROM slots WHERE slot_at >= ? AND slot_at < ? AND appointment_id <> ?')
      .bind(from, to, ignore),
  ])) as [
    D1Result<{ id: string; calendar_enc: string | null; opens: number; closes: number; break_start: number | null; break_end: number | null }>,
    D1Result<{ barber_id: string | null; starts_at: number; ends_at: number }>,
    D1Result<{ barber_id: string; slot_at: number }>,
  ]
  const used = new Set(taken.results.map((s) => `${s.barber_id}:${s.slot_at}`))
  const free = new Map<number, string[]>()

  await Promise.all(hours.results.map(async (h) => {
    const busy: Busy[] = [
      ...off.results.filter((o) => !o.barber_id || o.barber_id === h.id).map((o) => ({ from: o.starts_at, to: o.ends_at })),
      ...(await busyTimes(env, h.id, h.calendar_enc, from, to)),
    ]
    if (h.break_start !== null && h.break_end !== null)
      busy.push({ from: from + h.break_start * MIN, to: from + h.break_end * MIN })
    for (let t = from + h.opens * MIN; t + length <= from + h.closes * MIN; t += SLOT) {
      if (t < now + RULES.leadMin * MIN) continue
      if (busy.some((b) => b.from < t + length && b.to > t)) continue
      if (blocks(t, t + length).some((s) => used.has(`${h.id}:${s}`))) continue
      free.set(t, [...(free.get(t) ?? []), h.id])
    }
  }))
  return [...free].sort((a, b) => a[0] - b[0]).map(([at, barbers]) => ({ at, barbers }))
}

const takeSlots = (env: Env, id: string, barberId: string, from: number, to: number) =>
  env.DB.prepare('INSERT INTO slots (barber_id, slot_at, appointment_id) SELECT ?1, value, ?2 FROM json_each(?3)')
    .bind(barberId, id, JSON.stringify(blocks(from, to)))

const addItems = (env: Env, id: string, revision: number, phase: 'booked' | 'performed', services: Service[], covered: string[] = []) =>
  services.map((s) => env.DB.prepare(
    `INSERT INTO appointment_items (appointment_id, revision, phase, service_id, service_name, duration_min, price_cents, covered)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(id, revision, phase, s.id, s.name, s.duration_min, s.price_cents, covered.includes(s.id) ? 1 : 0))

const taken = () => fail(409, 'Esse horário acabou de ser ocupado. Escolha outro.')

export async function book(env: Env, viewer: Viewer, input: {
  clientId: string | null; guest?: string; barberId: string; startsAt: number; services: Service[]
}) {
  const id = crypto.randomUUID()
  const endsAt = input.startsAt + lengthOf(input.services)
  const guest = input.guest ? await encrypt(env, input.guest, `appointments.guest:${id}`) : null
  try {
    await mutate(env, [
      env.DB.prepare(
        `INSERT INTO appointments (id, client_id, guest_enc, barber_id, starts_at, ends_at, status, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'scheduled', ?, ?)`,
      ).bind(id, input.clientId, guest, input.barberId, input.startsAt, endsAt, viewer.id, Date.now()),
      env.DB.prepare('INSERT INTO appointment_revisions VALUES (?, 1)').bind(id),
      ...addItems(env, id, 1, 'booked', input.services),
      takeSlots(env, id, input.barberId, input.startsAt, endsAt),
      enqueue(env, id, input.barberId),
      remind(env, id, input.startsAt),
    ], {
      actorId: viewer.id, actorRole: viewer.role, action: 'agendamento.criado', entity: 'appointment', entityId: id,
      data: { barbeiro: input.barberId, inicio: input.startsAt, servicos: input.services.map((s) => s.name), encaixe: !input.clientId },
    })
  } catch (e) {
    if (violates(e, 'slots.')) return taken()
    throw e
  }
  return id
}

export const getAppointment = (env: Env, id: string) =>
  env.DB.prepare('SELECT * FROM appointments WHERE id = ?').bind(id).first<Appointment>()

/** Toda mudança depois da criação passa por aqui: revisão nova, agenda e auditoria juntas. */
async function change(
  env: Env, viewer: Viewer, a: Appointment, action: string,
  set: Record<string, string | number | null>, data: Record<string, unknown>, extra: D1PreparedStatement[] = [],
) {
  const cols = Object.keys(set)
  try {
    await mutate(env, [
      env.DB.prepare('INSERT INTO appointment_revisions VALUES (?, ?)').bind(a.id, a.revision + 1),
      env.DB.prepare(`UPDATE appointments SET revision = revision + 1${cols.map((c) => `, ${c} = ?`).join('')} WHERE id = ?`)
        .bind(...Object.values(set), a.id),
      ...extra,
      enqueue(env, a.id, a.barber_id),
    ], { actorId: viewer.id, actorRole: viewer.role, action, entity: 'appointment', entityId: a.id, data })
  } catch (e) {
    if (violates(e, 'slots.')) return taken()
    if (violates(e, 'appointment_revisions.')) return fail(409, 'Este agendamento acabou de mudar. Atualize a página.')
    throw e
  }
}

const mustBeOpen = (a: Appointment) => {
  if (a.status !== 'scheduled') fail(409, 'Este agendamento já foi encerrado.')
}
const freeSlots = (env: Env, id: string) => env.DB.prepare('DELETE FROM slots WHERE appointment_id = ?').bind(id)

export async function cancel(env: Env, viewer: Viewer, a: Appointment, note: string | null) {
  mustBeOpen(a)
  await change(env, viewer, a, 'agendamento.cancelado',
    { status: 'cancelled', closed_by: viewer.id, closed_at: Date.now(), note }, { motivo: note }, [freeSlots(env, a.id)])
}

export async function move(env: Env, viewer: Viewer, a: Appointment, barberId: string, startsAt: number) {
  mustBeOpen(a)
  const endsAt = startsAt + (a.ends_at - a.starts_at)
  await change(env, viewer, a, barberId === a.barber_id ? 'agendamento.remarcado' : 'agendamento.transferido',
    { barber_id: barberId, starts_at: startsAt, ends_at: endsAt },
    { de: { barbeiro: a.barber_id, inicio: a.starts_at }, para: { barbeiro: barberId, inicio: startsAt } },
    [freeSlots(env, a.id), takeSlots(env, a.id, barberId, startsAt, endsAt), enqueue(env, a.id, barberId),
      ...(startsAt === a.starts_at ? [] : [remind(env, a.id, startsAt)])])
}

function mayClose(viewer: Viewer, a: Appointment, note: string | null) {
  if (a.status === 'cancelled') fail(409, 'Este agendamento foi cancelado.')
  if (a.status !== 'scheduled') {
    if (viewer.role !== 'admin' && localDate(a.starts_at) !== localDate(Date.now()))
      fail(403, 'Você só corrige atendimentos de hoje. Para os outros dias, peça ao dono.')
    if (!note) fail(400, 'Escreva o motivo da correção.')
  }
  if (a.starts_at > Date.now() + 60 * MIN) fail(409, 'Ainda não chegou a hora deste atendimento.')
}

export const PAYMENTS = ['pix', 'dinheiro', 'debito', 'credito', 'outro']

export async function complete(env: Env, viewer: Viewer, a: Appointment, input: {
  services: Service[]; totalCents: number; payment: string; note: string | null
}) {
  mayClose(viewer, a, input.note)
  // Vale o preço que o cliente viu ao marcar; serviço acrescentado na hora usa a tabela atual.
  const { results: booked } = await env.DB.prepare(
    'SELECT service_id, price_cents FROM appointment_items WHERE appointment_id = ? AND revision = 1',
  ).bind(a.id).all<{ service_id: string; price_cents: number | null }>()
  const services = input.services.map((s) => ({
    ...s, price_cents: booked.find((b) => b.service_id === s.id)?.price_cents ?? s.price_cents,
  }))
  // A assinatura em dia na data do atendimento cobre os serviços do plano.
  const plan = await coveredServices(env, a.client_id, a.starts_at)
  const covered = services.filter((s) => plan.includes(s.id)).map((s) => s.id)
  const due = services.filter((s) => !covered.includes(s.id))
  const payment = covered.length && input.totalCents === 0 ? 'plano' : input.payment
  if (payment !== 'plano' && !PAYMENTS.includes(payment)) fail(400, 'Escolha a forma de pagamento.')
  const priced = due.every((s) => s.price_cents !== null)
  const list = priced ? due.reduce((sum, s) => sum + s.price_cents!, 0) : null
  if (list !== null && list !== input.totalCents && !input.note)
    fail(400, 'O valor está diferente da tabela. Escreva o motivo.')
  const action = a.status === 'scheduled' ? 'atendimento.concluido' : 'atendimento.corrigido'
  await change(env, viewer, a, action,
    { status: 'done', closed_by: viewer.id, closed_at: Date.now(), list_cents: list, total_cents: input.totalCents, payment, note: input.note },
    { servicos: services.map((s) => s.name), tabela: list, cobrado: input.totalCents, pagamento: payment, plano: covered.length ? covered : undefined, motivo: input.note, antes: a.status === 'scheduled' ? undefined : { situacao: a.status, cobrado: a.total_cents } },
    addItems(env, a.id, a.revision + 1, 'performed', services, covered))
}

export async function noShow(env: Env, viewer: Viewer, a: Appointment, note: string | null) {
  mayClose(viewer, a, note)
  if (a.starts_at > Date.now()) fail(409, 'Ainda não chegou a hora deste atendimento.')
  await change(env, viewer, a, a.status === 'scheduled' ? 'atendimento.falta' : 'atendimento.corrigido',
    { status: 'no_show', closed_by: viewer.id, closed_at: Date.now(), list_cents: null, total_cents: null, payment: null, note },
    { situacao: 'no_show', motivo: note, antes: a.status === 'scheduled' ? undefined : { situacao: a.status, cobrado: a.total_cents } })
}

/** Desfaz um encerramento ou cancelamento. Só o dono chega aqui. */
export async function reopen(env: Env, viewer: Viewer, a: Appointment, note: string) {
  if (a.status === 'scheduled') fail(409, 'Este agendamento já está aberto.')
  await change(env, viewer, a, 'atendimento.reaberto',
    { status: 'scheduled', closed_by: null, closed_at: null, list_cents: null, total_cents: null, payment: null, note: null },
    { motivo: note, antes: { situacao: a.status, cobrado: a.total_cents } },
    // O cancelamento liberou o horário; os outros encerramentos não.
    a.status === 'cancelled' ? [takeSlots(env, a.id, a.barber_id, a.starts_at, a.ends_at)] : [])
}

export { SLOT }
