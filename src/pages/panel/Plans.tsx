import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Alert, Dialog, Field, Loading, Toggle } from '../../components/ui'
import { api, type Plan } from '../../lib/api'
import { brl, dayBefore, fromCents, PAYMENTS, planState, shortDay, toCents, whatsapp } from '../../lib/format'
import { useAction, useLoad, useShop } from '../../lib/state'

interface Subscriber { id: string; name: string; phone: string; plan: string; ends_at: number }
interface Payment {
  id: string; plan_id: string; plan_name: string; amount_cents: number; payment: string; note: string | null
  starts_at: number; ends_at: number; created_at: number; voided_at: number | null; void_note: string | null
}
type Person = { id: string; name: string; phone: string }

export function Plans() {
  const { data, error, loading, reload } = useLoad<{ subscribers: Subscriber[] }>('/admin/subscribers')
  const plans = useLoad<{ plans: Plan[] }>('/admin/plans')
  const [open, setOpen] = useState<Person | null>(null)
  const [edit, setEdit] = useState<Plan | null>(null)
  const list = data?.subscribers ?? []
  const groups = [
    ['Vencidas', list.filter((s) => s.ends_at <= Date.now())],
    ['Em dia', list.filter((s) => s.ends_at > Date.now())],
  ] as const
  return (
    <>
      <div className="head"><h1>Assinaturas</h1><Link className="btn small" to="/painel/clientes">Nova assinatura</Link></div>
      <p className="quiet">Quem está em dia corta sem pagar na hora. Registre aqui cada mensalidade recebida.</p>
      <Alert>{error}</Alert>
      {!data ? loading && <Loading /> : !list.length && <p className="empty">Nenhum assinante ainda. Abra o cliente em Clientes e toque em Assinatura.</p>}
      {groups.map(([title, people]) => people.length > 0 && (
        <div key={title}>
          <h2>{title} ({people.length})</h2>
          <ul className="ledger">
            {people.map((s) => (
              <li key={s.id}>
                <div><b>{s.name}</b><p>{s.plan}</p><small>{planState(s.ends_at)}</small></div>
                <div className="end">
                  {s.ends_at <= Date.now() && <a className="btn small ghost" href={whatsapp(s.phone, `Oi, ${s.name.split(' ')[0]}! Seu plano ${s.plan} da Barbearia Santos venceu. Quer renovar?`)} target="_blank" rel="noreferrer">Avisar</a>}
                  <button type="button" className="btn small" onClick={() => setOpen(s)}>Abrir</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <h2>Planos</h2>
      <ul className="ledger">
        {plans.data?.plans.map((p) => (
          <li key={p.id}>
            <div><b>{p.name}</b><p>{brl(p.price_cents)} por mês{!p.active && ', fora do site'}</p></div>
            <div className="end"><button type="button" className="btn small ghost" onClick={() => setEdit(p)}>Editar</button></div>
          </li>
        ))}
      </ul>
      {open && <PlanDialog person={open} onClose={() => setOpen(null)} onDone={reload} />}
      {edit && <EditPlan plan={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); plans.reload() }} />}
    </>
  )
}

/** Assinatura de um cliente: situação, novo pagamento e histórico. */
export function PlanDialog({ person, onClose, onDone }: { person: Person; onClose: () => void; onDone: () => void }) {
  const { data, error, reload } = useLoad<{ payments: Payment[] }>(`/admin/clients/${person.id}/plan`)
  const { data: shop } = useShop()
  const [mode, setMode] = useState<'pay' | Payment | null>(null)
  const valid = data?.payments.filter((p) => !p.voided_at).sort((a, b) => b.starts_at - a.starts_at) ?? []
  const last = valid[0]
  const done = () => { setMode(null); reload(); onDone() }
  return (
    <Dialog title={`Assinatura de ${person.name.split(' ')[0]}`} onClose={onClose}>
      <Alert>{error}</Alert>
      {!data || !shop ? !error && <Loading /> : mode === 'pay' ? <Pay person={person} plans={shop.plans} last={last} onDone={done} />
        : mode ? <Void payment={mode} onBack={() => setMode(null)} onDone={done} /> : <>
          {last
            ? <p className={last.ends_at > Date.now() ? 'verdict' : 'verdict bad'}><b>{last.plan_name}.</b> {planState(last.ends_at)}.</p>
            : <p>{person.name} ainda não assina nenhum plano.</p>}
          <button type="button" className="btn" onClick={() => setMode('pay')}>Registrar pagamento</button>
          {data.payments.length > 0 && <>
            <h3>Pagamentos</h3>
            <ul className="ledger">
              {data.payments.map((p) => (
                <li key={p.id}>
                  <div>
                    <b>{brl(p.amount_cents)} no {PAYMENTS[p.payment]}</b>
                    <p>{p.plan_name}, de {shortDay(p.starts_at)} a {dayBefore(p.ends_at)}{p.note && `. Motivo: ${p.note}`}</p>
                    {p.voided_at && <em>Estornado: {p.void_note}</em>}
                  </div>
                  {p.id === last?.id && <button type="button" className="link" onClick={() => setMode(p)}>Estornar</button>}
                </li>
              ))}
            </ul>
          </>}
        </>}
    </Dialog>
  )
}

function Pay({ person, plans, last, onDone }: { person: Person; plans: Plan[]; last?: Payment; onDone: () => void }) {
  const { busy, error, run, setError } = useAction()
  const [plan, setPlan] = useState(plans.find((p) => p.id === last?.plan_id) ?? plans[0])
  const [amount, setAmount] = useState<string | null>(null)
  const [payment, setPayment] = useState('pix')
  const current = last && last.ends_at > Date.now()
  if (!plan) return <p>Nenhum plano ativo. Ative um em Assinaturas.</p>
  const cents = toCents(amount ?? fromCents(plan.price_cents))
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.currentTarget))
    if (cents === null) return setError('Escreva o valor pago.')
    void run(async () => {
      await api(`/admin/clients/${person.id}/plan`, { body: { planId: plan.id, amountCents: cents, payment, from: f.from || undefined, note: f.note } })
      onDone()
    })
  }
  return (
    <form onSubmit={submit}>
      <Field label="Plano">
        <select value={plan.id} onChange={(e) => { setPlan(plans.find((p) => p.id === e.target.value)!); setAmount(null) }}>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}, {brl(p.price_cents)}</option>)}</select>
      </Field>
      <Field label="Valor pago (R$)" inputMode="decimal" value={amount ?? fromCents(plan.price_cents)} onChange={(e) => setAmount(e.target.value)} required />
      <div className="field"><span>Pagamento</span>
        <Toggle label="Pagamento" value={payment} onChange={setPayment} options={['pix', 'dinheiro', 'debito', 'credito', 'outro'].map((value) => ({ value, label: PAYMENTS[value] }))} />
      </div>
      {cents !== null && cents !== plan.price_cents && <Field label="Motivo da diferença" name="note" maxLength={200} required />}
      {current
        ? <p className="quiet">O mês novo começa em {shortDay(last.ends_at)}, quando acaba o que já está pago.</p>
        : <Field label="Início (opcional)" name="from" type="date" hint="Em branco começa hoje. Use a data antiga para quem já era assinante." />}
      <Alert>{error}</Alert>
      <button className="btn" disabled={busy}>Registrar e liberar 1 mês</button>
    </form>
  )
}

