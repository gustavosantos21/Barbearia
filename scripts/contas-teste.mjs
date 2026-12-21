// Cria contas inventadas na cópia de teste deste computador, com o site aberto.
// As senhas são sorteadas e ficam só no arquivo contas-de-teste.txt, fora do projeto.
import { pbkdf2Sync, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const site = 'http://localhost:8787'
const data = process.env.BARBEARIA_DADOS ?? join(homedir(), '.barbearia-santos')
const file = join(data, 'contas-de-teste.txt')
if (existsSync(file)) {
  console.log(`As contas de teste já foram criadas. Veja ${file}`)
  process.exit(0)
}

/** Mesma conta de derivePassword, em src/lib/api.ts. */
const derive = (email, password) => pbkdf2Sync(password, `barbearia-santos:${email}`, 600_000, 32, 'sha256').toString('base64')
const account = (who, email) => ({ who, email, password: `Santos-${randomBytes(6).toString('hex')}` })
const secret = (a) => derive(a.email, a.password)

async function post(path, body, cookie) {
  const r = await fetch(`${site}/api${path}`, {
    method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', origin: site, ...(cookie ? { cookie } : {}) },
  }).catch(() => { throw new Error('O site não está aberto. Abra primeiro o "Abrir no Windows.cmd".') })
  return { status: r.status, body: await r.json().catch(() => null), cookie: r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') }
}
const must = (r) => { if (r.status >= 300) throw new Error(r.body?.error ?? `Erro ${r.status}`); return r }

const owner = account('Dono (administrador, altera tudo)', 'dono@teste.com')
const barber = account('Barbeiro', 'barbeiro@teste.com')
const client = account('Cliente', 'cliente@teste.com')
const made = []

const token = /SETUP_TOKEN="(.*)"/.exec(readFileSync(join(data, 'chaves.env'), 'utf8'))[1]
const setup = await post('/setup', { token, name: 'Dono de Teste', email: owner.email, phone: '41999990001', password: secret(owner) })
if (setup.status === 409) console.log('Já existe uma conta de dono nesta cópia, então ela não foi mexida. O barbeiro de teste também não foi criado.')
else {
  must(setup)
  made.push(owner)
  save()
  const { body } = must(await post('/admin/barbers', { name: 'Barbeiro Teste', email: barber.email }, setup.cookie))
  must(await post('/password-link', { token: body.link.split('#')[1], password: secret(barber) }))
  made.push(barber)
  save()
}
must(await post('/register', {
  name: 'Cliente de Teste', email: client.email, phone: '41999990002', cpf: '52998224725', birth: '1990-05-10', consent: true, password: secret(client),
}))
made.push(client)
save()
console.log(`Contas criadas: ${made.map((a) => a.who).join(', ')}.\nE-mails e senhas em ${file}`)

function save() {
  writeFileSync(file, `Contas de teste. Só funcionam nesta cópia, em ${site}/entrar\r\n${made.map((a) => `\r\n${a.who}\r\n  E-mail: ${a.email}\r\n  Senha:  ${a.password}\r\n`).join('')}`, { mode: 0o600 })
}
