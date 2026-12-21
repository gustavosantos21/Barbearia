// Publica o site na conta da Cloudflare dona do CLOUDFLARE_API_TOKEN. Pode rodar quantas vezes quiser:
// cria o banco só na primeira vez e nunca apaga nada. É chamado pelo botão "Publicar o site", no GitHub.
import { spawnSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const NAME = 'barbearia-santos'
const API = process.env.CLOUDFLARE_API_BASE_URL ?? 'https://api.cloudflare.com/client/v4'
const token = process.env.CLOUDFLARE_API_TOKEN?.trim()

function stop(message) {
  console.error(`\n::error::${message}`)
  process.exit(1)
}
if (!token) stop('Falta o CLOUDFLARE_API_TOKEN. Cadastre em Settings > Secrets and variables > Actions, neste repositório.')

async function api(path, { method = 'GET', body, allow = [] } = {}) {
  const r = await fetch(`${API}${path}`, {
    method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body),
  })
  const data = await r.json().catch(() => ({}))
  if (r.ok && data.success !== false) return data.result
  if (allow.includes(r.status)) return null
  const reason = data.errors?.map((e) => `${e.message} (${e.code})`).join('; ') || `erro ${r.status}`
  return stop(r.status === 401 || r.status === 403
    ? `A Cloudflare recusou o token: ${reason}. Crie outro pelo link do guia e troque o valor do CLOUDFLARE_API_TOKEN.`
    : `A Cloudflare respondeu em ${path.split('?')[0].replace(/[0-9a-f]{32}/, '<conta>')}: ${reason}`)
}

const accounts = await api('/accounts')
if (accounts.length !== 1) stop(accounts.length ? 'O token enxerga mais de uma conta. Crie um token só para a conta da barbearia.' : 'O token não enxerga nenhuma conta. Crie outro pelo link do guia.')
const account = accounts[0].id

// Conta nova ainda não tem endereço workers.dev.
let subdomain = (await api(`/accounts/${account}/workers/subdomain`, { allow: [404] }))?.subdomain
for (const name of ['santos', 'barbeariasantos', 'barbeariasantos-sjp', `santos-${account.slice(0, 6)}`]) {
  if (subdomain) break
  subdomain = (await api(`/accounts/${account}/workers/subdomain`, { method: 'PUT', body: { subdomain: name }, allow: [400, 409] }))?.subdomain
}
if (!subdomain) stop('Não consegui criar o endereço grátis. Abra Workers & Pages no painel da Cloudflare uma vez e publique de novo.')

const found = (await api(`/accounts/${account}/d1/database?name=${NAME}&per_page=100`)).find((d) => d.name === NAME)
const database = found ?? (await api(`/accounts/${account}/d1/database`, { method: 'POST', body: { name: NAME, primary_location_hint: 'enam' } }))
console.log(found ? 'Banco encontrado.' : 'Banco criado.')

const placeholder = '00000000-0000-0000-0000-000000000000'
const config = readFileSync(join(root, 'wrangler.jsonc'), 'utf8')
if (!config.includes(placeholder)) stop('O wrangler.jsonc mudou e perdeu o lugar do database_id.')
writeFileSync(join(root, 'wrangler.producao.jsonc'), config.replace(placeholder, database.uuid))

function wrangler(...args) {
  const r = spawnSync(process.execPath, [join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), ...args, '--config', 'wrangler.producao.jsonc'], {
    cwd: root, stdio: 'inherit', env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: account, CI: '1', WRANGLER_SEND_METRICS: 'false' },
  })
  if (r.status !== 0) stop('O envio parou no passo acima. O que já estava no ar continua no ar.')
}
wrangler('d1', 'migrations', 'apply', 'DB', '--remote')
if (process.env.SO_ATE_O_BANCO) process.exit(0) // usado para testar este arquivo
wrangler('deploy')

const site = `https://${NAME}.${subdomain}.workers.dev`
let state = null
for (let i = 0; !state && i < 24; i++) {
  if (i) await new Promise((r) => setTimeout(r, 5000)) // endereço novo leva alguns segundos para responder
  state = await fetch(`${site}/api/public`).then((r) => (r.ok ? r.json() : null), () => null)
}
if (!state) stop(`Foi publicado, mas ${site} ainda não respondeu. Um endereço novo pode levar alguns minutos: abra para conferir.`)
const next = state.keys !== 'ok' ? 'Falta cadastrar as chaves: abra o endereço e siga a tela.'
  : state.open ? 'Aberto para clientes.' : 'Os clientes ainda não conseguem agendar: faltam os preços reais ou um barbeiro.'
console.log(`\n${site}\n${next}`)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## O site está no ar\n\n**${site}**\n\n${next}\n`)
