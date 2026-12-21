import { useState } from 'react'
import { Alert } from '../components/ui'
import { saveFile } from '../lib/save'

const SETTINGS = 'https://dash.cloudflare.com/?to=/:account/workers/services/view/barbearia-santos/production/settings'

const random = (size: number) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(size))))
/** As chaves nascem neste aparelho e não são enviadas ao site. Ficam na aba para um recarregar não trocar tudo. */
function readKeys(): Record<string, string> {
  const kept = sessionStorage.getItem('chaves')
  if (kept) return JSON.parse(kept)
  const keys = {
    ENCRYPTION_KEYS: `v1:${random(32)}`, HASH_KEY: random(32), SETUP_TOKEN: random(12).replaceAll('+', '-').replaceAll('/', '_'),
  }
  sessionStorage.setItem('chaves', JSON.stringify(keys))
  return keys
}

/** Aparece no lugar do site enquanto as chaves não estão cadastradas na Cloudflare. */
export function Keys({ lost, onCheck }: { lost: boolean; onCheck: () => void }) {
  const [keys] = useState(() => (lost ? {} : readKeys()))
  const [saved, setSaved] = useState(false)
  const [copied, setCopied] = useState('')
  const [error, setError] = useState('')
  const open = <a className="btn ghost" href={SETTINGS} target="_blank" rel="noreferrer">Abrir a Cloudflare</a>
  const check = <button type="button" className="btn" onClick={onCheck}>Já cadastrei, conferir</button>
  if (lost) return (
    <section className="page narrow">
      <h1>Falta uma chave do site</h1>
      <p>O banco já tem dados, mas alguma das três chaves não está na Cloudflare. Abra o arquivo das chaves que o dono guardou e cadastre de novo ENCRYPTION_KEYS, HASH_KEY e SETUP_TOKEN, com os mesmos valores.</p>
      <p className="verdict bad">Não crie chaves novas: com outra chave, os dados dos clientes não podem mais ser lidos.</p>
      <p className="row">{open}{check}</p>
    </section>
  )
  const text = `Chaves do site da Barbearia Santos\r\nGuarde em lugar seguro e não mande para ninguém. Sem elas, os dados dos clientes não podem mais ser lidos.\r\nO SETUP_TOKEN é o código do dono, usado no primeiro acesso e para recuperar a senha.\r\n\r\n${Object.entries(keys).map(([k, v]) => `${k}\r\n${v}\r\n`).join('\r\n')}`
  const copy = (value: string) => navigator.clipboard.writeText(value).then(() => { setCopied(value); setError('') }, () => setError('Não consegui copiar. Abra o arquivo das chaves e copie de lá.'))
  return (
    <section className="page narrow">
      <h1>O site está no ar. Faltam as chaves.</h1>
      <p>Elas criptografam os dados dos clientes. Foram criadas agora, neste aparelho, e só o dono deve ficar com elas.</p>
      <ol className="setup">
        <li>
          <b>Guarde o arquivo</b>
          <p>Salve no gerenciador de senhas do dono, ou imprima e guarde. Se ele se perder, ninguém recupera os dados dos clientes.</p>
          <button type="button" className="btn" onClick={() => { saveFile('chaves-barbearia-santos.txt', text); setSaved(true) }}>Baixar o arquivo das chaves</button>
        </li>
        <li>
          <b>Cadastre na Cloudflare</b>
          <p>Em Settings, Variables and Secrets, toque em Add. Escolha o tipo Secret, cole o nome e o valor. Use Add variable para as outras duas e termine em Deploy.</p>
          <p className="row">{open}</p>
          {Object.entries(keys).map(([name, value]) => (
            <p key={name} className="row pair">
              {[[name, name], ['Valor', value]].map(([label, content]) => (
                <button key={label} type="button" className="btn small ghost" disabled={!saved} aria-label={`Copiar ${label === name ? 'o nome' : 'o valor de'} ${name}`} onClick={() => void copy(content)}>{copied === content ? 'Copiado' : `Copiar ${label === name ? name : 'o valor'}`}</button>
              ))}
            </p>
          ))}
          {!saved && <p>Os botões de copiar liberam depois que o arquivo for baixado.</p>}
          <Alert>{error}</Alert>
        </li>
        <li>
          <b>Confira</b>
          <p>Esta página some quando as três estiverem certas. Pode levar um minuto.</p>
          {check}
        </li>
      </ol>
    </section>
  )
}
