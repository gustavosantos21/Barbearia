import {
  CanvasTexture, CylinderGeometry, DirectionalLight, Group, LatheGeometry, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial,
  PerspectiveCamera, PlaneGeometry, PMREMGenerator, RepeatWrapping, Scene, SphereGeometry, SplineCurve, SRGBColorSpace, Vector2, WebGLRenderer,
} from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

function paint(size: number, draw: (c: CanvasRenderingContext2D) => void) {
  const el = document.createElement('canvas')
  el.width = el.height = size
  draw(el.getContext('2d')!)
  const texture = new CanvasTexture(el)
  texture.colorSpace = SRGBColorSpace
  return texture
}

/** Listras na diagonal que se emendam nas quatro bordas. */
const stripes = () => {
  const t = paint(512, (c) => {
    c.fillStyle = '#f7f4ec'; c.fillRect(0, 0, 512, 512)
    const band = (color: string, from: number, width: number) => {
      c.fillStyle = color
      for (let k = -1; k < 2; k++) {
        const y = from + k * 512
        c.beginPath(); c.moveTo(0, y); c.lineTo(512, y - 512); c.lineTo(512, y - 512 + width); c.lineTo(0, y + width); c.fill()
        c.beginPath(); c.moveTo(0, y + 512); c.lineTo(512, y); c.lineTo(512, y + width); c.lineTo(0, y + 512 + width); c.fill()
      }
    }
    band('#050505', 0, 170)
    band('#e08a00', 256, 170)
  })
  t.wrapS = t.wrapT = RepeatWrapping
  t.anisotropy = 8
  t.repeat.set(1, 1.15)
  return t
}

/**
 * Poste de barbeiro em 3D. Ele procura na página o elemento com data-pole mais perto do centro
 * da tela e se encaixa nele; quando a tela muda, viaja de um lugar para o outro.
 */
