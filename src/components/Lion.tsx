import { useEffect, useRef } from 'react'
import { useReducedMotion } from 'motion/react'
import file from '../assets/leao.bin?url'

export interface Groom { corte?: boolean; barba?: boolean; bigode?: boolean }

/**
 * O leão é o painel ripado da barbearia aceso por trás: cada ripa abre conforme a luz naquele ponto.
 * leao.bin tem um byte por ponto: 2 bits de região (rosto, juba, barba, bigode) e 6 bits de luz.
 */
const COLS = 260, ROWS = 232, W = 1040, H = 1160
const [FACE, MANE, BEARD, MOUSTACHE] = [0, 1, 2, 3]

let pending: Promise<Uint8Array> | undefined
const load = () => (pending ??= fetch(file).then((r) => r.arrayBuffer()).then((b) => new Uint8Array(b)))

/** Quanto o ponto está longe do rosto: 1 é o contorno dele. O corte apara a juba por essa medida. */
const reach = new Float32Array(COLS * ROWS)
{
  const angle = [0, 0.5, 1, 1.5, 2, 2.4, 2.8, Math.PI], radius = [205, 215, 212, 200, 205, 232, 262, 278]
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const x = Math.abs(c * 4 + 2 - 520), y = (r * 5 + 2.5 - 520) / 1.12
    const a = Math.atan2(x, -y)
    const i = Math.min(angle.findIndex((v, n) => n > 0 && a <= v) - 1 >>> 0, 6)
    const t = (a - angle[i]) / (angle[i + 1] - angle[i])
    reach[r * COLS + c] = Math.hypot(x, y) / (radius[i] + (radius[i + 1] - radius[i]) * t)
  }
}

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
const ease = (v: number) => { const t = clamp(v); return t * t * (3 - 2 * t) }
const DIM = [92, 58, 12], GOLD = [240, 170, 28], SHINE = [255, 232, 170]
const mix = (a: number[], b: number[], t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t))
/** Do bronze apagado ao dourado e ao brilho, em 65 degraus prontos. */
const RAMP = Array.from({ length: 65 }, (_, i) => {
  const t = i / 64
  return `rgb(${t < 0.7 ? mix(DIM, GOLD, t / 0.7) : mix(GOLD, SHINE, (t - 0.7) / 0.3)})`
})

