import { beforeEach, describe, expect, it } from 'vitest'
import { decrypt, encrypt } from '../worker/crypto.ts'
import { startOfDay } from '../worker/time.ts'
import { isCpf } from '../worker/validate.ts'
import { barberLogin, Browser, CPFS, env, fresh, newClient, PASSWORD, shop } from './helpers.ts'

beforeEach(fresh)

describe('dados pessoais', () => {
  it('não deixa nenhum dado pessoal legível no banco', async () => {
    const c = await newClient()
    expect(c.res.status).toBe(201)
    const dump = JSON.stringify([
      (await env.DB.prepare('SELECT * FROM users').all()).results,
      (await env.DB.prepare('SELECT * FROM audit_log').all()).results,
    ])
    for (const secret of ['Leandro', 'cliente0@', '4199999', CPFS[0], '1990-05-10', PASSWORD]) expect(dump).not.toContain(secret)
    expect((await c.get('/me')).body.user).toMatchObject({ name: 'Leandro Cliente 0', cpf: CPFS[0], birth: '1990-05-10' })
  })

  it('um valor cifrado não abre em outra linha nem se for adulterado', async () => {
    const sealed = await encrypt(env, 'segredo', 'users.cpf:1')
    expect(await decrypt(env, sealed, 'users.cpf:1')).toBe('segredo')
    await expect(decrypt(env, sealed, 'users.cpf:2')).rejects.toThrow()
    const [k, iv, data] = sealed.split('.')
    await expect(decrypt(env, `${k}.${iv}.${data[0] === 'A' ? 'B' : 'A'}${data.slice(1)}`, 'users.cpf:1')).rejects.toThrow()
  })

  it('lê dados antigos depois da troca de chave', async () => {
    const old = await encrypt(env, 'segredo', 'x')
    const rotated = { ...env, ENCRYPTION_KEYS: `${env.ENCRYPTION_KEYS},v2:${btoa('k'.repeat(32))}` }
    expect(await decrypt(rotated, old, 'x')).toBe('segredo')
    expect(await encrypt(rotated, 'novo', 'x')).toMatch(/^v2\./)
  })

  it('valida CPF', () => {
    expect(CPFS.every(isCpf)).toBe(true)
    for (const bad of ['11111111111', '52998224724', '123']) expect(isCpf(bad)).toBe(false)
  })

  it('o administrador vê o CPF mascarado, e ver completo fica registrado', async () => {
    const { admin } = await shop()
    await newClient()
    const { clients } = (await admin.get('/admin/clients')).body
    expect(clients[0].cpf).toBe('***.***.247-**')
    expect((await admin.get(`/admin/clients?q=529.982.247-25`)).body.clients).toHaveLength(1)
    expect((await admin.get(`/admin/clients?q=111.444.777-35`)).body.clients).toHaveLength(0)
    expect((await admin.post(`/admin/clients/${clients[0].id}/reveal`)).body.cpf).toBe(CPFS[0])
    expect((await admin.get('/admin/audit')).body.entries[0]).toMatchObject({ action: 'cliente.cpf_visualizado', entityId: clients[0].id })
  })

  it('excluir a conta apaga os dados e libera o CPF', async () => {
    const c = await newClient()
    expect((await c.call('DELETE', '/me')).status).toBe(200)
    expect(await env.DB.prepare('SELECT name_enc, cpf_enc, cpf_idx, password_hash FROM users').first())
      .toEqual({ name_enc: null, cpf_enc: null, cpf_idx: null, password_hash: null })
    expect((await newClient()).res.status).toBe(201)
  })
})

describe('conta', () => {
  it('exige aceite, idade mínima e CPF único', async () => {
    const base = { name: 'Fulano', email: 'a@b.com', phone: '41999990000', cpf: CPFS[1], birth: '1990-01-01', password: PASSWORD, consent: true }
    const b = new Browser()
    expect((await b.post('/register', { ...base, consent: false })).status).toBe(400)
    expect((await b.post('/register', { ...base, birth: `${new Date().getFullYear() - 10}-01-01` })).status).toBe(400)
    expect((await b.post('/register', base)).status).toBe(201)
    expect((await b.post('/register', { ...base, email: 'outro@b.com' })).status).toBe(409)
  })

  it('entra só com a senha certa e trava depois de muitas tentativas', async () => {
    await newClient()
    const b = new Browser()
    const wrong = { email: 'cliente0@exemplo.com', password: btoa('y'.repeat(32)) }
    expect((await b.post('/login', wrong)).status).toBe(401)
    const ok = await b.post('/login', { ...wrong, password: PASSWORD })
    expect(ok.status).toBe(200)
    expect(ok.setCookie).toMatch(/HttpOnly/i)
    for (let i = 0; i < 6; i++) await b.post('/login', wrong)
    expect((await b.post('/login', { ...wrong, password: PASSWORD })).status).toBe(429)
  })

  it('recusa mudanças vindas de outro site', async () => {
    const c = await newClient()
    expect((await c.call('POST', '/logout', {}, { origin: 'https://malicioso.test' })).status).toBe(403)
  })

  it('o primeiro acesso só funciona uma vez, e o link de senha também', async () => {
    const { admin, barbers } = await shop('Rafa')
    expect((await new Browser().post('/setup', { token: 'codigo-de-teste', name: 'Intruso', email: 'x@y.com', phone: '41999990000', password: PASSWORD })).status).toBe(409)
    const rafa = await barberLogin(barbers[0].link)
    expect((await rafa.get('/me')).body.user).toMatchObject({ role: 'barber', barberId: barbers[0].id })
    expect((await new Browser().post('/password-link', { token: barbers[0].link.split('#')[1] })).status).toBe(404)
    expect((await rafa.get('/admin/report?from=2026-01-01&to=2026-01-02')).status).toBe(403)
    expect((await (await newClient()).get('/staff/agenda?date=2026-01-01')).status).toBe(403)
    expect((await admin.get('/admin/audit')).status).toBe(200)
  })
})

it('calcula a meia-noite de São Paulo, inclusive em época de horário de verão', () => {
  expect(new Date(startOfDay('2026-12-21')).toISOString()).toBe('2026-12-21T03:00:00.000Z')
  expect(new Date(startOfDay('2018-12-21')).toISOString()).toBe('2018-12-21T02:00:00.000Z')
})
