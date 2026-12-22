// Monta uma barbearia inventada, com seis semanas de movimento até agora, para mostrar o site a alguém.
// Cada marcação, encerramento e pagamento passa pela API de verdade, com o relógio adiantado passo a
// passo. Por isso o fechamento bate e a auditoria confere. Nada daqui vai para o site publicado.
import { pbkdf2Sync, randomBytes } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const DAY = 864e5
const MIN = 6e4
const real = Date.now()
let clock = real
const RealDate = Date
globalThis.Date = class extends RealDate {
  constructor(...a) { a.length ? super(...a) : super(clock) }
  static now() { return clock }
}

/** Sorteio com semente: a demonstração sai parecida toda vez. */
let seed = 865
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 }
const pick = (list) => list[Math.floor(rnd() * list.length)]
const between = (a, b) => a + Math.floor(rnd() * (b - a + 1))

/** O mínimo do D1 que a API usa, em cima do SQLite do próprio Node. */
function d1(db) {
  const prepare = (sql) => {
    const make = (args) => {
      const values = args.map((v) => (typeof v === 'boolean' ? Number(v) : v))
      const all = () => {
        const s = db.prepare(sql)
        return /\?\d/.test(sql) ? s.all(Object.fromEntries(values.map((v, i) => [`?${i + 1}`, v]).filter(([k]) => new RegExp(`\\${k}(?!\\d)`).test(sql)))) : s.all(...values)
      }
      return {
        bind: (...more) => make(more), rows: all,
        all: async () => ({ results: all() }), run: async () => ({ results: all() }), first: async () => all()[0] ?? null,
      }
    }
    return make([])
  }
  return {
    prepare,
    async batch(list) {
      db.exec('BEGIN')
      try {
        const out = list.map((s) => ({ results: s.rows() }))
        db.exec('COMMIT')
        return out
      } catch (e) { db.exec('ROLLBACK'); throw e }
    },
  }
}

const FIRST = ['João', 'Pedro', 'Lucas', 'Mateus', 'Felipe', 'Bruno', 'Thiago', 'Rodrigo', 'Eduardo', 'Vinícius', 'Leonardo', 'Marcelo', 'André', 'Caio', 'Henrique', 'Renato', 'Fábio', 'Igor', 'Murilo', 'Otávio', 'Samuel', 'Wesley', 'Danilo', 'Alan', 'Jonas', 'Davi', 'Hugo', 'Elias', 'Nathan', 'Sérgio', 'Yuri', 'Arthur', 'Breno', 'Cauê', 'Denis', 'Enzo']
const LAST = ['Almeida', 'Barbosa', 'Cardoso', 'Dias', 'Esteves', 'Ferreira', 'Gonçalves', 'Hoffmann', 'Kowalski', 'Lima', 'Moreira', 'Nunes', 'Oliveira', 'Pereira', 'Ribeiro', 'Souza', 'Teixeira', 'Vieira']
const GUESTS = ['Seu Antônio', 'Zé Carlos', 'Paulinho', 'Marquinhos', 'Beto', 'Juninho', 'Seu Osvaldo', 'Gui', 'Rafa', 'Nando', 'Dudu', 'Carlinhos']

function fakeCpf(n) {
  const d = [...String(100200300 + n * 1377)].map(Number)
  for (const size of [9, 10]) d.push(((d.slice(0, size).reduce((t, x, i) => t + x * (size + 1 - i), 0) * 10) % 11) % 10)
  return d.join('')
}

/** As contas de teste que a pessoa já tem continuam valendo aqui, com as mesmas senhas. */
function accounts(data) {
  const extra = join(data, 'contas-da-demonstracao.txt')
  const text = [join(data, 'contas-de-teste.txt'), extra].map((f) => (existsSync(f) ? readFileSync(f, 'utf8') : '')).join('\n')
  const missing = []
  const list = [['dono@teste.com', 'Dono (administrador, altera tudo)'], ['barbeiro@teste.com', 'Barbeiro'], ['cliente@teste.com', 'Cliente']].map(([email, who]) => {
    const known = text.split(email)[1]?.match(/Senha:\s*(\S+)/)?.[1]
    const password = known ?? `Santos-${randomBytes(6).toString('hex')}`
    if (!known) missing.push(`\r\n${who}\r\n  E-mail: ${email}\r\n  Senha:  ${password}\r\n`)
    return { email, password }
  })
  if (missing.length) writeFileSync(extra, `Contas que só valem na demonstração.\r\n${missing.join('')}`, { mode: 0o600 })
  return list
}

