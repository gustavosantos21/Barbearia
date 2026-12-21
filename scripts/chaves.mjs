// Gera as chaves do sistema. Guarde a saída em um gerenciador de senhas:
// sem ENCRYPTION_KEYS os dados pessoais já gravados não podem ser lidos.
import { randomBytes } from 'node:crypto'

const chave = () => randomBytes(32).toString('base64')
console.log(`ENCRYPTION_KEYS="v1:${chave()}"`)
console.log(`HASH_KEY="${chave()}"`)
console.log(`SETUP_TOKEN="${randomBytes(9).toString('base64url')}"`)
