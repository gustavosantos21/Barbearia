import { AnimatePresence, motion } from 'motion/react'
import { useState, type FormEvent } from 'react'
import { Alert, Dialog, Field, Loading, Toggle } from '../../components/ui'
import { api, type Shop, type StaffAppointment, type WorkDay } from '../../lib/api'
import { addDays, brl, dateOf, fromCents, fromLocal, hour, longDay, maskPhone, minutes, names, noon, PAYMENTS, STATUS, sum, toCents, weekdayOf, whatsapp } from '../../lib/format'
import { useAction, useLoad, useShop, useUser } from '../../lib/state'
import { Week } from './Week'

type Open = { kind: 'view' | 'close' | 'move' | 'cancel' | 'reopen'; a: StaffAppointment } | { kind: 'walkin' } | null

const REMINDER: Partial<Record<NonNullable<StaffAppointment['reminder']>, string>> = {
  sent: 'Lembrete enviado', delivered: 'Lembrete entregue', read: 'Lembrete lido', failed: 'O lembrete não chegou. Mande uma mensagem.',
}

const SPAN = { month: 'long', day: 'numeric', timeZone: 'UTC' } as const
/** "21 a 27 de dezembro", ou "28 de dezembro a 3 de janeiro". */
function weekTitle(from: string) {
  const [a, b] = [from, addDays(from, 6)].map((d) => new Date(d).toLocaleDateString('pt-BR', SPAN))
  return from.slice(0, 7) === addDays(from, 6).slice(0, 7) ? `${Number(from.slice(8))} a ${b}` : `${a} a ${b}`
}

