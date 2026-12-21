import { AnimatePresence, motion } from 'motion/react'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { TimePicker } from '../components/TimePicker'
import { Alert, Dialog, Field, Loading } from '../components/ui'
import { api, type Appointment } from '../lib/api'
import { brl, coveredAt, dateOf, due, hour, longDay, maskCpf, maskPhone, names, planState, STATUS, whatsapp } from '../lib/format'
import { useAction, useLoad, useShop, useUser } from '../lib/state'

export function Account() {
  const { user, refresh } = useUser()
  const go = useNavigate()
  const { data, error, reload } = useLoad<{ appointments: Appointment[] }>('/appointments')
  const { data: shop } = useShop()
  const [open, setOpen] = useState<{ kind: 'cancel' | 'move'; a: Appointment } | { kind: 'edit' | 'delete' } | null>(null)
  const [at, setAt] = useState<number | null>(null)
  const action = useAction()
  if (!user) return null
  const list = data?.appointments ?? []
  const next = list.filter((a) => a.status === 'scheduled' && a.ends_at > Date.now()).reverse()
  const past = list.filter((a) => !next.includes(a))
  const show = (o: typeof open) => { action.setError(''); setAt(null); setOpen(o) }
  const act = (fn: () => Promise<unknown>) => action.run(async () => { await fn(); setOpen(null); reload() })
  const locked = (a: Appointment) => !shop || a.starts_at - Date.now() < shop.changeMin * 60000

  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.currentTarget))
    void act(async () => { await api('/me', { method: 'PATCH', body: f }); await refresh() })
  }

  return (
    <section className="page narrow">
      <h1>Olá, {user.name.split(' ')[0]}</h1>
      <h2>Próximos horários</h2>
      <Alert>{error}</Alert>
      {!data && !error && <Loading />}
      {data && !next.length && <p className="empty">Você não tem horário marcado.</p>}
      <AnimatePresence>
        {next.map((a) => (
          <motion.article key={a.id} className="ticket" layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 60 }}>
            <div><b>{hour(a.starts_at)}</b><span>{longDay(a.starts_at)}</span></div>
            <p>{names(a.services)} com {a.barber}<br /><span>{due(a.services, coveredAt(user.periods, a.starts_at))}</span></p>
            {locked(a) ? <p className="quiet">Para mudar em cima da hora, fale com a barbearia.</p> : (
              <div className="row">
                <button type="button" className="btn small" onClick={() => show({ kind: 'move', a })}>Remarcar</button>
                <button type="button" className="btn small ghost" onClick={() => show({ kind: 'cancel', a })}>Cancelar</button>
              </div>
            )}
          </motion.article>
        ))}
      </AnimatePresence>
      <Link className="btn" to="/agendar">Marcar horário</Link>

      {user.role === 'client' && shop && <>
        <h2>Minha assinatura</h2>
        {user.periods[0] ? <p className={user.periods[0].ends_at > Date.now() ? 'verdict' : 'verdict bad'}><b>{user.periods[0].name}.</b> {planState(user.periods[0].ends_at)}.</p>
          : <p>Com o Club Santos você paga uma vez por mês e vem quantas vezes quiser.</p>}
        <div className="row"><a className="btn small ghost" target="_blank" rel="noreferrer" href={whatsapp(shop.shop.phone, user.periods[0] ? `Oi! Quero renovar meu plano ${user.periods[0].name}.` : 'Oi! Quero assinar o Club Santos.')}>{user.periods[0] ? 'Renovar pelo WhatsApp' : 'Assinar pelo WhatsApp'}</a></div>
      </>}

      {shop?.reminders && <>
        <h2>Lembrete no WhatsApp</h2>
        <label className="check">
          <input type="checkbox" checked={user.reminders} disabled={action.busy} onChange={(e) => {
            const on = e.target.checked
            void action.run(async () => { await api('/me/reminders', { method: 'PUT', body: { on } }); await refresh() })
          }} />
          <span>Quero que a {shop.shop.name} me mande lembretes dos meus horários pelo WhatsApp, um dia antes. <Link to="/privacidade" target="_blank">Como usamos seu celular</Link></span>
        </label>
        {!open && <Alert>{action.error}</Alert>}
      </>}

      {past.length > 0 && <>
        <h2>Histórico</h2>
        <ul className="menu">
          {past.map((a) => <li key={a.id}><b>{names(a.services)}</b><span>{longDay(a.starts_at)}, {a.barber}</span><span>{a.status === 'done' ? (a.payment === 'plano' ? 'Pelo plano' : brl(a.total_cents)) : a.status === 'scheduled' ? 'Aguardando a barbearia' : STATUS[a.status]}</span></li>)}
        </ul>
      </>}

      <h2>Meus dados</h2>
      <dl className="summary">
        <div><dt>Nome</dt><dd>{user.name}</dd></div>
        <div><dt>E-mail</dt><dd>{user.email}</dd></div>
        {user.phone && <div><dt>Celular</dt><dd>{maskPhone(user.phone)}</dd></div>}
        {user.cpf && <div><dt>CPF</dt><dd>{maskCpf(user.cpf)}</dd></div>}
        {user.birth && <div><dt>Nascimento</dt><dd>{user.birth.split('-').reverse().join('/')}</dd></div>}
      </dl>
      <div className="row">
        <button type="button" className="btn small" onClick={() => show({ kind: 'edit' })}>Editar</button>
        <a className="btn small ghost" href="/api/me/export" download="meus-dados.json">Baixar meus dados</a>
        <button type="button" className="btn small ghost" onClick={() => void action.run(async () => { await api('/logout', { body: {} }); await refresh(); go('/') })}>Sair</button>
        {user.role === 'client' && <button type="button" className="btn small ghost danger" onClick={() => show({ kind: 'delete' })}>Excluir conta</button>}
      </div>

      {open?.kind === 'cancel' && (
        <Dialog title="Cancelar horário?" onClose={() => setOpen(null)}>
          <p>{names(open.a.services)}, {longDay(open.a.starts_at)}, às {hour(open.a.starts_at)}.</p>
          <Alert>{action.error}</Alert>
          <button type="button" className="btn danger" disabled={action.busy} onClick={() => void act(() => api(`/appointments/${open.a.id}/cancel`, { body: {} }))}>Cancelar horário</button>
        </Dialog>
      )}
      {open?.kind === 'move' && shop && (
        <Dialog title="Remarcar" onClose={() => setOpen(null)}>
          <TimePicker shop={shop} services={open.a.services.map((s) => s.id)} barber={open.a.barber_id} ignore={open.a.id} firstDay={dateOf(open.a.starts_at)} value={at} onChange={setAt} />
          <Alert>{action.error}</Alert>
          <button type="button" className="btn" disabled={!at || action.busy} onClick={() => void act(() => api(`/appointments/${open.a.id}/move`, { body: { startsAt: at } }))}>
            {at ? `Remarcar para ${hour(at)}` : 'Escolha um horário'}
          </button>
        </Dialog>
      )}
      {open?.kind === 'edit' && (
        <Dialog title="Editar dados" onClose={() => setOpen(null)}>
          <form onSubmit={save}>
            <Field label="Nome completo" name="name" defaultValue={user.name} required />
            <Field label="Celular" name="phone" type="tel" defaultValue={maskPhone(user.phone ?? '')} onInput={(e) => { e.currentTarget.value = maskPhone(e.currentTarget.value) }} required />
            {user.role === 'client' && <Field label="Data de nascimento" name="birth" type="date" defaultValue={user.birth ?? ''} required />}
            <p className="quiet">Para trocar CPF ou e-mail, fale com a barbearia.</p>
            <Alert>{action.error}</Alert>
            <button className="btn" disabled={action.busy}>Salvar</button>
          </form>
        </Dialog>
      )}
      {open?.kind === 'delete' && (
        <Dialog title="Excluir sua conta?" onClose={() => setOpen(null)}>
          <p>Seus dados pessoais são apagados agora e não dá para desfazer. O histórico de atendimentos fica sem identificação.</p>
          <Alert>{action.error}</Alert>
          <button type="button" className="btn danger" disabled={action.busy} onClick={() => void action.run(async () => { await api('/me', { method: 'DELETE' }); await refresh(); go('/') })}>Excluir conta</button>
        </Dialog>
      )}
    </section>
  )
}
