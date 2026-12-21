import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Lion } from '../components/Lion'
import { TimePicker } from '../components/TimePicker'
import { Alert, Loading } from '../components/ui'
import { api } from '../lib/api'
import { clearDraft, readDraft, saveDraft, type Draft } from '../lib/draft'
import { brl, hour, longDay, minutes, sum } from '../lib/format'
import { useAction, useShop, useUser } from '../lib/state'

const STEPS = ['Serviços', 'Barbeiro', 'Horário', 'Confirmar']

export function calendarLink(title: string, from: number, to: number, address: string) {
  const f = (t: number) => new Date(t).toISOString().replace(/[-:]|\.\d{3}/g, '')
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${f(from)}/${f(to)}`, location: address })}`
}

export function Book() {
  const { data: shop, error } = useShop()
  const { user } = useUser()
  const go = useNavigate()
  const [draft, setDraft] = useState<Draft>(readDraft)
  const [step, setStep] = useState(() => (draft.at ? 3 : draft.services.length ? 1 : 0))
  const [way, setWay] = useState(1)
  const [done, setDone] = useState(false)
  const action = useAction()
  useEffect(() => { if (!done) saveDraft(draft) }, [draft, done])

  if (error) return <section className="page narrow"><Alert>{error}</Alert></section>
  if (!shop) return <Loading />

  const picked = shop.services.filter((s) => draft.services.includes(s.id))
  const length = picked.reduce((t, s) => t + s.duration_min, 0)
  const barber = shop.barbers.find((b) => b.id === draft.barber)
  const has = (kind: string) => picked.some((s) => s.kind === kind)
  const groom = { corte: has('corte'), barba: has('barba'), bigode: has('bigode') }
  const to = (n: number) => { setWay(n > step ? 1 : -1); action.setError(''); setStep(n); scrollTo({ top: 0 }) }
  const title = picked.map((s) => s.name).join(' + ')

  const confirm = () => {
    if (!user) return go('/entrar', { state: { back: '/agendar' } })
    void action.run(async () => {
      await api('/appointments', { body: { services: picked.map((s) => s.id), barberId: draft.barber, startsAt: draft.at } })
      setDone(true); clearDraft()
    })
  }

  if (done) return (
    <section className="page narrow center success">
      <Lion className="lion" groom={groom} cheer={1} />
      <motion.h1 initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', delay: 0.2 }}>Horário marcado</motion.h1>
      <p><b>{title}</b><br />{longDay(draft.at!)}, às {hour(draft.at!)}</p>
      <a className="btn" target="_blank" rel="noreferrer" href={calendarLink(`${title} na ${shop.shop.name}`, draft.at!, draft.at! + length * 60000, shop.shop.address)}>Pôr no meu Google Agenda</a>
      <Link className="btn ghost" to="/conta">Ver meus horários</Link>
    </section>
  )

  return (
    <section className="page narrow booking">
      <div className="progress">
        <Lion className="lion" groom={groom} />
        <div>
          <p>Etapa {step + 1} de {STEPS.length}</p>
          <h1>{['O que vamos fazer?', 'Com quem?', 'Que horas?', 'Tudo certo?'][step]}</h1>
          <div className="bar"><motion.i initial={false} animate={{ scaleX: (step + 1) / STEPS.length }} transition={{ type: 'spring', stiffness: 200, damping: 26 }} /></div>
        </div>
      </div>

      <AnimatePresence mode="wait" custom={way} initial={false}>
        <motion.div
          key={step} custom={way}
          variants={{ enter: (w: number) => ({ opacity: 0, x: 36 * w }), here: { opacity: 1, x: 0 }, leave: (w: number) => ({ opacity: 0, x: -36 * w }) }}
          initial="enter" animate="here" exit="leave" transition={{ duration: 0.18 }}
        >
          {step === 0 && (
            <div className="options">
              {shop.services.map((s) => {
                const on = draft.services.includes(s.id)
                return (
                  <button key={s.id} type="button" aria-pressed={on} onClick={() => setDraft({
                    ...draft, at: null, services: on ? draft.services.filter((x) => x !== s.id) : [...draft.services, s.id],
                  })}>
                    <b>{s.name}</b><span>{minutes(s.duration_min)}</span><span>{brl(s.price_cents)}</span>
                  </button>
                )
              })}
            </div>
          )}
          {step === 1 && (
            <div className="options">
              {[{ id: 'any', name: 'Qualquer barbeiro' }, ...shop.barbers].map((b) => (
                <button key={b.id} type="button" aria-pressed={draft.barber === b.id} onClick={() => { setDraft({ ...draft, barber: b.id, at: null }); to(2) }}>
                  <b>{b.name}</b>{b.id === 'any' && <span>Mais opções de horário</span>}
                </button>
              ))}
            </div>
          )}
          {step === 2 && <TimePicker shop={shop} services={picked.map((s) => s.id)} barber={draft.barber} value={draft.at} onChange={(at) => setDraft((d) => ({ ...d, at }))} />}
          {step === 3 && draft.at && (
            <dl className="summary">
              <div><dt>Quando</dt><dd>{longDay(draft.at)}, às {hour(draft.at)}</dd></div>
              <div><dt>Serviços</dt><dd>{title} ({minutes(length)})</dd></div>
              <div><dt>Barbeiro</dt><dd>{barber?.name ?? 'Quem estiver mais livre'}</dd></div>
              <div><dt>Valor</dt><dd>{brl(sum(picked))}</dd></div>
              <div><dt>Onde</dt><dd>{shop.shop.address}</dd></div>
            </dl>
          )}
        </motion.div>
      </AnimatePresence>

      <Alert>{action.error}</Alert>
      <div className="actions">
        {step > 0 && <button type="button" className="btn ghost" onClick={() => to(step - 1)}>Voltar</button>}
        {step < 3
          ? <button type="button" className="btn" disabled={step === 0 ? !picked.length : step === 2 && !draft.at} onClick={() => to(step + 1)}>Continuar</button>
          : <button type="button" className="btn" disabled={action.busy} onClick={confirm}>{!user ? 'Entrar e confirmar' : action.busy ? 'Marcando…' : 'Confirmar horário'}</button>}
      </div>
    </section>
  )
}
