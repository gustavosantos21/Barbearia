import { useState, type FormEvent } from 'react'
import { Alert, Dialog, Field, Loading } from '../../components/ui'
import { api, type Service } from '../../lib/api'
import { brl, fromCents, minutes, toCents } from '../../lib/format'
import { useAction, useLoad } from '../../lib/state'

type Row = Service & { active: number; sort: number; provisional: number }
const KINDS = { corte: 'Corte', barba: 'Barba', bigode: 'Bigode', outro: 'Outro' }

export function Services() {
  const { data, error, reload } = useLoad<{ services: Row[] }>('/admin/services')
  const [open, setOpen] = useState<Row | 'novo' | null>(null)
  const { busy, error: failure, run, setError } = useAction()
  const row = open === 'novo' ? null : open
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    const price = f.price.trim() ? toCents(f.price) : null
    if (f.price.trim() && price === null) return setError('Confira o preço.')
    void run(async () => {
      await api(`/admin/services/${row?.id ?? 'novo'}`, { method: 'PUT', body: {
        name: f.name, kind: f.kind, duration_min: Number(f.duration), price_cents: price, active: f.active === 'on', sort: row?.sort ?? 50,
      } })
      setOpen(null); reload()
    })
  }
  const pending = data?.services.some((s) => s.provisional)
  if (!data) return error ? <Alert>{error}</Alert> : <Loading />
  return (
    <>
      <div className="head"><h1>Serviços</h1><button type="button" className="btn small" onClick={() => { setError(''); setOpen('novo') }}>Incluir serviço</button></div>
      {pending && <p className="verdict bad">Há preços e durações fictícios, usados só para teste. Abra cada serviço marcado, ponha os valores reais e salve antes de divulgar o site.</p>}
      <ul className="ledger">
        {data.services.map((s) => (
          <li key={s.id}>
            <div><b>{s.name}{!s.active && ' (fora do site)'}</b><p>{minutes(s.duration_min)}, {s.price_cents === null ? 'sem preço definido' : brl(s.price_cents)}</p>{!!s.provisional && <em>Valor fictício</em>}</div>
            <div className="end"><button type="button" className="btn small" onClick={() => { setError(''); setOpen(s) }}>Editar</button></div>
          </li>
        ))}
      </ul>
      {open && (
        <Dialog title={row?.name ?? 'Novo serviço'} onClose={() => setOpen(null)}>
          <form onSubmit={submit}>
            <Field label="Nome" name="name" defaultValue={row?.name} maxLength={50} required />
            <Field label="Tipo"><select name="kind" defaultValue={row?.kind ?? 'outro'}>{Object.entries(KINDS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
            <div className="pair">
              <Field label="Duração (min)" name="duration" type="number" min={5} max={480} defaultValue={row?.duration_min ?? 30} required />
              <Field label="Preço (R$)" name="price" inputMode="decimal" defaultValue={fromCents(row?.price_cents ?? null)} hint="Em branco mostra “Consulte”" />
            </div>
            <label className="check"><input type="checkbox" name="active" defaultChecked={row ? !!row.active : true} /><span>Aparece no site</span></label>
            <Alert>{failure}</Alert>
            <button className="btn" disabled={busy}>Salvar</button>
          </form>
        </Dialog>
      )}
    </>
  )
}
