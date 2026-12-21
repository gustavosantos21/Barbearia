import { useState } from 'react'
import { Alert, Loading } from '../../components/ui'
import { api } from '../../lib/api'
import { dateTime } from '../../lib/format'
import { saveFile } from '../../lib/save'
import { useAction, useLoad } from '../../lib/state'

type Row = Record<string, unknown>

export function Backup({ onDone }: { onDone: () => void }) {
  const { data, error, reload } = useLoad<{ last: number | null; tables: string[] }>('/admin/backup')
  const [read, setRead] = useState(0)
  const { busy, error: failure, run } = useAction()
  const download = () => run(async () => {
    const tables: Record<string, Row[]> = {}
    let total = 0
    setRead(0)
    for (const table of data!.tables) {
      tables[table] = []
      for (let after: number | null = 0; after !== null;) {
        const r: { rows: Row[]; next: number | null } = await api(`/admin/backup/${table}?after=${after}`)
        tables[table].push(...r.rows)
        after = r.next
        setRead(total += r.rows.length)
      }
    }
    const now = new Date()
    saveFile(`barbearia-santos-${now.toLocaleDateString('sv-SE')}.json`, JSON.stringify({ formato: 1, em: now.toISOString(), tabelas: tables }))
    await api('/admin/backup', { body: { rows: total } })
    reload(); onDone()
  })
  if (!data) return error ? <Alert>{error}</Alert> : <Loading />
  return (
    <>
      <div className="head"><h1>Cópia de segurança</h1></div>
      <p>Baixe uma cópia por semana e guarde fora daqui, por exemplo no seu Google Drive. Ela serve para recuperar agenda, clientes, assinaturas e auditoria se algo acontecer com o banco.</p>
      <p className="quiet">{data.last ? `Última cópia: ${dateTime(data.last)}.` : 'Nenhuma cópia baixada ainda.'}</p>
      <p className="row"><button type="button" className="btn" disabled={busy} onClick={() => void download()}>{busy ? `Copiando… ${read} registros` : 'Baixar cópia'}</button></p>
      <Alert>{failure}</Alert>
      <p className="quiet">Nome, CPF, celular, e-mail e nascimento vão criptografados. Sem o arquivo das chaves, criado na publicação do site, ninguém consegue ler esses dados, nem você. Guarde os dois em lugares separados.</p>
    </>
  )
}
