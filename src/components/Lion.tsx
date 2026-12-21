import { motion, useReducedMotion } from 'motion/react'
import { useId } from 'react'

export interface Groom { corte?: boolean; barba?: boolean; bigode?: boolean }

const ring = (n: number, offset = 0) => Array.from({ length: n }, (_, i) => offset + (360 / n) * i)

/** Mecha que nasce na origem e aponta para cima, com a ponta jogada para o lado. */
const lock = (width: number, length: number, sweep: number) =>
  `M${-width} 0C${-width * 1.25} ${-length * 0.45} ${-width * 0.5 + sweep * 0.3} ${-length * 0.8} ${sweep} ${-length}` +
  `C${width * 0.9 + sweep * 0.4} ${-length * 0.72} ${width * 1.35} ${-length * 0.4} ${width} 0Z`

const BACK = ring(20).map((angle, i) => ({ angle, d: lock(30, i % 2 ? 176 : 192, angle < 180 ? 14 : -14) }))
const FRONT = ring(18, 10).map((angle, i) => ({ angle, d: lock(27, i % 2 ? 142 : 152, angle < 180 ? 10 : -10) }))
const BEARD = [-34, 34, -18, 18, 0].map((x) => ({ x, d: lock(21, 122 - Math.abs(x) * 0.9, x * 0.25) }))

const FACE = 'M200 92C250 92 284 126 287 172C289 208 272 230 262 258C252 290 230 312 200 312C170 312 148 290 138 258C128 230 111 208 113 172C116 126 150 92 200 92Z'

const MOUSTACHE = {
  solto: 'M202 262C184 252 160 256 148 274C140 288 138 304 132 318C150 312 166 300 176 292C186 284 194 280 202 276Z',
  feito: 'M202 260C182 250 162 256 148 268C136 278 120 276 116 260C108 282 126 296 148 292C166 288 184 284 202 274Z',
}

/**
 * O leão da barbearia. Ele recebe os serviços escolhidos: a juba encurta com o corte,
 * a barba é aparada e o bigode ganha as pontas. As cores vêm de --mane, --mane-2 e --face.
 */
export function Lion({ groom = {}, cheer = 0, className, title }: {
  groom?: Groom; cheer?: number; className?: string; title?: string
}) {
  const still = useReducedMotion()
  const id = useId()
  const spring = still ? { duration: 0 } : ({ type: 'spring', stiffness: 170, damping: 15 } as const)
  const mane = (list: typeof BACK, fill: string, cut: number) =>
    list.map(({ angle, d }, i) => (
      <g key={angle} transform={`translate(200 196) rotate(${angle})`}>
        <motion.path
          d={d} fill={fill}
          initial={still ? false : { scaleY: 0.35 }}
          animate={{ scaleY: groom.corte ? cut : 1 }}
          style={{ originX: 0.5, originY: 1 }}
          transition={{ ...spring, delay: still ? 0 : i * 0.014 }}
        />
      </g>
    ))
  const mirrored = (node: React.ReactNode) => (
    <>
      {node}
      <g transform="matrix(-1 0 0 1 400 0)">{node}</g>
    </>
  )
  return (
    <svg viewBox="0 0 400 430" className={className} role={title ? 'img' : undefined} aria-label={title} aria-hidden={!title}>
      <defs>
        <clipPath id={id}><path d={FACE} /></clipPath>
      </defs>
      <motion.g
        key={cheer}
        animate={still || !cheer ? undefined : { scale: [1, 1.07, 0.98, 1], rotate: [0, -2.5, 2, 0] }}
        transition={{ duration: 0.7 }}
        style={{ originX: 0.5, originY: 0.5 }}
      >
        <motion.g
          animate={still ? undefined : { rotate: [-0.9, 0.9] }}
          transition={{ duration: 3.4, repeat: Infinity, repeatType: 'mirror', ease: 'easeInOut' }}
          style={{ originX: 0.5, originY: 0.46 }}
        >
          {mane(BACK, 'var(--mane)', 0.72)}
          {mane(FRONT, 'var(--mane-2)', 0.8)}
        </motion.g>

        {mirrored(<>
          <circle cx="124" cy="112" r="31" fill="var(--face)" />
          <circle cx="126" cy="115" r="17" fill="var(--mane)" />
        </>)}

        {BEARD.map(({ x, d }, i) => (
          <g key={x} transform={`translate(${200 + x} 282) rotate(180)`}>
            <motion.path
              d={d} fill={i === 4 ? 'var(--mane-2)' : 'var(--mane)'}
              animate={{ scaleY: groom.barba ? 0.6 : 1, scaleX: groom.barba ? 1.08 : 1 }}
              style={{ originX: 0.5, originY: 1 }}
              transition={{ ...spring, delay: still ? 0 : i * 0.04 }}
            />
          </g>
        ))}

        <path d={FACE} fill="var(--face)" />
        <g clipPath={`url(#${id})`}>
          <path d="M200 92H320V330H200Z" fill="var(--shade)" />
          <path d="M176 92L168 150L176 232H224L232 150L224 92Z" fill="var(--light)" />
          <path d="M190 92L200 138L210 92ZM160 92L178 126L182 92ZM240 92L222 126L218 92Z" fill="var(--mane-2)" />
        </g>

        {mirrored(<>
          <path d="M118 158C136 146 162 154 182 178L178 188C160 172 140 168 122 174Z" fill="var(--ink)" />
          <path d="M136 190C146 178 168 178 180 198C166 206 146 206 136 190Z" fill="var(--eye)" />
          <motion.g
            animate={still ? undefined : { scaleY: [1, 1, 0.08, 1] }}
            transition={{ duration: 4.6, times: [0, 0.94, 0.97, 1], repeat: Infinity }}
            style={{ originX: 0.5, originY: 0.5 }}
          >
            <circle cx="161" cy="192" r="8.5" fill="var(--ink)" />
          </motion.g>
        </>)}

        <path d="M150 268C150 246 176 238 200 244C224 238 250 246 250 268C250 290 228 298 200 294C172 298 150 290 150 268Z" fill="var(--light)" />
        <path d="M184 288Q200 300 216 288" fill="none" stroke="var(--ink)" strokeWidth="5" strokeLinecap="round" />
        <path d="M168 226C178 216 222 216 232 226C230 242 214 256 200 260C186 256 170 242 168 226Z" fill="var(--ink)" />
        {mirrored(
          <motion.path
            fill="var(--mane)" initial={false}
            animate={{ d: groom.bigode ? MOUSTACHE.feito : MOUSTACHE.solto }}
            transition={spring}
          />,
        )}
      </motion.g>
    </svg>
  )
}
