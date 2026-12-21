import { AnimatePresence, motion, MotionConfig } from 'motion/react'
import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { Link, Navigate, Route, Routes, useLocation } from 'react-router'
import { Loading } from './components/ui'
import { UserProvider, useUser } from './lib/state'
import { Account } from './pages/Account'
import { Book } from './pages/Book'
import { Home } from './pages/Home'
import { NewPassword, Privacy, Setup, SignIn, SignUp } from './pages/Access'

const Panel = lazy(() => import('./pages/Panel'))

function Private({ children }: { children: ReactNode }) {
  const { user, ready } = useUser()
  const location = useLocation()
  if (!ready) return <Loading />
  return user ? children : <Navigate to="/entrar" replace state={{ back: location.pathname }} />
}

function Header() {
  const { user } = useUser()
  const { pathname } = useLocation()
  return (
    <header className={`top ${pathname === '/' ? 'on-gold' : ''}`}>
      <Link to="/" className="brand">Barbearia Santos</Link>
      <nav>
        {user && user.role !== 'client' && <Link to="/painel">Painel</Link>}
        <Link to={user ? '/conta' : '/entrar'}>{user ? user.name.split(' ')[0] : 'Entrar'}</Link>
      </nav>
    </header>
  )
}

export function App() {
  const location = useLocation()
  useEffect(() => { scrollTo(0, 0) }, [location.pathname])
  return (
    <MotionConfig reducedMotion="user">
      <UserProvider>
        <Header />
        <AnimatePresence mode="wait" initial={false}>
          <motion.main
            key={location.pathname.split('/')[1]}
            initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.2 }}
          >
            <Suspense fallback={<Loading />}>
              <Routes location={location}>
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
          </motion.main>
        </AnimatePresence>
      </UserProvider>
    </MotionConfig>
  )
}
