import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Title } from '../components/Stage'
import { TimePicker } from '../components/TimePicker'
import { Alert, Loading } from '../components/ui'
import { api } from '../lib/api'
import { clearDraft, readDraft, saveDraft, type Draft } from '../lib/draft'
import { brl, coveredAt, dayBefore, due, hour, lapsed, longDay, minutes, whatsapp } from '../lib/format'
import { useAction, useShop, useUser } from '../lib/state'
import { useTone, wipe, type Tone } from '../lib/wipe'

const STEPS: { lines: string[]; tone: Tone; tilt: number }[] = [
  { lines: ['O que', 'vamos', 'fazer?'], tone: 'paper', tilt: 14 },
  { lines: ['Com', 'quem?'], tone: 'ink', tilt: -16 },
  { lines: ['Que', 'horas?'], tone: 'gold', tilt: 38 },
  { lines: ['Tudo', 'certo?'], tone: 'paper', tilt: -10 },
]

export function calendarLink(title: string, from: number, to: number, address: string) {
  const f = (t: number) => new Date(t).toISOString().replace(/[-:]|\.\d{3}/g, '')
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${f(from)}/${f(to)}`, location: address })}`
}

export function Book() {
  const { data: shop, error } = useShop()
  const { user, refresh } = useUser()
  const go = useNavigate()
  const [draft, setDraft] = useState<Draft>(readDraft)
  const [step, setStep] = useState(() => (draft.at ? 3 : draft.services.length ? 1 : 0))
  const [done, setDone] = useState(false)
  const [remind, setRemind] = useState(false)
  const action = useAction()
  useEffect(() => { if (!done) saveDraft(draft) }, [draft, done])
  useTone(done ? 'ink' : STEPS[step].tone)

  if (error) return <section className="page narrow"><Alert>{error}</Alert></section>
  if (!shop) return <Loading />
  if (!shop.open) return (
    <section className="page narrow">
      <Title lines={['Abre', 'em breve.']} />
      <p>O agendamento pelo site ainda não começou. Por enquanto, marque seu horário pelo WhatsApp.</p>
      <p className="row"><a className="btn" href={whatsapp(shop.shop.phone, 'Oi! Quero marcar um horário.')} target="_blank" rel="noreferrer">Marcar pelo WhatsApp</a></p>
    </section>
  )

  const picked = shop.services.filter((s) => draft.services.includes(s.id))
  const length = picked.reduce((t, s) => t + s.duration_min, 0)
  const covered = coveredAt(user?.periods ?? [], draft.at ?? Date.now())
  const expired = lapsed(user?.periods ?? [], draft.at ?? Date.now())
  const barber = shop.barbers.find((b) => b.id === draft.barber)
  const to = (n: number) => wipe(() => { action.setError(''); setStep(n); scrollTo(0, 0) }, n < step)
  const title = picked.map((s) => s.name).join(' + ')

  const confirm = () => {
    if (!user) return go('/entrar', { state: { back: '/agendar' } })
    void action.run(async () => {
      await api('/appointments', { body: { services: picked.map((s) => s.id), barberId: draft.barber, startsAt: draft.at } })
      // O horário já está marcado: se só a autorização falhar, ela continua em Minha conta.
      if (remind) await api('/me/reminders', { method: 'PUT', body: { on: true } }).then(refresh, () => {})
      wipe(() => { setDone(true); scrollTo(0, 0) }); clearDraft()
    })
  }

  if (done) return (
    <section className="page booking success">
      <i className="slot-done" data-pole="12" />
      <Title lines={['Horário', 'marcado.']} />
      <p className="when"><b>{title}</b><br />{longDay(draft.at!)}, às {hour(draft.at!)}</p>
      <div className="row">
        <a className="btn" target="_blank" rel="noreferrer" href={calendarLink(`${title} na ${shop.shop.name}`, draft.at!, draft.at! + length * 60000, shop.shop.address)}>Pôr no meu Google Agenda</a>
        <Link className="btn ghost" to="/conta">Ver meus horários</Link>
      </div>
    </section>
  )

  return (
    <section className="page booking" key={step}>
      <i className="slot-step" data-flat data-pole={STEPS[step].tilt} />
      <div className="ask">
        <p aria-label={`Etapa ${step + 1} de ${STEPS.length}`} className="steps">{STEPS.map((_, i) => <i key={i} className={i <= step ? 'on' : undefined} />)}</p>
        <Title lines={STEPS[step].lines} />
      </div>
      <div className="answer">
          {expired && (step === 0 || (step === 3 && picked.some((s) => expired.services.includes(s.id)))) && (
            <p className="verdict bad renew" role="status">
              {expired.ends_at > Date.now() ? `Sua assinatura vence em ${dayBefore(expired.ends_at)}, antes deste horário.` : `Sua assinatura venceu em ${dayBefore(expired.ends_at)}.`}{' '}
              <a href={whatsapp(shop.shop.phone, `Oi! Quero renovar meu plano ${expired.name}.`)} target="_blank" rel="noreferrer">Renove pelo WhatsApp</a> ou pague o valor avulso.
            </p>
          )}
          {step === 0 && (
            <div className="options">
              {shop.services.map((s) => {
                const on = draft.services.includes(s.id)
                return (
                  <button key={s.id} type="button" aria-pressed={on} onClick={() => setDraft({
                    ...draft, at: null, services: on ? draft.services.filter((x) => x !== s.id) : [...draft.services, s.id],
                  })}>
                    <b>{s.name}</b><span>{minutes(s.duration_min)}<br />{covered.includes(s.id) ? 'No seu plano' : brl(s.price_cents)}</span><i />
                  </button>
                )
              })}
            </div>
          )}
          {step === 1 && (
            <div className="options">
              {[{ id: 'any', name: 'Qualquer barbeiro' }, ...shop.barbers].map((b) => (
                <button key={b.id} type="button" aria-pressed={draft.barber === b.id} onClick={() => { setDraft({ ...draft, barber: b.id, at: null }); to(2) }}>
                  <b>{b.name}</b>{b.id === 'any' && <span>Mais horários livres</span>}<i />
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
              <div><dt>Valor</dt><dd>{due(picked, covered)}</dd></div>
              <div><dt>Onde</dt><dd>{shop.shop.address}</dd></div>
            </dl>
          )}
          {step === 3 && shop.reminders && user && !user.reminders && (
            <label className="check">
              <input type="checkbox" checked={remind} onChange={(e) => setRemind(e.target.checked)} />
              <span>Quero que a {shop.shop.name} me mande lembretes dos meus horários pelo WhatsApp, um dia antes. <Link to="/privacidade" target="_blank">Como usamos seu celular</Link></span>
            </label>
          )}
        <Alert>{action.error}</Alert>
      </div>

      <div className="actions">
        {step > 0 && <button type="button" className="btn ghost" onClick={() => to(step - 1)}>Voltar</button>}
        {step < 3
          ? <button type="button" className="btn" disabled={step === 0 ? !picked.length : step === 2 && !draft.at} onClick={() => to(step + 1)}>Continuar</button>
          : <button type="button" className="btn" disabled={action.busy} onClick={confirm}>{!user ? 'Entrar e confirmar' : action.busy ? 'Marcando…' : 'Confirmar horário'}</button>}
      </div>
    </section>
  )
}