export function startPole(canvas: HTMLCanvasElement, still: boolean) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' })
  const scene = new Scene()
  const camera = new PerspectiveCamera(18, 1, 10, 20000)
  const room = new PMREMGenerator(renderer)
  scene.environment = room.fromScene(new RoomEnvironment(), 0.03).texture
  room.dispose()
  const key = new DirectionalLight('#fff3d8', 1.7)
  key.position.set(-1, 1.4, 2)
  scene.add(key)

  const gold = new MeshStandardMaterial({ color: '#e3a02a', metalness: 1, roughness: 0.17, envMapIntensity: 1.5 })
  const texture = stripes()
  const pole = new Group(), body = new Group()
  pole.add(body)
  const add = (geometry: ConstructorParameters<typeof Mesh>[0], material: ConstructorParameters<typeof Mesh>[1], y = 0) => {
    const mesh = new Mesh(geometry, material)
    mesh.position.y = y
    body.add(mesh)
    return mesh
  }
  add(new CylinderGeometry(0.128, 0.128, 0.56, 128, 1, true), new MeshStandardMaterial({ map: texture, roughness: 0.6, envMapIntensity: 0.5 }))
  add(new CylinderGeometry(0.143, 0.143, 0.56, 128, 1, true), new MeshPhysicalMaterial({
    color: '#000', transparent: true, opacity: 0.12, roughness: 0.03, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.6,
  }))
  const cap = [[0, 0.17], [0.05, 0.168], [0.095, 0.148], [0.122, 0.112], [0.13, 0.078], [0.13, 0.07], [0.16, 0.066], [0.17, 0.05], [0.17, 0.024], [0.158, 0.008], [0.143, 0], [0, 0]]
  const shape = new LatheGeometry(new SplineCurve(cap.map(([x, y]) => new Vector2(x, y)).reverse()).getPoints(90), 128)
  add(shape, gold, 0.272)
  add(shape, gold, -0.272).rotation.x = Math.PI
  const ball = new SphereGeometry(0.052, 48, 32)
  add(ball, gold, 0.478)
  add(ball, gold, -0.478)
  scene.add(pole)

  const shadow = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    map: paint(256, (c) => {
      const g = c.createRadialGradient(128, 128, 0, 128, 128, 128)
      g.addColorStop(0, 'rgba(0,0,0,.42)'); g.addColorStop(0.5, 'rgba(0,0,0,.14)'); g.addColorStop(1, 'rgba(0,0,0,0)')
      c.fillStyle = g; c.fillRect(0, 0, 256, 256)
    }),
  }))
  scene.add(shadow)

  let width = 0, height = 0
  const fit = () => {
    width = innerWidth; height = canvas.clientHeight
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    // Um ponto da cena equivale a um pixel da página no plano do poste.
    camera.position.z = height / 2 / Math.tan((camera.fov * Math.PI) / 360)
    camera.updateProjectionMatrix()
  }
  fit()

  interface Pose { x: number; y: number; size: number; tilt: number }
  let slot: Element | null = null, now: Pose = { x: 0, y: 0, size: 0, tilt: 0 }, gap: Pose = { ...now }
  let frame = 0, last = 0, spin = 0, scroll = scrollY, push = 0, clean = false
  const aim = { x: 0, y: 0, tx: 0, ty: 0 }

  const read = (el: Element): Pose => {
    const r = el.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, size: r.height, tilt: Number((el as HTMLElement).dataset.pole) || 0 }
  }
  const draw = (time: number) => {
    frame = requestAnimationFrame(draw)
    const dt = Math.min(0.05, (time - (last || time)) / 1000)
    last = time
    let best: Element | null = null, near = Infinity
    for (const el of document.querySelectorAll('[data-pole]')) {
      const p = read(el), d = Math.abs(p.y - height / 2) - p.size / 2
      if (d < near) { near = d; best = el }
    }
    if (!best || near > height * 0.62) {
      if (!clean) { renderer.clear(); clean = true }
      slot = null; now.size = 0
      return
    }
    clean = false
    const goal = read(best)
    if (best !== slot) {
      if (!now.size) now = { x: goal.x + 60, y: goal.y + height * 0.35, size: goal.size * 0.55, tilt: goal.tilt + 50 }
      gap = { x: now.x - goal.x, y: now.y - goal.y, size: now.size - goal.size, tilt: now.tilt - goal.tilt }
      if (slot) push = 1
      slot = best
    }
    const fade = still ? 0 : Math.exp(-dt * 4.6)
    for (const k of ['x', 'y', 'size', 'tilt'] as const) { gap[k] *= fade; now[k] = goal[k] + gap[k] }
    const moved = scrollY - scroll
    scroll = scrollY
    push = Math.min(2.4, push * Math.exp(-dt * 2.2) + Math.abs(moved) * 0.004)
    if (!still) spin += dt * (0.16 + push * 0.9)
    aim.x += (aim.tx - aim.x) * (1 - Math.exp(-dt * 5)); aim.y += (aim.ty - aim.y) * (1 - Math.exp(-dt * 5))
    texture.offset.set(0, -spin)
    const bob = still ? 0 : Math.sin(time / 1300) * now.size * 0.014
    pole.position.set(now.x - width / 2, height / 2 - now.y + bob, 0)
    pole.scale.setScalar(now.size)
    pole.rotation.set(0.16 + aim.y * 0.14, aim.x * 0.3, (-now.tilt * Math.PI) / 180 - aim.x * 0.04)
    shadow.visible = !(slot as HTMLElement).hasAttribute('data-flat')
    shadow.position.set(now.x - width / 2 + now.size * 0.02, height / 2 - now.y - now.size * 0.6, -now.size * 0.3)
    shadow.scale.set(now.size * (0.78 - bob / now.size), now.size * 0.13, 1)
    renderer.render(scene, camera)
  }
  const point = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    aim.tx = (e.clientX / width) * 2 - 1; aim.ty = (e.clientY / height) * 2 - 1
  }
  const doze = () => { cancelAnimationFrame(frame); last = 0; if (!document.hidden) frame = requestAnimationFrame(draw) }
  addEventListener('resize', fit); addEventListener('pointermove', point); document.addEventListener('visibilitychange', doze)
  frame = requestAnimationFrame(draw)
  return () => {
    cancelAnimationFrame(frame)
    removeEventListener('resize', fit); removeEventListener('pointermove', point); document.removeEventListener('visibilitychange', doze)
    renderer.dispose()
  }
}
