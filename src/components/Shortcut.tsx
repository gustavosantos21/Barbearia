import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { askInstall, browserOf, fromIcon, installReady, markShown, onInstallChange, wasShown, type Browser } from '../lib/device'
import { Mark } from './Mark'
import { Dialog, Toggle } from './ui'

const DOTS = 'M5 12h.01M12 12h.01M19 12h.01'
const DOTS_UP = 'M12 5v.01M12 12v.01M12 19v.01'
const Icon = ({ d, label }: { d: string; label?: string }) => (
  <svg className="ios-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={d === DOTS || d === DOTS_UP ? 3.4 : 1.8} strokeLinecap="round" strokeLinejoin="round" role={label ? 'img' : undefined} aria-label={label} aria-hidden={!label}><path d={d} /></svg>
)
const SHARE = 'M12 15V3M8 6.5L12 2.8L16 6.5M8.5 10H6V21H18V10H15.5'
const LINES = 'M4 7H20M4 12H20M4 17H13'
const PLUS = 'M4 4H20V20H4ZM12 8.5V15.5M8.5 12H15.5'

/** O que o celular desenhado mostra em cada passo. */
type Scene = 'bar' | 'menu' | 'where' | 'share' | 'add' | 'confirm' | 'home'
interface Step { scene: Scene; text: ReactNode }

const LIST: Step = { scene: 'share', text: <>Role a lista e toque em <b>Adicionar à Tela de Início</b></> }
const ADD: Step = { scene: 'add', text: <>Toque em <b>Adicionar</b>, no alto</> }
const MENU: Step = { scene: 'menu', text: <>Toque em <b>Compartilhar</b></> }
const shareIcon = <Icon d={SHARE} label="Compartilhar" />

const STEPS: Record<Browser, Step[]> = {
  safari27: [{ scene: 'bar', text: <>Toque em <Icon d={LINES} label="Menu da Página" />, à esquerda do endereço</> }, MENU, LIST, ADD],
  safari26: [{ scene: 'bar', text: <>Toque em <Icon d={DOTS} label="Mais" />, no canto de baixo</> }, MENU, LIST, ADD],
  safari: [{ scene: 'bar', text: <>Toque em {shareIcon}, na barra de baixo</> }, LIST, ADD],
  chrome: [{ scene: 'bar', text: <>Toque em {shareIcon}, ao lado do endereço</> }, LIST, ADD],
  android: [
    { scene: 'bar', text: <>Toque em <Icon d={DOTS_UP} label="Mais" />, à direita do endereço</> },
    { scene: 'menu', text: <>Toque em <b>Instalar e criar atalho</b></> },
    { scene: 'confirm', text: <>Toque em <b>Instalar</b></> },
  ],
  samsung: [
    { scene: 'bar', text: <>Toque em <Icon d={LINES} label="Menu" />, no canto de baixo</> },
    { scene: 'menu', text: <>Toque em <b>Adicionar página a</b></> },
    { scene: 'where', text: <>Escolha <b>Tela inicial</b></> },
    { scene: 'confirm', text: <>Toque em <b>Adicionar</b></> },
  ],
  'inapp-android': [{ scene: 'bar', text: <>Toque em <Icon d={DOTS_UP} label="Mais opções" />, no alto da tela</> }, { scene: 'menu', text: <>Escolha <b>abrir no navegador</b>. O passo a passo continua lá</> }],
  inapp: [{ scene: 'bar', text: <>Toque em <Icon d={DOTS} label="Mais opções" />, no alto da tela</> }, { scene: 'menu', text: <>Escolha <b>abrir no navegador</b>. O passo a passo continua lá</> }],
}

/** O item do menu desenhado em que a pessoa toca. */
const ITEM: Partial<Record<Browser, string>> = {
  android: 'Instalar e criar atalho', samsung: 'Adicionar página a', inapp: 'Abrir no navegador', 'inapp-android': 'Abrir no navegador',
}
const HINT: Partial<Record<Browser, ReactNode>> = {
  safari27: <>Já vê {shareIcon} na barra? Toque direto nele.</>,
  safari26: <>Já vê {shareIcon} na barra? Toque direto nele.</>,
  android: 'Ou Adicionar à tela inicial, conforme a versão.',
  samsung: 'Ou Adicionar à tela inicial, conforme a versão.',
}

