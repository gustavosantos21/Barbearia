import { useState } from 'react'
import { whatsapp } from '../lib/format'

/** Link de senha: quem recebe cria a própria senha, então ninguém mais fica sabendo dela. */
export function Share({ path, phone, name }: { path: string; phone?: string | null; name: string }) {
  const [copied, setCopied] = useState(false)
  const url = location.origin + path
  const text = `Oi, ${name.split(' ')[0]}! Crie sua senha da Barbearia Santos por este link. Ele vale por 2 dias: ${url}`
  return (
    <div className="share">
      <p>Mande este link para {name.split(' ')[0]} criar a senha. Vale por 2 dias e só funciona uma vez.</p>
      <code>{url}</code>
      <div className="row">
        <button type="button" className="btn small" onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true))}>{copied ? 'Copiado' : 'Copiar'}</button>
        <a className="btn small ghost" target="_blank" rel="noreferrer" href={phone ? whatsapp(phone, text) : `https://wa.me/?text=${encodeURIComponent(text)}`}>Mandar no WhatsApp</a>
      </div>
    </div>
  )
}
