import { AnimatePresence, motion } from 'motion/react'
import { useState, type FormEvent } from 'react'
import { Alert, Dialog, Field, Loading, Toggle } from '../../components/ui'
import { api, type Shop, type StaffAppointment } from '../../lib/api'
import { addDays, brl, dateOf, fromCents, fromLocal, hour, longDay, maskPhone, minutes, names, noon, PAYMENTS, STATUS, sum, toCents, whatsapp } from '../../lib/format'
import { useAction, useLoad, useShop, useUser } from '../../lib/state'

type Open = { kind: 'close' | 'move' | 'cancel' | 'reopen'; a: StaffAppointment } | { kind: 'walkin' } | null

export function Agenda() {
  const { user } = useUser()
  const { data: shop } = useShop()
  const [date, setDate] = useState(() => dateOf(Date.now()))
  const [barber, setBarber] = useState('')
  const { data, error, loading, reload } = useLoad<{ appointments: StaffAppointment[] }>(`/staff/agenda?date=${date}&barber=${barber}`)
  const [open, setOpen] = useState<Open>(null)
  const admin = user!.role === 'admin'
  const list = data?.appointments ?? []
  const done = () => { setOpen(null); reload() }
  return (
    <>
      <div className="head">
        <h1>{longDay(noon(date))}</h1>
        <button type="button" className="btn small" onClick={() => setOpen({ kind: 'walkin' })}>Encaixe</button>
      </div>
      <div className="filters">
        <div className="stepper">
          <button type="button" aria-label="Dia anterior" onClick={() => setDate(addDays(date, -1))}>‹</button>
          <input type="date" aria-label="Dia" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          <button type="button" aria-label="Próximo dia" onClick={() => setDate(addDays(date, 1))}>›</button>
        </div>
        {admin && shop && (
          <select aria-label="Barbeiro" value={barber} onChange={(e) => setBarber(e.target.value)}>
            <option value="">Todos os barbeiros</option>
            {shop.barbers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        )}
      </div>
      <Alert>{error}</Alert>
      {loading && !data ? <Loading /> : !list.length && !error && <p className="empty">Nenhum atendimento neste dia.</p>}
      <div className="agenda" aria-busy={loading}>
        <AnimatePresence initial={false}>
          {list.map((a) => (
            <motion.article key={a.id} className={`slot ${a.status}`} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              <time>{hour(a.starts_at)}<small>{minutes((a.ends_at - a.starts_at) / 60000)}</small></time>
              <div>
                <b>{a.client}</b>
                <p>{names(a.performed.length ? a.performed : a.booked)}{admin && `, com ${a.barber}`}</p>
                {a.phone && <a href={whatsapp(a.phone)} target="_blank" rel="noreferrer">{maskPhone(a.phone)}</a>}
                {a.note && <p className="quiet">Motivo: {a.note}</p>}
              </div>
              <div className="end">
                {a.status === 'scheduled' ? <>
                  <button type="button" className="btn small" disabled={a.starts_at > Date.now() + 3.6e6} onClick={() => setOpen({ kind: 'close', a })}>Encerrar</button>
                  <button type="button" className="btn small ghost" onClick={() => setOpen({ kind: 'move', a })}>Mover</button>
                  <button type="button" className="btn small ghost" onClick={() => setOpen({ kind: 'cancel', a })}>Cancelar</button>
                </> : <>
                  <span className="status">{STATUS[a.status]}{a.status === 'done' && `, ${brl(a.total_cents)} (${PAYMENTS[a.payment!]})`}</span>
                  {a.status !== 'cancelled' && (admin || dateOf(a.starts_at) === dateOf(Date.now())) && <button type="button" className="btn small ghost" onClick={() => setOpen({ kind: 'close', a })}>Corrigir</button>}
                  {admin && <button type="button" className="btn small ghost" onClick={() => setOpen({ kind: 'reopen', a })}>Reabrir</button>}
                </>}
              </div>
            </motion.article>
          ))}
        </AnimatePresence>
      </div>
      {shop && open?.kind === 'close' && <Close a={open.a} shop={shop} onClose={() => setOpen(null)} onDone={done} />}
      {shop && open?.kind === 'move' && <Move a={open.a} shop={shop} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'cancel' && <Cancel a={open.a} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'reopen' && <Reopen a={open.a} onClose={() => setOpen(null)} onDone={done} />}
      {shop && open?.kind === 'walkin' && <WalkIn date={date} shop={shop} admin={admin} onClose={() => setOpen(null)} onDone={done} />}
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
  const list = sum(all.filter((s) => picked.includes(s.id)))
  const [total, setTotal] = useState<string | null>(a.total_cents === null ? null : fromCents(a.total_cents))
  const [payment, setPayment] = useState(a.payment ?? 'pix')
  const [note, setNote] = useState('')
  const { busy, error, run, setError } = useAction()
  const shown = total ?? fromCents(list)
  const cents = toCents(shown)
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
                <span>{s.name}</span><span>{brl(s.price_cents)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Valor cobrado (R$)" inputMode="decimal" value={shown} onChange={(e) => setTotal(e.target.value)} required hint={list === null ? undefined : `Tabela: ${brl(list)}`} />
        <div className="field"><span>Pagamento</span>
          <Toggle label="Pagamento" value={payment} onChange={setPayment} options={Object.entries(PAYMENTS).map(([value, label]) => ({ value, label }))} />
        </div>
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
  const now = hour(Math.floor(Date.now() / 9e5) * 9e5)
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    void run(async () => {
      await api('/staff/appointments', { body: { guest: f.guest, barberId: f.barber, services: picked, startsAt: fromLocal(f.date, f.time) } })
      onDone()
    })
  }
  return (
    <Dialog title="Encaixe" onClose={onClose}>
      <form onSubmit={submit}>
        <p>Para quem chegou sem marcar. Entra no fechamento e na auditoria.</p>
        <Field label="Nome do cliente (opcional)" name="guest" maxLength={80} />
        {admin && <Field label="Barbeiro"><select name="barber" required>{shop.barbers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>}
        <div className="pair">
          <Field label="Dia" name="date" type="date" defaultValue={date} required />
          <Field label="Hora" name="time" type="time" step={900} defaultValue={now} required />
        </div>
        <fieldset>
          <legend>Serviços</legend>
          <div className="checks">
            {shop.services.map((s) => (
              <label key={s.id}><input type="checkbox" checked={picked.includes(s.id)} onChange={() => setPicked((p) => (p.includes(s.id) ? p.filter((x) => x !== s.id) : [...p, s.id]))} /><span>{s.name}</span><span>{brl(s.price_cents)}</span></label>
            ))}
          </div>
        </fieldset>
        <Alert>{error}</Alert>
        <button className="btn" disabled={busy || !picked.length}>Incluir encaixe</button>
      </form>
    </Dialog>
  )
}
