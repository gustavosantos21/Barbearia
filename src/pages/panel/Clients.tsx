import { useState, type FormEvent } from 'react'
import { Share } from '../../components/Share'
import { Alert, Dialog, Field, Loading } from '../../components/ui'
import { api } from '../../lib/api'
import { maskCpf, maskPhone, planState, shortDay, whatsapp } from '../../lib/format'
import { useAction, useLoad } from '../../lib/state'
import { PlanDialog } from './Plans'

interface Client { id: string; name: string; email: string; phone: string; cpf: string; visits: number; lastVisit: number | null; plan: { name: string; ends_at: number } | null }

export function Clients() {
  const [q, setQ] = useState('')
  const [offset, setOffset] = useState(0)
  const { data, error, loading, reload } = useLoad<{ clients: Client[]; more: boolean }>(`/admin/clients?${new URLSearchParams({ q, offset: String(offset) })}`)
  const [open, setOpen] = useState<Client | null>(null)
  const [plan, setPlan] = useState<Client | null>(null)
  const search = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setOffset(0); setQ(String(new FormData(e.currentTarget).get('q')))
  }
  return (
    <>
      <div className="head"><h1>Clientes</h1></div>
      <form className="search" onSubmit={search}>
        <input name="q" aria-label="Buscar por CPF, celular ou e-mail" placeholder="CPF, celular ou e-mail completo" />
        <button className="btn small">Buscar</button>
      </form>
      <Alert>{error}</Alert>
      {!data ? loading && <Loading /> : <>
        {!data.clients.length && <p className="empty">{q ? 'Ninguém encontrado. A busca precisa do CPF, celular ou e-mail completo.' : 'Nenhum cliente cadastrado ainda.'}</p>}
        <ul className="ledger">
          {data.clients.map((c) => (
            <li key={c.id}>
              <div><b>{c.name}</b><p>{maskPhone(c.phone)}, CPF {c.cpf}</p><small>{c.visits ? `${c.visits} ${c.visits === 1 ? 'atendimento' : 'atendimentos'}, último em ${shortDay(c.lastVisit!)}` : 'Ainda não foi atendido'}</small>{c.plan && <em>{c.plan.name}: {planState(c.plan.ends_at).toLowerCase()}</em>}</div>
              <div className="end"><button type="button" className="btn small ghost" onClick={() => setPlan(c)}>Assinatura</button><button type="button" className="btn small" onClick={() => setOpen(c)}>Abrir</button></div>
            </li>
          ))}
        </ul>
        <div className="row">
          {offset > 0 && <button type="button" className="btn small ghost" onClick={() => setOffset(offset - 30)}>Anteriores</button>}
          {data.more && !q && <button type="button" className="btn small ghost" onClick={() => setOffset(offset + 30)}>Próximos</button>}
        </div>
      </>}
      {plan && <PlanDialog person={plan} onClose={() => setPlan(null)} onDone={reload} />}
      {open && <Detail c={open} onClose={() => setOpen(null)} onDone={reload} />}
    </>
  )
}

function Detail({ c, onClose, onDone }: { c: Client; onClose: () => void; onDone: () => void }) {
  const { busy, error, run } = useAction()
  const [full, setFull] = useState<{ cpf: string; birth: string } | null>(null)
  const [link, setLink] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.currentTarget))
    void run(async () => {
      const r = await api<{ link: string | null }>(`/admin/clients/${c.id}`, { method: 'PATCH', body: f })
      onDone()
      if (r.link) { setLink(r.link); setEditing(false) } else onClose()
    })
  }
  return (
    <Dialog title={c.name} onClose={onClose}>
      <Alert>{error}</Alert>
      {link ? <Share path={link} phone={c.phone} name={c.name} /> : editing ? (
        <form onSubmit={save}>
          <Field label="Nome completo" name="name" defaultValue={c.name} minLength={3} required />
          <Field label="Celular" name="phone" type="tel" defaultValue={maskPhone(c.phone)} onInput={(e) => { e.currentTarget.value = maskPhone(e.currentTarget.value) }} required />
          <Field label="E-mail" name="email" type="email" defaultValue={c.email} required hint="Se mudar, o cliente cria uma senha nova" />
          <Field label="CPF" name="cpf" inputMode="numeric" placeholder={c.cpf} hint="Em branco mantém o atual" onInput={(e) => { e.currentTarget.value = maskCpf(e.currentTarget.value) }} />
          <Field label="Data de nascimento" name="birth" type="date" hint="Em branco mantém a atual" />
          <button className="btn" disabled={busy}>Salvar</button>
        </form>
      ) : <>
        <dl className="summary">
          <div><dt>Celular</dt><dd><a href={whatsapp(c.phone)} target="_blank" rel="noreferrer">{maskPhone(c.phone)}</a></dd></div>
          <div><dt>E-mail</dt><dd>{c.email}</dd></div>
          <div><dt>CPF</dt><dd>{full ? maskCpf(full.cpf) : c.cpf}</dd></div>
          {full && <div><dt>Nascimento</dt><dd>{full.birth.split('-').reverse().join('/')}</dd></div>}
        </dl>
        <div className="row">
          {!full && <button type="button" className="btn small ghost" disabled={busy} onClick={() => void run(async () => setFull(await api(`/admin/clients/${c.id}/reveal`, { body: {} })))}>Ver CPF completo</button>}
          <button type="button" className="btn small ghost" onClick={() => setEditing(true)}>Editar dados</button>
          <button type="button" className="btn small ghost" disabled={busy} onClick={() => void run(async () => setLink((await api<{ link: string }>(`/admin/users/${c.id}/password-link`, { body: {} })).link))}>Link de senha</button>
        </div>
        {!full && <p className="quiet">Abrir o CPF completo fica registrado na auditoria.</p>}
      </>}
    </Dialog>
  )
}
