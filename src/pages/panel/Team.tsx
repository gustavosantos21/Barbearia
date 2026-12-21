import { useState, type FormEvent } from 'react'
import { Share } from '../../components/Share'
import { Alert, Dialog, Field, Loading } from '../../components/ui'
import { api } from '../../lib/api'
import { clock, fromClock, shortDay, WEEKDAYS } from '../../lib/format'
import { useAction, useLoad, useUser } from '../../lib/state'

interface Hours { weekday: number; opens: number; closes: number; break_start: number | null; break_end: number | null }
interface Barber {
  id: string; user_id: string | null; display_name: string; active: number; calendar: string | null
  hours: Hours[]; pending: { n: number; error: string | null } | null
}
interface TimeOff { id: string; barber_id: string | null; starts_at: number; ends_at: number; reason: string | null }
interface Data { serviceEmail: string | null; barbers: Barber[]; timeOff: TimeOff[] }

export function Team() {
  const { user, refresh } = useUser()
  const { data, error, reload } = useLoad<Data>('/admin/barbers')
  const [open, setOpen] = useState<{ kind: 'new' | 'off' } | { kind: 'edit'; b: Barber } | { kind: 'link'; path: string; name: string } | null>(null)
  const action = useAction()
  const nameOf = (id: string | null) => data?.barbers.find((b) => b.id === id)?.display_name ?? 'Barbearia fechada'
  const link = (b: Barber) => action.run(async () => {
    const r = await api<{ link: string }>(`/admin/users/${b.user_id}/password-link`, { body: {} })
    setOpen({ kind: 'link', path: r.link, name: b.display_name })
  })
  if (!data) return error ? <Alert>{error}</Alert> : <Loading />
  return (
    <>
      <div className="head"><h1>Equipe</h1><button type="button" className="btn small" onClick={() => setOpen({ kind: 'new' })}>Incluir barbeiro</button></div>
      <Alert>{action.error}</Alert>
      {!data.barbers.length && <p className="empty">Inclua o primeiro barbeiro para abrir a agenda no site.</p>}
      <ul className="ledger">
        {data.barbers.map((b) => (
          <li key={b.id}>
            <div>
              <b>{b.display_name}{!b.active && ' (desativado)'}</b>
              <p>{b.calendar ? `Google Agenda: ${b.calendar}` : 'Sem Google Agenda'}</p>
              {b.pending && <em>{b.pending.n} {b.pending.n === 1 ? 'envio' : 'envios'} ao Google na fila{b.pending.error && `. ${b.pending.error}`}</em>}
            </div>
            <div className="end">
              <button type="button" className="btn small" onClick={() => setOpen({ kind: 'edit', b })}>Editar</button>
              {b.user_id !== user!.id && !!b.active && <button type="button" className="btn small ghost" onClick={() => void link(b)}>Link de senha</button>}
            </div>
          </li>
        ))}
      </ul>
      <div className="head"><h2>Folgas e feriados</h2><button type="button" className="btn small ghost" onClick={() => setOpen({ kind: 'off' })}>Incluir folga</button></div>
      {!data.timeOff.length && <p className="empty">Nenhuma folga marcada.</p>}
      <ul className="ledger">
        {data.timeOff.map((o) => (
          <li key={o.id}>
            <span>{shortDay(o.starts_at)}{o.ends_at - o.starts_at > 9e7 && ` a ${shortDay(o.ends_at - 1)}`}</span>
            <div><b>{nameOf(o.barber_id)}</b><p>{o.reason}</p></div>
            <button type="button" className="link" onClick={() => void action.run(async () => { await api(`/admin/time-off/${o.id}`, { method: 'DELETE' }); reload() })}>Remover</button>
          </li>
        ))}
      </ul>

      {open?.kind === 'new' && <New isBarber={!!user!.barberId} onClose={() => setOpen(null)} onDone={async (path, name) => { reload(); await refresh(); setOpen(path ? { kind: 'link', path, name } : null) }} />}
      {open?.kind === 'link' && <Dialog title="Link de senha" onClose={() => setOpen(null)}><Share path={open.path} name={open.name} /></Dialog>}
      {open?.kind === 'edit' && <Edit b={open.b} serviceEmail={data.serviceEmail} onClose={() => setOpen(null)} onDone={reload} />}
      {open?.kind === 'off' && <Off barbers={data.barbers} onClose={() => setOpen(null)} onDone={reload} />}
    </>
  )
}

function New({ isBarber, onClose, onDone }: { isBarber: boolean; onClose: () => void; onDone: (path: string | null, name: string) => void }) {
  const [self, setSelf] = useState(false)
  const { busy, error, run } = useAction()
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    void run(async () => {
      const r = await api<{ link: string | null }>('/admin/barbers', { body: { name: f.name, email: f.email, self } })
      onDone(r.link, f.name)
    })
  }
  return (
    <Dialog title="Incluir barbeiro" onClose={onClose}>
      <form onSubmit={submit}>
        <Field label="Nome que aparece no site" name="name" maxLength={40} required />
        {!isBarber && <label className="check"><input type="checkbox" checked={self} onChange={(e) => setSelf(e.target.checked)} /><span>Sou eu: também atendo clientes</span></label>}
        {!self && <Field label="E-mail para entrar no painel" name="email" type="email" required />}
        <Alert>{error}</Alert>
        <button className="btn" disabled={busy}>Incluir</button>
      </form>
    </Dialog>
  )
}

