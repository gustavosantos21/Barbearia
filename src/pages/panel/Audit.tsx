import { motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { Alert, Loading } from '../../components/ui'
import { api } from '../../lib/api'
import { brl, dateTime, PAYMENTS } from '../../lib/format'
import { useAction, useShop } from '../../lib/state'

interface Entry { seq: number; at: number; action: string; entity: string; entityId: string | null; data: any; role: string; actor: string }

const ACTIONS: Record<string, string> = {
  'agendamento.criado': 'Marcou horário', 'agendamento.cancelado': 'Cancelou horário', 'agendamento.remarcado': 'Remarcou horário',
  'agendamento.transferido': 'Passou para outro barbeiro', 'atendimento.concluido': 'Concluiu atendimento',
  'atendimento.corrigido': 'Corrigiu atendimento', 'atendimento.falta': 'Registrou falta', 'atendimento.reaberto': 'Reabriu atendimento',
  'conta.criada': 'Criou conta', 'conta.primeiro_acesso': 'Fez o primeiro acesso', 'conta.senha_trocada': 'Trocou a senha',
  'conta.dados_alterados': 'Alterou os próprios dados', 'conta.excluida': 'Excluiu a conta', 'conta.link_de_senha': 'Gerou link de senha',
  'cliente.cpf_visualizado': 'Viu um CPF completo', 'cliente.dados_corrigidos': 'Alterou dados de cliente',
  'equipe.barbeiro_incluido': 'Incluiu barbeiro', 'equipe.barbeiro_alterado': 'Alterou barbeiro',
  'equipe.acesso': 'Gerou acesso de barbeiro', 'conta.acesso_recuperado': 'Recuperou o acesso do dono',
  'equipe.folga_incluida': 'Incluiu folga', 'equipe.folga_removida': 'Removeu folga',
  'assinatura.paga': 'Recebeu assinatura', 'assinatura.estornada': 'Estornou assinatura', 'plano.alterado': 'Alterou plano',
  'conta.lembrete_ligado': 'Autorizou lembrete no WhatsApp', 'conta.lembrete_desligado': 'Desligou o lembrete no WhatsApp',
  'copia.baixada': 'Baixou cópia de segurança',
  'conta.google_ligado': 'Ligou a conta ao Google',
  'servico.incluido': 'Incluiu serviço', 'servico.alterado': 'Alterou serviço',
}
const ROLES: Record<string, string> = { client: 'cliente', barber: 'barbeiro', admin: 'dono' }

export function Audit() {
  const { data: shop } = useShop()
  const [entity, setEntity] = useState<string | null>(null)
  const [entries, setEntries] = useState<Entry[] | null>(null)
  const [more, setMore] = useState(false)
  const [check, setCheck] = useState<{ checked: number; brokenAt: number | null; running: boolean } | null>(null)
  const { busy, error, run } = useAction()
  const barber = (id: string) => shop?.barbers.find((b) => b.id === id)?.name ?? 'outro barbeiro'

  const load = async (before?: number) => {
    const q = new URLSearchParams({ ...(entity ? { entity } : {}), ...(before ? { before: String(before) } : {}) })
    return api<{ entries: Entry[]; more: boolean }>(`/admin/audit?${q}`)
  }
  useEffect(() => {
    let live = true
    setEntries(null)
    void run(async () => { const r = await load(); if (live) { setEntries(r.entries); setMore(r.more) } })
    return () => { live = false }
  }, [entity])

  const verify = () => run(async () => {
    let after = 0
    let checked = 0
    for (;;) {
      const r = await api<{ brokenAt: number | null; checked: number; last: number | null; more: boolean }>(`/admin/audit/verify?after=${after}`)
      checked += r.checked
      setCheck({ checked, brokenAt: r.brokenAt, running: r.more })
      if (r.brokenAt || !r.more) return
      after = r.last!
    }
  })

  const detail = ({ action, data: d }: Entry) => {
    const place = (p: { barbeiro: string; inicio: number }) => `${barber(p.barbeiro)}, ${dateTime(p.inicio)}`
    if (action === 'agendamento.criado') return `${d.servicos.join(' + ')} com ${barber(d.barbeiro)}, ${dateTime(d.inicio)}${d.encaixe ? ' (encaixe)' : ''}`
    if (d.de?.barbeiro && d.para) return `De ${place(d.de)} para ${place(d.para)}`
    if (d.cobrado !== undefined && d.servicos) return `${d.servicos.join(' + ')}, ${d.pagamento === 'plano' ? 'pelo plano' : `${brl(d.cobrado)} no ${PAYMENTS[d.pagamento]}`}${d.antes?.cobrado != null ? `. Antes: ${brl(d.antes.cobrado)}` : ''}${d.motivo ? `. Motivo: ${d.motivo}` : ''}`
    if (action.startsWith('assinatura.')) return `${d.plano}, ${brl(d.valor)}${d.pagamento ? ` no ${PAYMENTS[d.pagamento]}` : ''}${d.motivo ? `. Motivo: ${d.motivo}` : ''}`
    if (action === 'copia.baixada') return `${d.registros} registros`
    if (action === 'plano.alterado') return `${d.depois.name}: ${brl(d.antes.price_cents)} para ${brl(d.depois.price_cents)}`
    if (action === 'servico.alterado') return `${d.depois.name}: ${brl(d.antes.price_cents)} para ${brl(d.depois.price_cents)}, ${d.antes.duration_min} para ${d.depois.duration_min} min`
    if (action === 'servico.incluido') return `${d.depois.name}, ${brl(d.depois.price_cents)}`
    if (action === 'cliente.dados_corrigidos' && d.campos) return d.campos.join(', ')
    return [d.nome, d.antes?.cobrado != null && `Antes: ${brl(d.antes.cobrado)}`, d.motivo && `Motivo: ${d.motivo}`].filter(Boolean).join('. ')
  }

  return (
    <>
      <div className="head"><h1>Auditoria</h1><button type="button" className="btn small" disabled={busy} onClick={() => void verify()}>Conferir registros</button></div>
      <p className="quiet">Tudo o que muda no sistema fica aqui e não pode ser editado. Cada registro carrega um selo do anterior.</p>
      {check && (
        <motion.p className={`verdict ${check.brokenAt ? 'bad' : ''}`} role="status" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }}>
          {check.brokenAt ? `O registro ${check.brokenAt} foi adulterado ou há um registro faltando antes dele.` : check.running ? `Conferindo… ${check.checked}` : `${check.checked} registros conferidos, todos íntegros.`}
        </motion.p>
      )}
      {entity && <button type="button" className="btn small ghost" onClick={() => setEntity(null)}>Mostrar tudo</button>}
      <Alert>{error}</Alert>
      {!entries ? !error && <Loading /> : (
        <ol className="ledger">
          {entries.map((e) => (
            <li key={e.seq}>
              <span>{dateTime(e.at)}</span>
              <div>
                <b>{ACTIONS[e.action] ?? e.action}</b><p>{detail(e)}</p><small>{e.actor} ({ROLES[e.role]})</small>
              </div>
              {e.entity === 'appointment' && !entity ? <button type="button" className="link" onClick={() => setEntity(e.entityId)}>Histórico</button> : <span>nº {e.seq}</span>}
            </li>
          ))}
        </ol>
      )}
      {more && entries && <button type="button" className="btn ghost" disabled={busy} onClick={() => void run(async () => { const r = await load(entries.at(-1)!.seq); setEntries([...entries, ...r.entries]); setMore(r.more) })}>Mostrar mais</button>}
    </>
  )
}
