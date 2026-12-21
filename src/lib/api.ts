export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

export async function api<T = { ok: true }>(path: string, options: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
      headers: options.body === undefined ? undefined : { 'content-type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new ApiError(0, 'Sem conexão. Confira a internet e tente de novo.')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, data?.error ?? 'Algo deu errado. Tente de novo.')
  return data as T
}

/**
 * Deriva a senha no aparelho: ela nunca sai daqui em texto puro, e o servidor não paga o
 * custo de CPU do cálculo. O e-mail serve de sal. Não mude estes números sem um plano de
 * migração, ou as senhas existentes deixam de funcionar.
 */
export async function derivePassword(email: string, password: string) {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 600_000, salt: enc.encode(`barbearia-santos:${email.trim().toLowerCase()}`) }, key, 256,
  )
  return btoa(String.fromCharCode(...new Uint8Array(bits)))
}

export interface User {
  id: string; role: 'client' | 'barber' | 'admin'; name: string; email: string; phone: string | null
  cpf: string | null; birth: string | null; barberId: string | null
  /** Períodos pagos da assinatura, do mais novo para o mais antigo. */
  periods: Period[]
  /** Autorizou o lembrete no WhatsApp. */
  reminders: boolean
}
export interface Period { name: string; services: string[]; starts_at: number; ends_at: number }
export interface Plan { id: string; name: string; price_cents: number; services: string[]; active?: number }
/** Expediente de um dia. Sem abertura, é folga. */
export interface WorkDay { date: string; opens: number | null; closes: number | null; reason: string | null }
export interface Service { id: string; name: string; kind: 'corte' | 'barba' | 'bigode' | 'outro'; duration_min: number; price_cents: number | null }
export interface Shop {
  shop: { name: string; address: string; phone: string }
  plans: Plan[]; google: boolean; reminders: boolean
  /** Só abre para clientes com os preços confirmados e um barbeiro na equipe. */
  open: boolean
  keys: 'ok' | 'new' | 'lost'
  services: Service[]; barbers: { id: string; name: string }[]; hours: { weekday: number; opens: number; closes: number }[]
  today: string; lastDay: string; changeMin: number
}
export interface Item { id: string; name: string; price_cents: number | null; covered?: number }
export type Status = 'scheduled' | 'done' | 'no_show' | 'cancelled'
export interface Appointment { id: string; starts_at: number; ends_at: number; status: Status; total_cents: number | null; payment: string | null; barber_id: string; barber: string; services: Item[] }
export interface StaffAppointment {
  id: string; starts_at: number; ends_at: number; status: Status; barber_id: string; barber: string; client: string; phone?: string | null
  booked: Item[]; performed: Item[]; list_cents: number | null; total_cents: number | null; payment: string | null; note: string | null
  created_role: string
  reminder: 'waiting' | 'skipped' | 'sent' | 'delivered' | 'read' | 'failed' | null
  /** Assinatura que vale na data do atendimento. */
  plan: { name: string; services: string[] } | null
}
export interface Slot { at: number; barbers: string[] }