function Edit({ b, serviceEmail, onClose, onDone }: { b: Barber; serviceEmail: string | null; onClose: () => void; onDone: () => void }) {
  const [hours, setHours] = useState<Record<number, Hours | undefined>>(() => Object.fromEntries(b.hours.map((h) => [h.weekday, h])))
  const [active, setActive] = useState(!!b.active)
  const [message, setMessage] = useState('')
  const { busy, error, run } = useAction()
  const change = (day: number, patch: Partial<Hours>) => setHours((h) => ({ ...h, [day]: { ...h[day]!, ...patch } }))
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    const test = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'test'
    setMessage('')
    void run(async () => {
      await api(`/admin/barbers/${b.id}`, { method: 'PATCH', body: { name: f.name, calendar: f.calendar, active, hours: Object.values(hours).filter(Boolean) } })
      onDone()
      if (!test) return onClose()
      await api(`/admin/barbers/${b.id}/calendar-test`, { body: {} })
      setMessage('Funcionou. Os próximos horários vão direto para esta agenda.')
    })
  }
  return (
    <Dialog title={b.display_name} onClose={onClose}>
      <form onSubmit={submit}>
        <Field label="Nome que aparece no site" name="name" defaultValue={b.display_name} required />
        <fieldset>
          <legend>Horário de trabalho</legend>
          {WEEKDAYS.map((name, day) => {
            const h = hours[day]
            return (
              <div className="workday" key={day}>
                <label className="check"><input type="checkbox" checked={!!h} onChange={(e) => setHours((x) => ({ ...x, [day]: e.target.checked ? { weekday: day, opens: 600, closes: 1200, break_start: null, break_end: null } : undefined }))} /><span>{name}</span></label>
                {h && <div className="times">
                  <input type="time" step={900} aria-label={`${name}, abre`} value={clock(h.opens)} onChange={(e) => e.target.value && change(day, { opens: fromClock(e.target.value) })} />
                  <span>às</span>
                  <input type="time" step={900} aria-label={`${name}, fecha`} value={clock(h.closes)} onChange={(e) => e.target.value && change(day, { closes: fromClock(e.target.value) })} />
                  {h.break_start === null || h.break_end === null
                    ? <button type="button" className="link" onClick={() => change(day, { break_start: 720, break_end: 780 })}>Pausa</button>
                    : <>
                      <span>pausa</span>
                      <input type="time" step={900} aria-label={`${name}, início da pausa`} value={clock(h.break_start)} onChange={(e) => e.target.value && change(day, { break_start: fromClock(e.target.value) })} />
                      <span>às</span>
                      <input type="time" step={900} aria-label={`${name}, fim da pausa`} value={clock(h.break_end)} onChange={(e) => e.target.value && change(day, { break_end: fromClock(e.target.value) })} />
                      <button type="button" className="link" onClick={() => change(day, { break_start: null, break_end: null })}>Tirar</button>
                    </>}
                </div>}
              </div>
            )
          })}
        </fieldset>
        <Field label="Google Agenda (e-mail do barbeiro)" name="calendar" type="email" defaultValue={b.calendar ?? ''} />
        {serviceEmail ? (
          <details>
            <summary>Como o barbeiro libera a agenda</summary>
            <ol>
              <li>No computador, abrir o Google Agenda e as configurações da agenda dele.</li>
              <li>Em “Compartilhar com pessoas específicas”, incluir <code>{serviceEmail}</code></li>
              <li>Escolher a permissão “Fazer alterações nos eventos”.</li>
            </ol>
          </details>
        ) : <p className="quiet">A ligação com o Google ainda não foi configurada na hospedagem. O passo a passo está em docs/GOOGLE-AGENDA.md.</p>}
        <label className="check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /><span>Atende clientes pelo site</span></label>
        <Alert>{error}</Alert>
        {message && <p className="verdict" role="status">{message}</p>}
        <button className="btn" value="save" disabled={busy}>Salvar</button>
        {serviceEmail && <button className="btn ghost" value="test" disabled={busy}>Salvar e testar o Google</button>}
      </form>
    </Dialog>
  )
}

function Off({ barbers, onClose, onDone }: { barbers: Barber[]; onClose: () => void; onDone: () => void }) {
  const { busy, error, run } = useAction()
  const [conflicts, setConflicts] = useState(0)
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    void run(async () => {
      const r = await api<{ conflicts: number }>('/admin/time-off', { body: { barberId: f.barber, from: f.from, to: f.to || f.from, reason: f.reason } })
      onDone()
      if (r.conflicts) setConflicts(r.conflicts); else onClose()
    })
  }
  return (
    <Dialog title="Incluir folga" onClose={onClose}>
      {conflicts ? <p>Folga incluída. {conflicts === 1 ? 'Há 1 horário já marcado' : `Há ${conflicts} horários já marcados`} nesse período: mova ou cancele pela agenda.</p> : (
        <form onSubmit={submit}>
          <Field label="Quem"><select name="barber"><option value="">Barbearia toda</option>{barbers.filter((b) => b.active).map((b) => <option key={b.id} value={b.id}>{b.display_name}</option>)}</select></Field>
          <div className="pair"><Field label="De" name="from" type="date" required /><Field label="Até" name="to" type="date" /></div>
          <Field label="Motivo (opcional)" name="reason" maxLength={80} />
          <Alert>{error}</Alert>
          <button className="btn" disabled={busy}>Incluir folga</button>
        </form>
      )}
    </Dialog>
  )
}
