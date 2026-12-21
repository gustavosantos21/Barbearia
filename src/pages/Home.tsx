import { motion, useScroll, useTransform, type MotionValue } from 'motion/react'
import { useRef } from 'react'
import { Link, useNavigate } from 'react-router'
import { Mark } from '../components/Mark'
import { Statement, Title } from '../components/Stage'
import { Alert } from '../components/ui'
import type { Service } from '../lib/api'
import { fromIcon } from '../lib/device'
import { readDraft, saveDraft } from '../lib/draft'
import { brl, minutes, openingHours, phoneText, whatsapp } from '../lib/format'
import { useShop } from '../lib/state'

const ROUTE = 'https://www.google.com/maps/dir/?api=1&destination=Barbearia+Santos+Rua+Joaquim+Nabuco+865+S%C3%A3o+Jos%C3%A9+dos+Pinhais'

/** Planos do Club Santos, como no Instagram da barbearia. A assinatura é combinada pelo WhatsApp. */
const PLANS = [
  { name: 'Corte ilimitado', price_cents: 8990, about: 'Cabelo sempre alinhado.' },
  { name: 'Barba ilimitada', price_cents: 9990, about: 'Fazer a barba em casa, nunca mais.' },
  { name: 'Corte e barba ilimitado', price_cents: 15990, about: 'Visual completo em dia.', top: true },
]

function Band({ names }: { names: string[] }) {
  const ref = useRef<HTMLDivElement>(null)
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end start'] })
  const x = useTransform(scrollYProgress, [0, 1], ['0%', '-38%'])
  const list = Array.from({ length: Math.ceil(12 / names.length) }, () => names).flat()
  return (
    <div ref={ref} className="band" aria-hidden="true">
      <motion.div style={{ x }}>{list.map((name, i) => <span key={i} className={i % 2 ? 'hollow' : undefined}>{name}<Mark /></span>)}</motion.div>
    </div>
  )
}

const TONES = ['card-paper', 'card-ink', 'card-gold']
function Card({ service: s, i, count, progress, onPick }: { service: Service; i: number; count: number; progress: MotionValue<number>; onPick: () => void }) {
  const scale = useTransform(progress, [i / count, 1], [1, 1 - (count - 1 - i) * 0.045])
  return (
    <li style={{ top: `calc(5.6rem + ${i * 14}px)` }}>
      <motion.article className={`card ${TONES[i % 3]}`} style={{ scale }}>
        <p>{minutes(s.duration_min)}</p>
        <h3>{s.name}</h3>
        <div><span>{s.price_cents === null ? 'Valor na barbearia' : brl(s.price_cents)}</span><button type="button" className="btn" onClick={onPick}>Agendar {s.name.toLowerCase()}</button></div>
      </motion.article>
    </li>
  )
}

export function Home() {
  const { data, error } = useShop()
  const go = useNavigate()
  const cards = useRef<HTMLUListElement>(null)
  const { scrollYProgress } = useScroll({ target: cards, offset: ['start start', 'end end'] })
  const services = data?.services ?? []
  const pick = (id: string) => { saveDraft({ ...readDraft(), services: [id], at: null }); go('/agendar') }
  return (
    <>
      <section className="hero">
        <i className="slot-hero" data-pole="-20" />
        <Title lines={['Cabelo,', 'barba e', 'bigode.']} delay={0.1} />
        <motion.div className="intro" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.7, duration: 0.6 }}>
          <p>Escolha o serviço, o barbeiro e o horário. Depois é só chegar e sentar.</p>
          <Link className="btn big" to="/agendar">Agendar horário</Link>
        </motion.div>
        <Alert>{error}</Alert>
      </section>

      <Band names={services.length ? services.map((s) => s.name) : ['Corte', 'Barba', 'Bigode']} />

      <section className="about">
        <i className="slot-about" data-pole="24" />
        <Statement>Na Rua Joaquim Nabuco, 865, desde 2023. Você marca pelo celular, escolhe quem vai te atender e chega na sua hora.</Statement>
      </section>

      <section className="block">
        <Title as="h2" lines={['O que', 'fazemos.']} />
        <ul className="cards" ref={cards}>
          {services.map((s, i) => <Card key={s.id} service={s} i={i} count={services.length} progress={scrollYProgress} onPick={() => pick(s.id)} />)}
        </ul>
      </section>

      <section className="club" id="planos">
        <Title as="h2" lines={['Club', 'Santos.']} />
        <p>Um valor por mês, sem contar quantas vezes você vem. Todo plano dá desconto em serviços e produtos.</p>
        <ul>
          {PLANS.map((plan) => (
            <li key={plan.name} className={plan.top ? 'card-gold' : undefined}>
              {plan.top && <motion.i initial={{ scaleX: 0 }} whileInView={{ scaleX: 1 }} viewport={{ once: true, amount: 0.4 }} transition={{ duration: 0.9, ease: [0.76, 0, 0.24, 1] }} />}
              <div><h3>{plan.name}</h3><p>{plan.about}{plan.top && ' É o plano top da casa.'}</p></div>
              <p className="price"><b>{brl(plan.price_cents)}</b> por mês</p>
              {data && <a className="btn" href={whatsapp(data.shop.phone, `Oi! Quero saber mais sobre o plano ${plan.name} do Club Santos.`)} target="_blank" rel="noreferrer" aria-label={`Perguntar sobre o plano ${plan.name} no WhatsApp`}>Perguntar no WhatsApp</a>}
            </li>
          ))}
        </ul>
      </section>

      <section className="block visit">
        <Title as="h2" lines={['Venha', 'visitar.']} />
        <div>
          <ul className="hours">
            {openingHours(data?.hours ?? []).map((h) => <li key={h.days}><span>{h.days}</span><b>{h.time}</b></li>)}
          </ul>
          <p className="where">Rua Joaquim Nabuco, 865<br />São José dos Pinhais, PR</p>
          {data && <p className="where"><a href={`tel:+${data.shop.phone}`}>{phoneText(data.shop.phone)}</a></p>}
          <p className="row">
            <a className="btn ghost" href={ROUTE} target="_blank" rel="noreferrer">Como chegar</a>
            {data && <a className="btn ghost" href={whatsapp(data.shop.phone)} target="_blank" rel="noreferrer">Chamar no WhatsApp</a>}
          </p>
        </div>
      </section>

      <footer className="end-page">
        <Title as="h2" lines={['Bora', 'marcar?']} />
        <Link className="btn big" to="/agendar">Agendar horário</Link>
        <nav>
          <a href="https://www.instagram.com/barbeariasantosoficial_/" target="_blank" rel="noreferrer">Instagram</a>
          {!fromIcon() && <Link to="/?atalho">Atalho no celular</Link>}
          <Link to="/privacidade">Privacidade</Link>
          <Link to="/entrar">Área da equipe</Link>
        </nav>
        <p className="giant" aria-hidden="true">Santos</p>
      </footer>
    </>
  )
}