export function Agenda() {
  const { user } = useUser()
  const { data: shop } = useShop()
  const [date, setDate] = useState(() => dateOf(Date.now()))
  const [view, setView] = useState<'week' | 'day'>('week')
  const [barber, setBarber] = useState('')
  const week = view === 'week'
  const monday = addDays(date, -((weekdayOf(date) + 6) % 7))
  const { data, error, loading, reload } = useLoad<{ appointments: StaffAppointment[]; days: WorkDay[] }>(`/staff/agenda?date=${week ? monday : date}&days=${week ? 7 : 1}&barber=${barber}`)
  const [open, setOpen] = useState<Open>(null)
  const admin = user!.role === 'admin'
  // Ao trocar de visão, os dados antigos ainda têm outro número de dias.
  const fits = data?.days.length === (week ? 7 : 1)
  const list = fits ? data.appointments : []
  const off = !week && fits && data.days[0].opens === null
  const done = () => { setOpen(null); reload() }
  const step = (n: number) => setDate(addDays(date, week ? n * 7 : n))
  const common = { onClose: () => setOpen(null), onDone: done }
  return (
    <>
      <div className="head">
        <h1>{week ? weekTitle(monday) : longDay(noon(date))}</h1>
        <button type="button" className="btn small" onClick={() => setOpen({ kind: 'walkin' })}>Encaixe</button>
      </div>
      <div className="filters">
        <Toggle label="Visão" value={view} onChange={setView} options={[{ value: 'week', label: 'Semana' }, { value: 'day', label: 'Dia' }]} />
        <div className="stepper">
          <button type="button" aria-label={week ? 'Semana anterior' : 'Dia anterior'} onClick={() => step(-1)}>‹</button>
          <input type="date" aria-label="Dia" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          <button type="button" aria-label={week ? 'Próxima semana' : 'Próximo dia'} onClick={() => step(1)}>›</button>
        </div>
        {admin && shop && (
          <select aria-label="Barbeiro" value={barber} onChange={(e) => setBarber(e.target.value)}>
            <option value="">Todos os barbeiros</option>
            {shop.barbers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        )}
      </div>
      <Alert>{error}</Alert>
      {!fits ? !error && <Loading /> : week ? (
        <div aria-busy={loading}><Week days={data.days} appointments={list} showBarber={admin && !barber} onDay={(d) => { setDate(d); setView('day') }} onPick={(a) => setOpen({ kind: 'view', a })} /></div>
      ) : <>
        {!list.length && <p className="empty">{off ? `Folga${data.days[0].reason ? `: ${data.days[0].reason}` : ''}.` : 'Nenhum atendimento neste dia.'}</p>}
        <div className="agenda" aria-busy={loading}>
          <AnimatePresence initial={false}>
            {list.map((a) => (
              <motion.article key={a.id} className={`slot ${a.status}`} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                <Visit a={a} admin={admin} onOpen={setOpen} />
              </motion.article>
            ))}
          </AnimatePresence>
        </div>
      </>}
      {open?.kind === 'view' && <Dialog title={longDay(open.a.starts_at)} onClose={() => setOpen(null)}><article className={`slot ${open.a.status}`}><Visit a={open.a} admin={admin} onOpen={setOpen} /></article></Dialog>}
      {shop && open?.kind === 'close' && <Close a={open.a} shop={shop} {...common} />}
      {shop && open?.kind === 'move' && <Move a={open.a} shop={shop} {...common} />}
      {open?.kind === 'cancel' && <Cancel a={open.a} {...common} />}
      {open?.kind === 'reopen' && <Reopen a={open.a} {...common} />}
      {shop && open?.kind === 'walkin' && <WalkIn date={week ? dateOf(Date.now()) : date} shop={shop} admin={admin} {...common} />}
    </>
  )
}

/** Um atendimento e o que dá para fazer com ele. */
function Visit({ a, admin, onOpen }: { a: StaffAppointment; admin: boolean; onOpen: (o: Open) => void }) {
  return (
    <>
      <time>{hour(a.starts_at)}<small>{minutes((a.ends_at - a.starts_at) / 60000)}</small></time>
      <div>
        <b>{a.client}</b>
        <p>{names(a.performed.length ? a.performed : a.booked)}{admin && `, com ${a.barber}`}</p>
        {a.phone && <a href={whatsapp(a.phone)} target="_blank" rel="noreferrer">{maskPhone(a.phone)}</a>}
        {a.plan && <p><em>Assinante: {a.plan.name}</em></p>}
        {a.status === 'scheduled' && a.reminder && REMINDER[a.reminder] && <p className="quiet">{REMINDER[a.reminder]}</p>}
        {a.note && <p className="quiet">Motivo: {a.note}</p>}
      </div>
      <div className="end">
        {a.status === 'scheduled' ? <>
          <button type="button" className="btn small" disabled={a.starts_at > Date.now() + 3.6e6} onClick={() => onOpen({ kind: 'close', a })}>Encerrar</button>
          <button type="button" className="btn small ghost" onClick={() => onOpen({ kind: 'move', a })}>Mover</button>
          <button type="button" className="btn small ghost" onClick={() => onOpen({ kind: 'cancel', a })}>Cancelar</button>
        </> : <>
          <span className="status">{STATUS[a.status]}{a.status === 'done' && (a.payment === 'plano' ? ', pelo plano' : `, ${brl(a.total_cents)} (${PAYMENTS[a.payment!]})`)}</span>
          {a.status !== 'cancelled' && (admin || dateOf(a.starts_at) === dateOf(Date.now())) && <button type="button" className="btn small ghost" onClick={() => onOpen({ kind: 'close', a })}>Corrigir</button>}
          {admin && <button type="button" className="btn small ghost" onClick={() => onOpen({ kind: 'reopen', a })}>Reabrir</button>}
        </>}
      </div>
    </>
  )
}

interface Props { a: StaffAppointment; shop: Shop; onClose: () => void; onDone: () => void }

export function Close({ a, shop, onClose, onDone }: Props) {
  const fixing = a.status !== 'scheduled'
  const start = a.performed.length ? a.performed : a.booked
  // Inclui serviço que saiu do cardápio depois da reserva.
  const all = [...a.booked, ...a.performed, ...shop.services.map((s) => ({ id: s.id, name: s.name, price_cents: s.price_cents }))]
    .filter((s, i, list) => list.findIndex((x) => x.id === s.id) === i)
  const [picked, setPicked] = useState(start.map((s) => s.id))
  const inPlan = (id: string) => !!a.plan?.services.includes(id)
  const list = sum(all.filter((s) => picked.includes(s.id) && !inPlan(s.id)))
  const [total, setTotal] = useState<string | null>(a.total_cents === null ? null : fromCents(a.total_cents))
  const [payment, setPayment] = useState(a.payment && a.payment !== 'plano' ? a.payment : 'pix')
  const [note, setNote] = useState('')
  const { busy, error, run, setError } = useAction()
  const shown = total ?? fromCents(list)
  const cents = toCents(shown)
  const free = cents === 0 && picked.some(inPlan)
  const differs = list !== null && cents !== null && cents !== list
  const send = (path: string, body: object) => run(async () => { await api(`/staff/appointments/${a.id}/${path}`, { body }); onDone() })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (cents === null) return setError('Escreva o valor cobrado.')
    void send('complete', { services: picked, totalCents: cents, payment, note })
  }
  return (
    <Dialog title={fixing ? 'Corrigir atendimento' : 'Encerrar atendimento'} onClose={onClose}>
      <form onSubmit={submit}>
        <p>{a.client}, {hour(a.starts_at)}, com {a.barber}. Marcou {names(a.booked)}.</p>
        <fieldset>
          <legend>O que foi feito</legend>
          <div className="checks">
            {all.map((s) => (
              <label key={s.id}>
                <input type="checkbox" checked={picked.includes(s.id)} onChange={() => { setTotal(null); setPicked((p) => (p.includes(s.id) ? p.filter((x) => x !== s.id) : [...p, s.id])) }} />
                <span>{s.name}</span><span>{inPlan(s.id) ? 'No plano' : brl(s.price_cents)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Valor cobrado (R$)" inputMode="decimal" value={shown} onChange={(e) => setTotal(e.target.value)} required hint={list === null ? undefined : a.plan ? `${a.plan.name}: a pagar ${brl(list)}` : `Tabela: ${brl(list)}`} />
        {!free && <div className="field"><span>Pagamento</span>
          <Toggle label="Pagamento" value={payment} onChange={setPayment} options={Object.entries(PAYMENTS).filter(([value]) => value !== 'plano').map(([value, label]) => ({ value, label }))} />
        </div>}
        {(differs || fixing) && <Field label={fixing ? 'Motivo da correção' : 'Motivo da diferença'} value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} required />}
        <Alert>{error}</Alert>
        <button className="btn" disabled={busy || !picked.length}>{fixing ? 'Salvar correção' : 'Concluir atendimento'}</button>
        {a.status !== 'no_show' && a.starts_at < Date.now() && (
          <button type="button" className="btn ghost" disabled={busy || (fixing && !note)} onClick={() => void send('no-show', { note })}>Cliente não veio</button>
        )}
      </form>
    </Dialog>
  )
}

function Move({ a, shop, onClose, onDone }: Props) {
  const { busy, error, run } = useAction()
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    const startsAt = fromLocal(f.date, f.time)
    void run(async () => {
      await api(`/staff/appointments/${a.id}/move`, { body: { barberId: f.barber, ...(startsAt === a.starts_at ? {} : { startsAt }) } })
      onDone()
    })
  }
  return (
    <Dialog title="Mover atendimento" onClose={onClose}>
      <form onSubmit={submit}>
        <p>{a.client}, {names(a.booked)}. A agenda Google dos dois barbeiros é atualizada.</p>
        <Field label="Barbeiro">
          <select name="barber" defaultValue={a.barber_id}>{shop.barbers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
        </Field>
        <div className="pair">
          <Field label="Dia" name="date" type="date" defaultValue={dateOf(a.starts_at)} required />
          <Field label="Hora" name="time" type="time" step={900} defaultValue={hour(a.starts_at)} required />
        </div>
        <Alert>{error}</Alert>
        <button className="btn" disabled={busy}>Mover</button>
      </form>
    </Dialog>
  )
}

function Cancel({ a, onClose, onDone }: Omit<Props, 'shop'>) {
  const { busy, error, run } = useAction()
  const [note, setNote] = useState('')
  return (
    <Dialog title="Cancelar atendimento?" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void run(async () => { await api(`/staff/appointments/${a.id}/cancel`, { body: { note } }); onDone() }) }}>
        <p>{a.client}, {hour(a.starts_at)}. O sistema não avisa o cliente: mande uma mensagem.</p>
        <Field label="Motivo" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} required />
        <Alert>{error}</Alert>
        <button className="btn danger" disabled={busy}>Cancelar atendimento</button>
      </form>
    </Dialog>
  )
}