function Void({ payment, onBack, onDone }: { payment: Payment; onBack: () => void; onDone: () => void }) {
  const { busy, error, run } = useAction()
  const [note, setNote] = useState('')
  return (
    <form onSubmit={(e) => { e.preventDefault(); void run(async () => { await api(`/admin/plan-payments/${payment.id}/void`, { body: { note } }); onDone() }) }}>
      <p>O pagamento de {brl(payment.amount_cents)} sai do fechamento e o período até {dayBefore(payment.ends_at)} deixa de valer. A devolução do dinheiro é feita por você.</p>
      <Field label="Motivo" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} required />
      <Alert>{error}</Alert>
      <button className="btn danger" disabled={busy}>Estornar pagamento</button>
      <button type="button" className="btn ghost" onClick={onBack}>Voltar</button>
    </form>
  )
}

function EditPlan({ plan, onClose, onDone }: { plan: Plan; onClose: () => void; onDone: () => void }) {
  const { data } = useLoad<{ services: { id: string; name: string; active: number }[] }>('/admin/services')
  const { busy, error, run, setError } = useAction()
  const [picked, setPicked] = useState(plan.services)
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    const price = toCents(f.price)
    if (price === null) return setError('Escreva o preço.')
    void run(async () => {
      await api(`/admin/plans/${plan.id}`, { method: 'PUT', body: { name: f.name, price_cents: price, services: picked, active: f.active === 'on' } })
      onDone()
    })
  }
  return (
    <Dialog title="Editar plano" onClose={onClose}>
      <form onSubmit={submit}>
        <Field label="Nome" name="name" defaultValue={plan.name} maxLength={50} required />
        <Field label="Preço por mês (R$)" name="price" inputMode="decimal" defaultValue={fromCents(plan.price_cents)} required />
        <fieldset>
          <legend>Serviços à vontade</legend>
          <div className="checks">
            {data?.services.filter((s) => s.active || picked.includes(s.id)).map((s) => (
              <label key={s.id}><input type="checkbox" checked={picked.includes(s.id)} onChange={() => setPicked((p) => (p.includes(s.id) ? p.filter((x) => x !== s.id) : [...p, s.id]))} /><span>{s.name}</span></label>
            ))}
          </div>
        </fieldset>
        <label className="check"><input type="checkbox" name="active" defaultChecked={!!plan.active} /><span>Aparece no site e aceita pagamento</span></label>
        <p className="quiet">Quem já pagou continua com o plano como era até vencer.</p>
        <Alert>{error}</Alert>
        <button className="btn" disabled={busy || !picked.length}>Salvar</button>
      </form>
    </Dialog>
  )
}
