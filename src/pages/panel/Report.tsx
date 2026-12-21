import { motion } from 'motion/react'
import { useState } from 'react'
import { Alert, Field, Loading, Toggle } from '../../components/ui'
import { api, type StaffAppointment } from '../../lib/api'
import { addDays, brl, dateOf, dateTime, fromCents, names, PAYMENTS, STATUS, weekdayOf } from '../../lib/format'
import { useAction, useLoad, useUser } from '../../lib/state'

interface Data {
  barbers: { id: string; name: string; done: number; no_show: number; cancelled: number; unclosed: number; by_plan: number; total: number }[]
  payments: { payment: string; n: number; total: number }[]
  /** Mensalidades recebidas no período. Só o dono vê. */
  club: { n: number; total: number } | null
  appointments: StaffAppointment[]; more: boolean
}

/** O que o dono precisa conferir: diferença entre o marcado, o feito e o cobrado. */
export function flags(a: StaffAppointment) {
  const list: string[] = []
  if (a.status === 'scheduled' && a.ends_at < Date.now()) list.push('Não foi encerrado')
  if (a.status === 'cancelled' && a.note) list.push('Cancelado pela equipe')
  if (a.status === 'done') {
    const [x, y] = [a.booked, a.performed].map((l) => l.map((i) => i.id).sort().join())
    if (x !== y) list.push(`Marcou ${names(a.booked)}`)
    if (a.list_cents !== null && a.list_cents !== a.total_cents) list.push(`Tabela ${brl(a.list_cents)}`)
  }
  return list
}

const many = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Evita que um texto digitado por alguém vire fórmula no Excel. */
const cell = (v: unknown) => `"${String(v ?? '').replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""')}"`