export function Lion({ groom = {}, className, title, view = [0, 0, W, H], pitch = 5, progress, cheer = false }: {
  groom?: Groom; className?: string; title?: string
  /** Recorte do desenho que preenche o quadro: x, y, largura e altura, de um total de 1040 por 1160. */
  view?: [number, number, number, number]
  /** Distância entre as ripas, em pixels. */
  pitch?: number
  /** De 0 a 1: acende as ripas da esquerda para a direita. */
  progress?: number
  cheer?: boolean
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const still = useReducedMotion()
  const goal = useRef({ corte: 0, barba: 0, bigode: 0, progress: 1 })
  const wake = useRef(() => {})
  goal.current = { corte: +!!groom.corte, barba: +!!groom.barba, bigode: +!!groom.bigode, progress: progress ?? 1 }
  useEffect(() => { wake.current() }, [groom.corte, groom.barba, groom.bigode, progress])

  useEffect(() => {
    const el = canvas.current!, ctx = el.getContext('2d')!
    let data: Uint8Array | undefined, frame = 0, timer = 0, width = 0, height = 0, visible = true, alive = true
    let start = 0, last = 0
    const now = { ...goal.current }
    if (progress !== undefined && !still) now.progress = 0
    let sweep = -1 // início da passada de luz

    const draw = (time: number) => {
      frame = 0
      if (!data || !alive || !width) return
      start ||= time
      const age = still ? 9 : (time - start) / 1000
      const step = Math.min(0.05, (time - (last || time)) / 1000)
      last = time
      let moving = age < 1.9
      for (const key of ['corte', 'barba', 'bigode', 'progress'] as const) {
        const d = goal.current[key] - now[key]
        if (!d) continue
        now[key] = still || Math.abs(d) <= step * 1.5 ? goal.current[key] : now[key] + Math.sign(d) * step * 1.5
        moving = true
      }
      const pass = sweep < 0 ? 9 : (time - sweep) / 1000
      if (pass < 2) moving = true; else sweep = -1
      const blink = pass > 1.1 && pass < 1.32 ? Math.sin(((pass - 1.1) / 0.22) * Math.PI) : 0

      ctx.clearRect(0, 0, width, height)
      const [vx, vy, vw, vh] = view
      const scale = Math.max(width / vw, height / vh)
      const left = vx + (vw - width / scale) / 2, top = vy + (vh - height / scale) / 2
      const count = Math.ceil(width / pitch)
      const picked = goal.current.corte || goal.current.barba || goal.current.bigode
      const first = Math.max(0, Math.floor(top / 5)), end = Math.min(ROWS, Math.ceil((top + height / scale) / 5))
      const span = Math.max(1, Math.round(pitch / scale / 4))
      for (let i = 0; i < count; i++) {
        const cx = (i + 0.5) * pitch, at = cx / width
        const col = Math.round((left + cx / scale) / 4 - span / 2)
        ctx.fillStyle = '#16130d'
        ctx.fillRect(cx - 0.5, 0, 1, height)
        if (col < 0 || col + span > COLS) continue
        // A abertura parte do meio do rosto para as pontas da juba.
        const open = ease((age - 0.1 - Math.abs(left + cx / scale - 520) / 620) / 0.8)
        if (!open) continue
        const wave = (v: number) => ease(v * 1.5 - at * 0.5)
        const cut = wave(now.corte), beard = wave(now.barba), tache = wave(now.bigode)
        const lit = progress === undefined ? 1 : ease((now.progress - at) * 12 + 0.5)
        const glow = pass < 2 ? Math.exp(-(((at - (pass / 1.5) * 1.5 + 0.2) / 0.13) ** 2)) : 0

        let region = -1, tones: number[] = [], from = first
        const flush = (r: number) => {
          if (tones.length > 1) {
            const on = region === MANE ? cut : region === BEARD ? beard : region === MOUSTACHE ? tache : 0
            const base = region === FACE ? 0.74 : picked ? (region === MOUSTACHE ? 0.6 : 0.42) + on * (region === MOUSTACHE ? 0.28 : 0.38) : region === MOUSTACHE ? 0.74 : 0.56
            const color = RAMP[Math.round(clamp((base + glow * 0.4 + (cheer ? 0.12 : 0)) * (0.3 + 0.7 * lit)) * 64)]
            ctx.fillStyle = color
            ctx.beginPath()
            const tip = tones.length - 1
            const y = (n: number) => ((from + n + (n === 0 ? 0 : n === tip ? 1 : 0.5)) * 5 - top) * scale
            for (let n = 0; n < tones.length; n++) ctx.lineTo(cx - tones[n], y(n))
            for (let n = tip; n >= 0; n--) ctx.lineTo(cx + tones[n], y(n))
            ctx.fill()
          }
          tones = []; from = r
        }
        for (let r = first; r < end; r++) {
          let light = 0
          for (let s = 0; s < span; s++) light += data[r * COLS + col + s] & 63
          light /= span * 63
          const spot = r * COLS + col + (span >> 1), where = data[spot] >> 6
          if (where === MANE && cut) light *= 1 - cut * ease((reach[spot] - 1.5) / 0.03)
          if (where === MANE) light *= 1 + 0.35 * cut
          if (where === BEARD) light *= (1 + 0.5 * beard) * (1 - beard * ease((r - 178) / 1.5))
          if (where === MOUSTACHE) light *= 1 + 0.15 * tache
          if (blink && r > 82 && r < 92 && where === FACE && Math.abs(Math.abs(col * 4 - 520) - 97) < 46) light *= 1 - blink
          const half = clamp(light * (1 + glow * 0.35)) * pitch * 0.46 * open
          if (half < 0.16) { if (region !== -1) flush(r + 1); region = -1; from = r + 1; continue }
          if (where !== region) {
            if (region !== -1) { tones.push(half); flush(r) }
            region = where
          }
          tones.push(half)
        }
        flush(end)
      }
      if (moving && visible) frame = requestAnimationFrame(draw)
      else last = 0
    }
    const run = () => { if (!frame && alive) frame = requestAnimationFrame(draw) }
    wake.current = run
    const size = new ResizeObserver(() => {
      const ratio = Math.min(devicePixelRatio, 3)
      width = el.clientWidth; height = el.clientHeight
      el.width = Math.round(width * ratio); el.height = Math.round(height * ratio)
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      cancelAnimationFrame(frame); draw(performance.now())
    })
    size.observe(el)
    const sight = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) run() })
    sight.observe(el)
    if (!still) {
      const shine = () => { if (visible && !document.hidden) { sweep = performance.now(); run() } }
      timer = window.setInterval(shine, cheer ? 3200 : 6500)
      if (cheer) setTimeout(shine, 900)
    }
    void load().then((d) => { data = d; run() })
    return () => { alive = false; cancelAnimationFrame(frame); clearInterval(timer); size.disconnect(); sight.disconnect() }
  }, [still, pitch, cheer, view.join()])

  return <canvas ref={canvas} className={className} role={title ? 'img' : undefined} aria-label={title} aria-hidden={!title} />
}