export async function demonstrate({ bank, data, keys }) {
  const folder = join(bank, 'v3', 'd1', 'miniflare-D1DatabaseObject')
  const files = readdirSync(folder).filter((f) => f.endsWith('.sqlite') && f !== 'metadata.sqlite')
  if (files.length !== 1) throw new Error('Não achei o banco da demonstração.')
  const db = new DatabaseSync(join(folder, files[0]))
  db.exec('PRAGMA synchronous = OFF')
  const { default: worker } = await import('../worker/index.ts')
  const { coveredServices } = await import('../worker/plans.ts')
  const { localDate, nextDate, startOfDay, weekday } = await import('../worker/time.ts')
  const env = { ...Object.fromEntries([...keys.matchAll(/^(ENCRYPTION_KEYS|HASH_KEY|SETUP_TOKEN)="(.*)"/gm)].map((m) => [m[1], m[2]])), DB: d1(db) }

  let ips = 0
  const secrets = new Map()
  const secret = (email, password) => {
    // Os inventados não têm senha que alguém possa digitar, o que também poupa a conta demorada.
    if (!secrets.has(email)) secrets.set(email, !password ? randomBytes(32).toString('base64') : pbkdf2Sync(password, `barbearia-santos:${email}`, 600_000, 32, 'sha256').toString('base64'))
    return secrets.get(email)
  }
  /** Alguém usando o site. A sessão vale 30 dias, então entra de novo quando fica velha. */
  class Person {
    cookie = ''; since = 0; ip = `10.0.0.${++ips}`
    constructor(email, password) { this.email = email; this.password = password }
    async raw(method, path, body) {
      const waits = []
      const res = await worker.fetch(new Request(`http://localhost/api${path}`, {
        method, headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: this.cookie, 'cf-connecting-ip': this.ip }, body: body && JSON.stringify(body),
      }), env, { waitUntil: (p) => waits.push(p), passThroughOnException() {} })
      await Promise.all(waits)
      const set = res.headers.get('set-cookie')
      if (set) { this.cookie = set.split(';')[0]; this.since = clock }
      const answer = await res.json()
      if (!res.ok) throw Object.assign(new Error(`${method} ${path}: ${answer.error}`), { status: res.status })
      return answer
    }
    async call(method, path, body) {
      if (clock - this.since > 20 * DAY) await this.raw('POST', '/login', { email: this.email, password: secret(this.email, this.password) })
      return this.raw(method, path, body)
    }
  }

  const today = localDate(real)
  const dayAt = (date, minutes) => startOfDay(date) + minutes * MIN
  const shift = (n) => localDate(startOfDay(today) + n * DAY + 12 * 36e5)
  const [ownerLogin, barberLogin, clientLogin] = accounts(data)

  // ---------- A casa ----------
  clock = dayAt(shift(-62), 600)
  const owner = new Person(ownerLogin.email, ownerLogin.password)
  await owner.raw('POST', '/setup', { token: env.SETUP_TOKEN, name: 'Dono de Teste', email: owner.email, phone: '41900000001', password: secret(owner.email, owner.password) })
  for (const s of (await owner.call('GET', '/admin/services')).services) await owner.call('PUT', `/admin/services/${s.id}`, { ...s, active: true })
  const barbers = []
  for (const [i, name] of ['Rafael', 'Diego', 'Lucas'].entries()) {
    const person = i ? new Person(`${name.toLowerCase()}@example.com`) : new Person(barberLogin.email, barberLogin.password)
    const { id, link } = await owner.call('POST', '/admin/barbers', { name, email: person.email })
    await person.raw('POST', '/password-link', { token: link.split('#')[1], password: secret(person.email, person.password) })
    const pause = 720 + i * 60
    await owner.call('PATCH', `/staff/barbers/${id}`, {
      name, active: true, hours: [1, 2, 3, 4, 5, 6].map((day) => ({ weekday: day, opens: day === 6 ? 540 : 600, closes: day === 6 ? 1140 : 1200, break_start: pause, break_end: pause + 60 })),
    })
    barbers.push({ id, name, person, pause })
  }
  for (const [day, reason] of [['12-25', 'Natal'], ['01-01', 'Ano Novo']]) {
    const date = [today.slice(0, 4), Number(today.slice(0, 4)) + 1].map((y) => `${y}-${day}`).find((d) => d >= today)
    await owner.call('POST', '/staff/time-off', { from: date, to: date, reason })
  }
  const { results: closed } = await env.DB.prepare('SELECT starts_at FROM time_off').all()
  const isOff = (date) => weekday(date) === 0 || closed.some((o) => o.starts_at === startOfDay(date))

  // ---------- Clientes e assinaturas ----------
  const events = []
  const on = (at, run) => events.push({ at, run })
  const clients = []
  const signUp = (person, name, n, at) => {
    const c = { name, person, last: 0, open: 0, id: null, since: at, every: between(13, 24) }
    clients.push(c)
    on(at, async () => {
      await person.raw('POST', '/register', {
        name, email: person.email, phone: `419000001${String(n).padStart(2, '0')}`, cpf: fakeCpf(n), birth: `${between(1975, 2006)}-0${between(1, 9)}-1${between(0, 9)}`,
        consent: true, password: secret(person.email, person.password),
      })
      c.id = (await person.call('GET', '/me')).user.id
    })
    return c
  }
  const tester = signUp(new Person(clientLogin.email, clientLogin.password), 'Cliente de Teste', 0, dayAt(shift(-60), 660))
  ;[...FIRST, ...FIRST].forEach((first, i) => {
    const email = `${first}.${i}`.normalize('NFD').replace(/[^\w.]/g, '').toLowerCase()
    signUp(new Person(`${email}@example.com`), `${first} ${LAST[(i * 7 + (i < FIRST.length ? 0 : 5)) % LAST.length]}`, i + 1, dayAt(shift(i < 12 ? -58 : i < 60 ? -58 + (i % 12) : -46 + (i - 60) * 3), between(500, 1200)))
  })
  // Dia em que cada um pagou. Um mês depois do último pagamento a assinatura vence.
  const PAID = [
    [0, 'completo', [-47, -16]], [1, 'corte', [-45, -14]], [2, 'completo', [-40, -9]], [3, 'corte', [-29]], [4, 'barba', [-21]], [5, 'corte', [-54, -23]],
    [6, 'completo', [-5]], [7, 'corte', [-12]], [8, 'corte', [-36]], [9, 'completo', [-43]], [10, 'barba', [-50]],
  ]
  const PRICE = { corte: 8990, barba: 9990, completo: 15990 }
  for (const [i, plan, days] of PAID) {
    const c = clients[i]
    c.plan = plan
    c.every = plan === 'completo' ? 7 : 9
    for (const d of days) on(dayAt(shift(d), between(620, 1000)), () => owner.call('POST', `/admin/clients/${c.id}/plan`, { planId: plan, amountCents: PRICE[plan], payment: pick(['pix', 'pix', 'credito', 'dinheiro']) }))
  }

  // ---------- Agenda ----------
  const LENGTH = { corte: 45, barba: 30, bigode: 15 }
  const PRICES = { corte: 4500, barba: 3500, bigode: 1500 }
  const lengthOf = (s) => s.reduce((t, x) => t + LENGTH[x], 0)
  const wants = (c) => (c?.plan === 'completo' ? ['corte', 'barba'] : c?.plan ? [c.plan] : pick([['corte'], ['corte'], ['corte'], ['corte', 'barba'], ['corte', 'barba'], ['barba'], ['corte', 'bigode'], ['corte', 'barba', 'bigode']]))
  let served = 0
  const close = (barber, visit) => async () => {
    if (!visit.id) return
    const n = ++served
    if (visit.keepOpen) return
    if (n % 41 === 7) return barber.person.call('POST', `/staff/appointments/${visit.id}/no-show`, {})
    const services = n % 23 === 5 && !visit.services.includes('barba') ? [...visit.services, 'barba'] : visit.services
    const covered = visit.client ? await coveredServices(env, visit.client.id, visit.at) : []
    let totalCents = services.filter((s) => !covered.includes(s)).reduce((t, s) => t + PRICES[s], 0)
    let note
    if (n % 37 === 11 && totalCents > 1000) { totalCents -= 500; note = 'Desconto para cliente antigo' }
    await barber.person.call('POST', `/staff/appointments/${visit.id}/complete`, { services, totalCents, payment: pick(['pix', 'pix', 'pix', 'debito', 'credito', 'dinheiro']), note })
  }
  const book = (visit, by, body) => async () => {
    try { visit.id = (await by.call('POST', body.path, { services: visit.services, startsAt: visit.at, ...body.data })).id } catch (e) { if (e.status !== 409) throw e } // horário ocupado ou limite de marcações
  }

  for (let d = -42; d <= 9; d++) {
    const date = shift(d)
    if (isOff(date)) continue
    const saturday = weekday(date) === 6
    for (const barber of barbers) {
      let m = (saturday ? 540 : 600) + 15 * between(0, 2)
      const end = saturday ? 1140 : 1200
      while (m < end - 45) {
        const at = dayAt(date, m)
        const future = at > real
        const busy = saturday ? 0.9 : m >= 1020 ? 0.85 : 0.5
        // Quanto mais longe o dia, mais vazia a agenda.
        if (rnd() > (future ? busy * Math.max(0.3, 1 - Math.max(0, d) * 0.09) : busy)) { m += 45; continue }
        // A conta de teste fica sem horário por vir, livre para agendar durante a demonstração.
        const ready = clients.filter((c) => !(future && c === tester) && c.since < at - 5 * DAY && at - c.last > c.every * (future ? 0.6 : 1) * DAY)
        const client = ready.length && rnd() < (future ? 0.85 : 0.6) ? ready.sort((a, b) => a.last - b.last)[Math.floor(rnd() * Math.min(6, ready.length))] : null
        const services = wants(client)
        const length = lengthOf(services)
        if (m + length > end) break
        if (m < barber.pause + 60 && m + length > barber.pause) { m = barber.pause + 60; continue }
        const visit = { at, services, client, id: null, keepOpen: d === -1 && barber.name === 'Diego' && m > 1000 && !barber.left && (barber.left = true) }
        if (client) {
          client.last = at
          const booked = Math.min(at - between(1, 4) * DAY, real - between(60, 2000) * MIN)
          const night = dayAt(localDate(booked), between(480, 1320))
          on(Math.min(night, real - 30 * MIN, at - 60 * MIN), book(visit, client.person, { path: '/appointments', data: { barberId: barber.id } }))
        } else {
          // Chegou sem marcar ou, nos dias à frente, ligou para a barbearia.
          on(future ? real - between(40, 1500) * MIN : at, book(visit, barber.person, { path: '/staff/appointments', data: { guest: pick(GUESTS), barberId: barber.id } }))
        }
        const over = at + length * MIN
        if (over <= real) on(over - between(0, 5) * MIN, close(barber, visit))
        if (client && rnd() < 0.05) {
          const sorry = rnd() < 0.6
          on(Math.min(at - 150 * MIN, real - 5 * MIN), async () => {
            if (!visit.id || visit.at - clock < 130 * MIN) return
            await (sorry ? client.person : barber.person).call('POST', `${sorry ? '' : '/staff'}/appointments/${visit.id}/cancel`, sorry ? {} : { note: 'Cliente avisou pelo WhatsApp' })
            visit.id = null
          })
        }
        m += length + (rnd() < 0.4 ? 15 : 0)
      }
    }
  }
  on(dayAt(shift(-3), 1210), () => owner.call('POST', '/admin/backup', { rows: 1500 }))

  let done = 0
  for (const e of events.filter((e) => e.at <= real).sort((a, b) => a.at - b.at)) {
    clock = e.at
    await e.run()
    done++
  }
  clock = real

  db.exec('DELETE FROM sessions; DELETE FROM rate_limits')
  db.close()
  return done
}