function Reopen({ a, onClose, onDone }: Omit<Props, 'shop'>) {
  const { busy, error, run } = useAction()
  const [note, setNote] = useState('')
  return (
    <Dialog title="Reabrir atendimento?" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void run(async () => { await api(`/staff/appointments/${a.id}/reopen`, { body: { note } }); onDone() }) }}>
        <p>{a.client}, {hour(a.starts_at)}, volta a ficar marcado e pode ser movido, cancelado ou encerrado de novo.{a.status === 'done' && ` Os ${brl(a.total_cents)} saem do fechamento.`}</p>
        <Field label="Motivo" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} required />
        <Alert>{error}</Alert>
        <button className="btn" disabled={busy}>Reabrir</button>
      </form>
    </Dialog>
  )
}

function WalkIn({ date, shop, admin, onClose, onDone }: { date: string; shop: Shop; admin: boolean; onClose: () => void; onDone: () => void }) {
  const { busy, error, run } = useAction()
  const [picked, setPicked] = useState<string[]>([])
  const [q, setQ] = useState('')
  const [client, setClient] = useState<{ id: string; name: string; covered: string[] } | null>(null)
  const now = hour(Math.floor(Date.now() / 9e5) * 9e5)
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    void run(async () => {
      await api('/staff/appointments', { body: { clientId: client?.id, guest: f.guest, barberId: f.barber, services: picked, startsAt: fromLocal(f.date, f.time) } })
      onDone()
    })
  }
  return (
    <Dialog title="Encaixe" onClose={onClose}>
      <form onSubmit={submit}>
        <p>Para quem chegou sem marcar. Entra no fechamento e na auditoria.</p>
        {client ? (
          <p className="verdict"><b>{client.name}</b>{client.covered.length ? ', assinatura em dia. ' : ', sem assinatura em dia. '}<button type="button" className="link" onClick={() => setClient(null)}>Trocar</button></p>
        ) : <>
          <Field label="Nome do cliente (opcional)" name="guest" maxLength={80} />
          <div className="field"><span>Tem cadastro ou assinatura?</span>
            <div className="find">
              <input aria-label="CPF ou celular do cliente" placeholder="CPF ou celular" inputMode="numeric" value={q} onChange={(e) => setQ(e.target.value)} />
              <button type="button" className="btn small ghost" disabled={busy || !q} onClick={() => void run(async () => setClient(await api('/staff/find-client', { body: { q } })))}>Buscar</button>
            </div>
          </div>
        </>}
        {admin && <Field label="Barbeiro"><select name="barber" required>{shop.barbers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>}
        <div className="pair">
          <Field label="Dia" name="date" type="date" defaultValue={date} required />
          <Field label="Hora" name="time" type="time" step={900} defaultValue={now} required />
        </div>
        <fieldset>
          <legend>Serviços</legend>
          <div className="checks">
            {shop.services.map((s) => (
              <label key={s.id}><input type="checkbox" checked={picked.includes(s.id)} onChange={() => setPicked((p) => (p.includes(s.id) ? p.filter((x) => x !== s.id) : [...p, s.id]))} /><span>{s.name}</span><span>{client?.covered.includes(s.id) ? 'No plano' : brl(s.price_cents)}</span></label>
            ))}
          </div>
        </fieldset>
        <Alert>{error}</Alert>
        <button className="btn" disabled={busy || !picked.length}>Incluir encaixe</button>
      </form>
    </Dialog>
  )
}