const Tap = () => <motion.i className="tap" initial={{ scale: 1.7, opacity: 0 }} animate={{ scale: [1.7, 1, 0.78, 1], opacity: [0, 1, 1, 0.9] }} transition={{ delay: 0.7, duration: 0.9 }} />
const RISE = { initial: { y: '105%' }, animate: { y: 0 }, exit: { y: '105%' }, transition: { type: 'spring', stiffness: 260, damping: 30 } } as const

function Bar({ kind, tap }: { kind: Browser; tap: boolean }) {
  const key = (d: string, on = false) => <span className="key"><Icon d={d} />{on && tap && <Tap />}</span>
  const address = <span className="address">barbearia santos</span>
  if (kind === 'safari27') return <div className="bar">{key('M14 6L8 12L14 18')}<span className="pill">{key(LINES, true)}{address}</span>{key('M8 8H20V20H8ZM4 16V4H16')}</div>
  if (kind === 'safari26') return <div className="bar">{key('M14 6L8 12L14 18')}<span className="pill">{address}</span>{key(DOTS, true)}</div>
  if (kind === 'safari') return <div className="bar tall"><span className="pill">{address}</span><div>{key('M14 6L8 12L14 18')}{key('M10 6L16 12L10 18')}{key(SHARE, true)}{key('M4 5H11V19H4ZM13 5H20V19H13Z')}{key('M8 8H20V20H8ZM4 16V4H16')}</div></div>
  if (kind === 'chrome') return <div className="bar"><span className="pill">{address}{key(SHARE, true)}</span></div>
  if (kind === 'android') return <div className="bar"><span className="pill">{address}</span>{key(DOTS_UP, true)}</div>
  if (kind === 'samsung') return <div className="bar tall"><span className="pill">{address}</span><div>{key('M14 6L8 12L14 18')}{key('M10 6L16 12L10 18')}{key('M4 11L12 4L20 11V20H4Z')}{key('M8 8H20V20H8ZM4 16V4H16')}{key(LINES, true)}</div></div>
  return <div className="bar">{key('M6 6L18 18M18 6L6 18')}<span className="pill">{address}</span>{key(kind === 'inapp' ? DOTS : DOTS_UP, true)}</div>
}

function Phone({ kind, scene }: { kind: Browser; scene: Scene }) {
  const top = ['chrome', 'inapp', 'android', 'inapp-android'].includes(kind)
  return (
    <div className={top ? 'phone from-top' : 'phone'} aria-hidden="true">
      <div className="screen">
        <div className="mini"><Mark /><p>Cabelo, barba e <em>bigode.</em></p></div>
        <Bar kind={kind} tap={scene === 'bar'} />
        <AnimatePresence>
          {scene === 'menu' && (
            <motion.ul key="menu" className={`pop ${kind}`} initial={{ scale: 0.3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }} transition={{ type: 'spring', stiffness: 380, damping: 30 }}>
              {ITEM[kind] ? <><li><s /></li><li>{ITEM[kind]}<Tap /></li></> : <><li><Icon d={SHARE} />Compartilhar<Tap /></li><li><s /></li></>}
            </motion.ul>
          )}
          {scene === 'where' && (
            <motion.ul key="where" className={`pop ${kind}`} initial={{ x: 30, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }}>
              <li><s /></li><li>Tela inicial<Tap /></li>
            </motion.ul>
          )}
          {scene === 'confirm' && (
            <motion.div key="confirm" className="ask-install" initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.8, opacity: 0 }} transition={{ type: 'spring', stiffness: 380, damping: 30 }}>
              <div className="named"><img className="app" src="/icone.svg" alt="" /><span>Santos</span></div>
              <p className="confirm"><span>Cancelar</span><b>{kind === 'samsung' ? 'Adicionar' : 'Instalar'}<Tap /></b></p>
            </motion.div>
          )}
          {scene === 'share' && (
            <motion.div key="share" className="over" {...RISE}>
              <motion.ul initial={{ y: 60 }} animate={{ y: 0 }} transition={{ delay: 0.35, duration: 0.5 }}>
                <li><s /></li><li><s /></li><li>Adicionar à Tela de Início<Icon d={PLUS} /><Tap /></li><li><s /></li>
              </motion.ul>
            </motion.div>
          )}
          {scene === 'add' && (
            <motion.div key="add" className="over" {...RISE}>
              <p className="confirm"><span>Cancelar</span><b>Adicionar<Tap /></b></p>
              <div className="named"><img className="app" src="/icone.svg" alt="" /><span>Santos</span></div>
            </motion.div>
          )}
          {scene === 'home' && (
            <motion.div key="home" className="desk" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              {Array.from({ length: 8 }, (_, i) => i === 5
                ? <motion.div key={i} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 16, delay: 0.35 }}><img className="app" src="/icone.svg" alt="" />Santos</motion.div>
                : <div key={i}><span className="app off" /></div>)}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}

