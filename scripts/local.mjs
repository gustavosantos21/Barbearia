// Cópia de teste no próprio computador: instala, prepara o banco e abre o site.
// O banco e as chaves ficam fora do projeto, para sobreviver a uma versão nova.
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const data = process.env.BARBEARIA_DADOS ?? join(homedir(), '.barbearia-santos')
const keys = join(data, 'chaves.env')
const bank = join(data, 'banco')
const site = 'http://localhost:8787'
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' }

/** Chama cada programa direto pelo Node, sem depender do terminal do Windows. */
function run(title, script, args) {
  console.log(title)
  const r = spawnSync(process.execPath, [script, ...args], { cwd: root, env, encoding: 'utf8' })
  if (r.status !== 0) {
    console.error(`\nNão deu certo. Mande este texto para quem cuida do site:\n${r.error ?? ''}${r.stdout}${r.stderr}`)
    process.exit(1)
  }
  return r.stdout
}
const online = () => fetch(`${site}/api/public`).then((r) => r.ok, () => false)
function open(url) {
  if (process.env.BARBEARIA_SEM_NAVEGADOR) return
  const [cmd, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
    : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]]
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
}

if (await online()) {
  console.log(`O site já está aberto em ${site}`)
  open(site)
  process.exit(0)
}

const lock = createHash('sha256').update(readFileSync(join(root, 'package-lock.json'))).digest('hex')
const done = join(root, 'node_modules', '.pronto')
if (!existsSync(done) || readFileSync(done, 'utf8') !== lock) {
  const node = dirname(process.execPath)
  const npm = [join(node, 'node_modules'), join(node, '..', 'lib', 'node_modules')].map((d) => join(d, 'npm', 'bin', 'npm-cli.js')).find(existsSync)
  if (!npm) throw new Error('npm não encontrado ao lado do Node.')
  run('Baixando as peças do site. Só na primeira vez, pode levar alguns minutos...', npm, ['ci', '--ignore-scripts', '--no-audit', '--no-fund'])
  writeFileSync(done, lock)
}

const first = !existsSync(bank)
mkdirSync(data, { recursive: true })
if (!existsSync(keys)) writeFileSync(keys, run('Criando as chaves de teste...', join(root, 'scripts', 'chaves.mjs'), []), { mode: 0o600 })
const wrangler = join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js')
run('Montando as telas...', join(root, 'node_modules', 'vite', 'bin', 'vite.js'), ['build'])
run('Preparando o banco de dados...', wrangler, ['d1', 'migrations', 'apply', 'DB', '--local', '--persist-to', bank])

console.log('Ligando o site...')
let log = ''
const server = spawn(process.execPath, [wrangler, 'dev', '--ip', '127.0.0.1', '--port', '8787', '--persist-to', bank, '--env-file', keys], { cwd: root, env })
for (const s of [server.stdout, server.stderr]) s.on('data', (d) => { log = (log + d).slice(-8000) })
server.on('exit', (code) => { console.error(`\nO site parou.\n${log}`); process.exit(code ?? 1) })
for (let i = 0; !(await online()); i++) {
  if (i > 90) { console.error(`O site não abriu.\n${log}`); server.kill(); process.exit(1) }
  await new Promise((r) => setTimeout(r, 1000))
}

const setup = `${site}/primeiro-acesso#${/SETUP_TOKEN="(.*)"/.exec(readFileSync(keys, 'utf8'))[1]}`
console.log(`
Pronto. Deixe esta janela aberta enquanto testa.

  Site:                    ${site}
  Criar a conta do dono:   ${setup}

Tudo o que você cadastrar fica em ${data}
Use só dados inventados. Feche esta janela para parar.
`)
open(first ? setup : site)