export function Report() {
  const admin = useUser().user!.role === 'admin'
  const today = dateOf(Date.now())
  const monday = addDays(today, -((weekdayOf(today) + 6) % 7))
  const presets = { dia: [today, today], semana: [monday, addDays(monday, 6)], mes: [`${today.slice(0, 8)}01`, today] } as const
  const [preset, setPreset] = useState<string>('dia')
  const [range, setRange] = useState<readonly [string, string]>(presets.dia)
  const [only, setOnly] = useState(false)
  const [extra, setExtra] = useState<{ key: string; list: StaffAppointment[]; more: boolean } | null>(null)
  const path = `/staff/report?from=${range[0]}&to=${range[1]}`
  const { data, error, loading } = useLoad<Data>(path)
  const action = useAction()
  const added = extra?.key === path ? extra : null
  const rows = [...(data?.appointments ?? []), ...(added?.list ?? [])]
  const more = added ? added.more : data?.more
  const total = (data?.barbers.reduce((t, b) => t + b.total, 0) ?? 0) + (data?.club?.total ?? 0)
  const count = data?.barbers.reduce((t, b) => t + b.done, 0) ?? 0
  const top = Math.max(1, ...(data?.barbers.map((b) => b.total) ?? []))
  const shown = only ? rows.filter((a) => flags(a).length) : rows

  const loadMore = async (from: StaffAppointment[]) => {
    const next = await api<Data>(`${path}&offset=${from.length}`)
    return { list: [...from, ...next.appointments], more: next.more }
  }
  const download = () => action.run(async () => {
    let state = { list: rows, more: !!more }
    while (state.more) state = await loadMore(state.list)
    const lines = state.list.map((a) => [
      dateTime(a.starts_at), a.barber, a.client, STATUS[a.status], names(a.booked), names(a.performed),
      fromCents(a.list_cents), fromCents(a.total_cents), a.payment ? PAYMENTS[a.payment] : '', names(a.performed.filter((s) => s.covered)), a.note, flags(a).join('; '), a.id,
    ])
    const csv = [['Data', 'Barbeiro', 'Cliente', 'Situação', 'Marcado', 'Realizado', 'Tabela', 'Cobrado', 'Pagamento', 'Pelo plano', 'Motivo', 'Conferir', 'Código'], ...lines]
      .map((l) => l.map(cell).join(';')).join('\r\n')
    const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }))
    Object.assign(document.createElement('a'), { href: url, download: `fechamento-${range[0]}-a-${range[1]}.csv` }).click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  })

  return (
    <>
      <div className="head"><h1>{admin ? 'Fechamento' : 'Meu fechamento'}</h1><button type="button" className="btn small" disabled={!rows.length || action.busy} onClick={() => void download()}>Baixar planilha</button></div>
      <Toggle label="Período" value={preset} onChange={(p) => { setPreset(p); if (p !== 'outro') setRange(presets[p as keyof typeof presets]) }}
        options={[{ value: 'dia', label: 'Hoje' }, { value: 'semana', label: 'Semana' }, { value: 'mes', label: 'Mês' }, { value: 'outro', label: 'Outro' }]} />
      {preset === 'outro' && (
        <div className="pair">
          <Field label="De" type="date" value={range[0]} onChange={(e) => e.target.value && setRange([e.target.value, range[1] < e.target.value ? e.target.value : range[1]])} />
          <Field label="Até" type="date" value={range[1]} min={range[0]} onChange={(e) => e.target.value && setRange([range[0], e.target.value])} />
        </div>
      )}
      <Alert>{error || action.error}</Alert>
      {!data ? loading && <Loading /> : <>
        <div className="totals">
          <div><motion.b key={total} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>{brl(total)}</motion.b><span>{count} {count === 1 ? 'atendimento concluído' : 'atendimentos concluídos'}</span></div>
          <ul>
            {data.payments.filter((p) => p.payment !== 'plano').map((p) => <li key={p.payment}><span>{PAYMENTS[p.payment]}</span><b>{brl(p.total)}</b></li>)}
            {!!data.club?.n && <li><span>Assinaturas ({data.club.n})</span><b>{brl(data.club.total)}</b></li>}
          </ul>
        </div>
        {admin && data.barbers.length > 0 && <h2>Por barbeiro</h2>}
        <div className="bars">
          {admin && data.barbers.map((b) => (
            <div key={b.id}>
              <p><b>{b.name}</b><span>{brl(b.total)}</span></p>
              <div className="track"><motion.i initial={{ scaleX: 0 }} animate={{ scaleX: b.total / top }} transition={{ type: 'spring', stiffness: 120, damping: 22 }} /></div>
              <small>{[many(b.done, 'concluído'), b.by_plan && `${b.by_plan} pelo plano`, b.no_show && many(b.no_show, 'falta'), b.cancelled && many(b.cancelled, 'cancelado'), b.unclosed && `${b.unclosed} sem encerrar`].filter(Boolean).join(', ')}</small>
            </div>
          ))}
        </div>
        <div className="head"><h2>Atendimentos</h2><label className="check"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /><span>Só os que pedem conferência</span></label></div>
        {!shown.length && <p className="empty">{only ? 'Nada para conferir.' : 'Nenhum atendimento no período.'}</p>}
        <ul className="ledger">
          {shown.map((a) => (
            <li key={a.id}>
              <span>{dateTime(a.starts_at)}</span>
              <div><b>{names(a.performed.length ? a.performed : a.booked)}</b><p>{a.client}, com {a.barber}{a.note && `. Motivo: ${a.note}`}</p>{flags(a).map((f) => <em key={f}>{f}</em>)}</div>
              <span>{a.status === 'done' ? (a.payment === 'plano' ? 'Pelo plano' : brl(a.total_cents)) : STATUS[a.status]}</span>
            </li>
          ))}
        </ul>
        {more && <button type="button" className="btn ghost" disabled={action.busy} onClick={() => void action.run(async () => setExtra({ key: path, ...(await loadMore(rows)) }))}>Mostrar mais</button>}
      </>}
    </>
  )
}
