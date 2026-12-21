import { motion } from 'motion/react'
import { useEffect, useRef } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router'
import type { Shop } from '../lib/api'
import { useLoad, useUser } from '../lib/state'
import { Agenda } from './panel/Agenda'
import { Audit } from './panel/Audit'
import { Backup } from './panel/Backup'
import { Clients } from './panel/Clients'
import { Plans } from './panel/Plans'
import { Report } from './panel/Report'
import { Services } from './panel/Services'
import { Team } from './panel/Team'

const OWNER = [
  ['', 'Agenda'], ['clientes', 'Clientes'], ['assinaturas', 'Assinaturas'], ['fechamento', 'Fechamento'],
  ['equipe', 'Equipe'], ['servicos', 'Serviços'], ['auditoria', 'Auditoria'], ['copia', 'Cópia'],
]
const BARBER = [['', 'Agenda'], ['fechamento', 'Meu fechamento'], ['equipe', 'Meus horários']]

export default function Panel() {
  const { user } = useUser()
  const { pathname } = useLocation()
  const tabs = useRef<HTMLElement>(null)
  // No celular as abas rolam para o lado: deixa a aberta à vista.
  useEffect(() => { tabs.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }) }, [pathname])
  const { data } = useLoad<{ services: { provisional: number }[] }>(user?.role === 'admin' ? '/admin/services' : null, [pathname])
  const { data: shop } = useLoad<Shop>(user?.role === 'admin' ? '/public' : null, [pathname])
  const copy = useLoad<{ due: boolean }>(user?.role === 'admin' ? '/admin/backup' : null)
  if (!user || user.role === 'client') return <Navigate to="/conta" replace />
  const admin = user.role === 'admin'
  const here = pathname.split('/')[2] ?? ''
  return (
    <section className="page panel">
      <nav ref={tabs} className="tabs" aria-label="Painel">
        {(admin ? OWNER : BARBER).map(([path, name]) => (
          <NavLink key={path} to={path ? `/painel/${path}` : '/painel'} end={!path}>
            {here === path && <motion.i layoutId="tab" transition={{ type: 'spring', stiffness: 400, damping: 34 }} />}
            <span>{name}</span>
          </NavLink>
        ))}
      </nav>
      {admin && here !== 'servicos' && data?.services.some((s) => s.provisional) && (
        <p className="verdict bad" style={{ marginBottom: '1.6rem' }}>{shop?.open === false ? 'Os clientes ainda não conseguem agendar, porque os preços são fictícios.' : 'O site está com preços fictícios.'} <Link to="/painel/servicos">Pôr os valores reais</Link></p>
      )}
      {admin && here !== 'equipe' && shop && !shop.barbers.length && (
        <p className="verdict bad" style={{ marginBottom: '1.6rem' }}>Ainda não há barbeiro para receber horários. <Link to="/painel/equipe">Incluir barbeiro</Link></p>
      )}
      {admin && here !== 'copia' && copy.data?.due && (
        <p className="verdict bad" style={{ marginBottom: '1.6rem' }}>Falta a cópia de segurança desta semana. <Link to="/painel/copia">Baixar cópia</Link></p>
      )}
      <Routes>
        <Route index element={<Agenda />} />
        <Route path="fechamento" element={<Report />} />
        <Route path="equipe" element={<Team />} />
        {admin && <>
          <Route path="auditoria" element={<Audit />} />
          <Route path="copia" element={<Backup onDone={copy.reload} />} />
          <Route path="servicos" element={<Services />} />
          <Route path="clientes" element={<Clients />} />
          <Route path="assinaturas" element={<Plans />} />
        </>}
        <Route path="*" element={<Navigate to="/painel" replace />} />
      </Routes>
    </section>
  )
}
