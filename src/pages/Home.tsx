import { motion } from 'motion/react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Lion } from '../components/Lion'
import { readDraft, saveDraft } from '../lib/draft'
import { brl, minutes, openingHours, whatsapp } from '../lib/format'
import { useShop } from '../lib/state'
import { Alert } from '../components/ui'

export function Home() {
  const { data, error } = useShop()
  const go = useNavigate()
  const [picked, setPicked] = useState<string[]>(() => readDraft().services)
  const services = data?.services ?? []
  const has = (kind: string) => services.some((s) => s.kind === kind && picked.includes(s.id))
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const start = () => {
    saveDraft({ ...readDraft(), services: picked, at: null })
    go('/agendar')
  }
  return (
    <>
      <section className="hero">
        <Lion className="lion" title="Leão da Barbearia Santos" groom={{ corte: has('corte'), barba: has('barba'), bigode: has('bigode') }} />
        <div className="pitch">
          <h1>Deixe o leão na régua</h1>
          <p>Escolha o que vai fazer hoje e marque seu horário.</p>
          <Alert>{error}</Alert>
          <div className="picks" role="group" aria-label="Serviços">
            {services.filter((s) => s.kind !== 'outro').slice(0, 6).map((s, i) => (
              <motion.button
                key={s.id} type="button" aria-pressed={picked.includes(s.id)} onClick={() => toggle(s.id)}
                initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 + i * 0.07 }} whileTap={{ scale: 0.95 }}
              >
                {s.name}
              </motion.button>
            ))}
          </div>
          <motion.button type="button" className="btn dark" onClick={start} whileTap={{ scale: 0.97 }}>
            {picked.length ? 'Escolher horário' : 'Agendar'}
          </motion.button>
        </div>
      </section>

      <section className="page info">
        <div>
          <h2>Serviços</h2>
          <ul className="menu">
            {services.map((s) => (
              <li key={s.id}><b>{s.name}</b><span>{minutes(s.duration_min)}</span><span>{brl(s.price_cents)}</span></li>
            ))}
          </ul>
        </div>
        <div>
          <h2>Horários</h2>
          <ul className="menu">
            {openingHours(data?.hours ?? []).map((h) => <li key={h.days}><b>{h.days}</b><span>{h.time}</span></li>)}
          </ul>
        </div>
        <div>
          <h2>Onde fica</h2>
          <p>Rua Joaquim Nabuco, 865<br />São José dos Pinhais, PR</p>
          <p className="links">
            <a href="https://www.google.com/maps/search/?api=1&query=Barbearia+Santos+Rua+Joaquim+Nabuco+865+S%C3%A3o+Jos%C3%A9+dos+Pinhais" target="_blank" rel="noreferrer">Abrir no mapa</a>
            {data && <a href={whatsapp(data.shop.phone)} target="_blank" rel="noreferrer">Chamar no WhatsApp</a>}
          </p>
        </div>
      </section>
      <footer className="foot"><Link to="/privacidade">Privacidade</Link><Link to="/entrar">Área da equipe</Link></footer>
    </>
  )
}
