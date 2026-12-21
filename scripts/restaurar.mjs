// Transforma a cópia baixada em Painel > Cópia em SQL para um banco novo, já com as migrações aplicadas e sem contas.
//   node scripts/restaurar.mjs barbearia-santos-2027-01-10.json > restaurar.sql
//   npx wrangler d1 execute DB --remote --config wrangler.producao.jsonc --file restaurar.sql
// Use as mesmas chaves de quando a cópia foi feita, senão os dados pessoais não abrem.
import { readFileSync } from 'node:fs'

const { formato, tabelas } = JSON.parse(readFileSync(process.argv[2], 'utf8'))
if (formato !== 1) throw new Error('Este arquivo não é uma cópia do site.')
const name = (n) => { if (!/^[a-z]\w*$/.test(n)) throw new Error(`Nome inesperado: ${n}`); return n }
const value = (x) => (x === null ? 'NULL' : typeof x === 'number' ? String(x) : `'${String(x).replaceAll("'", "''")}'`)

// A cópia lista primeiro quem cita outras tabelas. Aqui é o contrário: primeiro quem é citado.
const order = Object.keys(tabelas).reverse()
console.log('PRAGMA defer_foreign_keys = ON;')
// Os valores de fábrica dão lugar aos da cópia.
for (const t of ['services', 'plans']) if (tabelas[t]) console.log(`DELETE FROM ${t};`)
for (const t of order) for (const row of tabelas[t]) console.log(`INSERT INTO ${name(t)} (${Object.keys(row).map(name).join(', ')}) VALUES (${Object.values(row).map(value).join(', ')});`)
