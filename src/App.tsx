import { AnimatePresence, motion, MotionConfig } from 'motion/react'
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, Navigate, Route, Routes, useLocation } from 'react-router'
import { Mark } from './components/Mark'
import { Shortcut } from './components/Shortcut'
import { Pole } from './components/Stage'
import { Loading } from './components/ui'
import { UserProvider, useShop, useUser } from './lib/state'
import { wipe } from './lib/wipe'
import { Account } from './pages/Account'
import { Book } from './pages/Book'
import { Home } from './pages/Home'
import { Keys } from './pages/Keys'
import { NewPassword, Privacy, Setup, SignIn, SignUp } from './pages/Access'

const Panel = lazy(() => import('./pages/Panel'))

function Private({ children }: { children: ReactNode }) {
  const { user, ready } = useUser()
  const location = useLocation()
  if (!ready) return <Loading />
  return user ? children : <Navigate to="/entrar" replace state={{ back: location.pathname }} />
}

const SLOW = { duration: 0.75, ease: [0.76, 0, 0.24, 1] } as const

function Header({ path }: { path: string }) {
  const { user } = useUser()
  const [open, setOpen] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (open) dialog.current?.showModal() }, [open])
  useEffect(() => { setOpen(false); dialog.current?.close() }, [path])
  const links = [
    ['/', 'Início'], ['/agendar', 'Agendar'], user ? ['/conta', 'Minha conta'] : ['/entrar', 'Entrar'],
    ...(!user ? [['/criar-conta', 'Criar conta']] : user.role !== 'client' ? [['/painel', 'Painel']] : []),
  ]
  return (
    <header className="top">
      <Link to="/" className="brand"><Mark />Barbearia Santos</Link>
      <button type="button" className="menu-button" aria-haspopup="dialog" onClick={() => setOpen(true)}>Menu<i /></button>
      <dialog ref={dialog} className="menu-screen" aria-label="Menu" onCancel={(e) => { e.preventDefault(); setOpen(false) }}>
        <AnimatePresence onExitComplete={() => dialog.current?.close()}>
          {open && (
            <motion.div initial={{ clipPath: 'inset(0 0 100% 0)' }} animate={{ clipPath: 'inset(0 0 0% 0)' }} exit={{ clipPath: 'inset(0 0 100% 0)' }} transition={SLOW}>
              <div className="top"><span className="brand"><Mark />Barbearia Santos</span><button type="button" className="menu-button" onClick={() => setOpen(false)}>Fechar</button></div>
              <nav>
                {links.map(([to, name], i) => (
                  <Link key={to} to={to} aria-current={path === to ? 'page' : undefined} onClick={() => { if (path === to) setOpen(false) }}>
                    <motion.span initial={{ y: '110%' }} animate={{ y: 0 }} transition={{ duration: 0.7, ease: [0.2, 0.8, 0.2, 1], delay: 0.25 + i * 0.06 }}>{name}</motion.span>
                  </Link>
                ))}
              </nav>
              <p>Rua Joaquim Nabuco, 865, São Cristóvão, São José dos Pinhais</p>
            </motion.div>
          )}
        </AnimatePresence>
      </dialog>
    </header>
  )
}

const root = (path: string) => path.split('/')[1]

export function App() {
  const location = useLocation()
  // A tela mostrada só troca dentro da transição, para a antiga e a nova aparecerem juntas.
  const [shown, setShown] = useState(location)
  const { data: shop, reload } = useShop()
  useEffect(() => {
    if (location === shown) return
    if (root(location.pathname) === root(shown.pathname)) return setShown(location)
    wipe(() => { setShown(location); scrollTo(0, 0) }, location.pathname === '/')
  }, [location])
  if (shop && shop.keys !== 'ok') return <main><Keys lost={shop.keys === 'lost'} onCheck={reload} /></main>
  return (
    <MotionConfig reducedMotion="user">
      <UserProvider>
        <Pole />
        <Header path={shown.pathname} />
        <main>
          <Suspense fallback={<Loading />}>
            <Routes location={shown}>
              <Route path="/" element={<Home />} />
              <Route path="/agendar" element={<Book />} />
              <Route path="/entrar" element={<SignIn />} />
              <Route path="/criar-conta" element={<SignUp />} />
              <Route path="/senha" element={<NewPassword />} />
              <Route path="/primeiro-acesso" element={<Setup />} />
              <Route path="/privacidade" element={<Privacy />} />
              <Route path="/conta" element={<Private><Account /></Private>} />
              <Route path="/painel/*" element={<Private><Panel /></Private>} />
              <Route path="*" element={<section className="page narrow"><h1>Página não encontrada</h1><Link className="btn" to="/">Voltar ao início</Link></section>} />
            </Routes>
          </Suspense>
        </main>
        <Shortcut />
      </UserProvider>
    </MotionConfig>
  )
}
