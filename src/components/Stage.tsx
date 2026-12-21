import { motion, useInView, useReducedMotion, useScroll, useTransform, type MotionValue } from 'motion/react'
import { useEffect, useRef, type ReactNode } from 'react'

/** Camada do poste 3D, atrás do texto de todas as telas. Se o aparelho não tiver WebGL, a página segue sem ele. */
export function Pole() {
  const ref = useRef<HTMLCanvasElement>(null)
  const still = useReducedMotion()
  useEffect(() => {
    let stop: (() => void) | undefined, gone = false
    void import('../lib/pole3d').then((m) => { if (!gone) stop = m.startPole(ref.current!, !!still) }).catch(() => {})
    return () => { gone = true; stop?.() }
  }, [still])
  return <canvas ref={ref} className="pole" aria-hidden="true" />
}

const EASE = [0.2, 0.8, 0.2, 1] as const

/** Título em linhas que sobem de trás de uma máscara. A última linha vai na letra de destaque. */
export function Title({ lines, as = 'h1', delay = 0.3 }: { lines: ReactNode[]; as?: 'h1' | 'h2'; delay?: number }) {
  const Tag = as
  // A máscara esconde as linhas do observador, então quem percebe a chegada na tela é o título inteiro.
  const ref = useRef<HTMLHeadingElement>(null)
  const seen = useInView(ref, { once: true, amount: 0.3 })
  const up = as === 'h1' || seen
  return (
    <Tag ref={ref} className="title">
      {lines.map((line, i) => (
        <span key={i} className="line">
          <motion.span className={i === lines.length - 1 ? 'accent' : undefined} initial={{ y: '145%' }} animate={{ y: up ? 0 : '145%' }} transition={{ duration: 0.9, ease: EASE, delay: delay + i * 0.08 }}>{line}</motion.span>
          {' '}
        </span>
      ))}
    </Tag>
  )
}

function Word({ children, progress, from, to }: { children: string; progress: MotionValue<number>; from: number; to: number }) {
  const opacity = useTransform(progress, [from, to], [0.16, 1])
  return <><motion.span style={{ opacity }}>{children}</motion.span>{' '}</>
}

/** Frase que acende palavra por palavra conforme a página rola. */
export function Statement({ children }: { children: string }) {
  const ref = useRef<HTMLParagraphElement>(null)
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 0.85', 'end 0.5'] })
  const words = children.split(' ')
  return <p ref={ref} className="statement">{words.map((w, i) => <Word key={i} progress={scrollYProgress} from={i / words.length} to={(i + 1.5) / words.length}>{w}</Word>)}</p>
}