/** O navegador ofereceu a instalação: um toque resolve, sem passo a passo. */
const OneTap = ({ onClose }: { onClose: () => void }) => (
  <Dialog title="Atalho no celular" onClose={onClose}>
    <p className="lead">Marque o próximo horário com um toque.</p>
    <Phone kind="samsung" scene="home" />
    <button type="button" className="btn" onClick={() => void askInstall().finally(onClose)}>Pôr na tela inicial</button>
  </Dialog>
)

function Tutorial({ kind, choose, onClose }: { kind: Browser; choose?: ReactNode; onClose: () => void }) {
  const inapp = kind === 'inapp' || kind === 'inapp-android'
  const still = useReducedMotion()
  const steps = STEPS[kind]
  const [i, setI] = useState(0)
  // Passa sozinho, em volta. Quem toca num passo fica nele.
  const [auto, setAuto] = useState(true)
  const count = steps.length + (inapp ? 0 : 1)
  useEffect(() => {
    if (!auto || still) return
    const t = setTimeout(() => setI((i + 1) % count), i === steps.length ? 3200 : 2600)
    return () => clearTimeout(t)
  }, [i, auto, still, count, steps.length])
  return (
    <Dialog title={inapp ? 'Abra no navegador' : choose ? 'Atalho no celular' : kind === 'android' || kind === 'samsung' ? 'Atalho no Android' : 'Atalho no iPhone'} onClose={onClose}>
      <p className="lead">{inapp ? 'Daqui não dá para criar o atalho. São dois toques:' : 'Marque o próximo horário com um toque.'}</p>
      {choose}
      <Phone kind={kind} scene={steps[i]?.scene ?? 'home'} />
      <ol className="taps">
        {steps.map((s, n) => (
          <li key={n}><button type="button" aria-current={n === i ? 'step' : undefined} onClick={() => { setAuto(false); setI(n) }}><i>{n + 1}</i><span>{s.text}</span></button></li>
        ))}
      </ol>
      {HINT[kind] && <p className="quiet">{HINT[kind]}</p>}
      <form method="dialog"><button className="btn">Entendi</button></form>
    </Dialog>
  )
}

/** Aparece sozinho uma vez, no início, para quem está no celular. Volta quando o endereço traz ?atalho. */
export function Shortcut() {
  const { pathname, search } = useLocation()
  const go = useNavigate()
  const [kind] = useState(() => browserOf(navigator.userAgent))
  // No computador, dá para ver os dois caminhos.
  const [other, setOther] = useState<'safari27' | 'android'>('safari27')
  const ready = useSyncExternalStore(onInstallChange, installReady)
  const [auto, setAuto] = useState(false)
  const asked = new URLSearchParams(search).has('atalho')
  useEffect(() => {
    if (pathname !== '/' || asked || !kind || fromIcon() || wasShown()) return
    const t = setTimeout(() => { markShown(); setAuto(true) }, 1800)
    return () => clearTimeout(t)
  }, [pathname, asked, kind])
  if (!asked && !auto) return null
  const close = () => { markShown(); setAuto(false); if (asked) void go(pathname, { replace: true }) }
  if (ready) return <OneTap onClose={close} />
  if (kind) return <Tutorial kind={kind} onClose={close} />
  return <Tutorial key={other} kind={other} onClose={close} choose={<Toggle label="Celular" value={other} onChange={setOther} options={[{ value: 'safari27', label: 'iPhone' }, { value: 'android', label: 'Android' }]} />} />
}
