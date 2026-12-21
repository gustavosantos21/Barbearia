import { beforeEach, describe, expect, it } from 'vitest'
import worker from '../worker/index.ts'
import { createExecutionContext } from 'cloudflare:test'
import { at, barberLogin, Browser, env, fresh, newClient, shop, workday } from './helpers.ts'

beforeEach(fresh)

describe('abertura do site', () => {
  it('com preço fictício, não mostra o preço nem aceita horário; abre quando o dono confirma', async () => {
    const { admin, barbers } = await shop('Ana')
    await env.DB.prepare("UPDATE services SET provisional = 1").run()
    const client = await newClient()
    const order = { services: ['corte'], barberId: barbers[0].id, startsAt: at(workday(), '10:00') }
    const before = (await client.get('/public')).body
    expect(before).toMatchObject({ open: false, keys: 'ok' })
    expect(before.services.every((s: any) => s.price_cents === null)).toBe(true)
    expect((await client.post('/appointments', order)).status).toBe(409)
    for (const s of (await admin.get('/admin/services')).body.services) await admin.call('PUT', `/admin/services/${s.id}`, { ...s, active: true })
    expect((await client.get('/public')).body).toMatchObject({ open: true })
    expect((await client.post('/appointments', order)).status).toBe(201)
  })

  it('sem barbeiro continua fechado, e a cópia de teste no computador fica sempre aberta', async () => {
    await shop()
    expect((await new Browser().get('/public')).body.open).toBe(false)
    const r = await worker.fetch(new Request('http://localhost:8787/api/public'), env, createExecutionContext())
    expect(((await r.json()) as any).open).toBe(true)
  })

  it('avisa quando faltam as chaves e não manda criar outras se já há contas', async () => {
    const bare = (extra: object) => new Browser({ ...env, ...extra } as any).get('/public')
    expect((await bare({ ENCRYPTION_KEYS: undefined })).body.keys).toBe('new')
    expect((await bare({ HASH_KEY: 'curta' })).body.keys).toBe('new')
    expect((await bare({ ENCRYPTION_KEYS: '%%%' })).body.keys).toBe('new')
    await newClient()
    expect((await bare({ SETUP_TOKEN: undefined })).body.keys).toBe('lost')
  })
})

describe('cópia de segurança', () => {
  it('só o dono baixa, os dados pessoais vão cifrados e o download fica na auditoria', async () => {
    const { admin, barbers } = await shop('Ana')
    const client = await newClient()
    await client.post('/appointments', { services: ['corte'], barberId: barbers[0].id, startsAt: at(workday(), '10:00') })
    expect((await client.get('/admin/backup')).status).toBe(403)
    expect((await (await barberLogin(barbers[0].link)).get('/admin/backup/users')).status).toBe(403)
    const { tables, due, last } = (await admin.get('/admin/backup')).body
    expect({ due, last }).toEqual({ due: true, last: null })
    expect(tables).toContain('audit_log')
    expect(tables.at(-1)).toBe('users')
    for (const t of ['sessions', 'password_links', 'rate_limits', 'd1_migrations']) {
      expect(tables).not.toContain(t)
      expect((await admin.get(`/admin/backup/${t}`)).status).toBe(404)
    }
    const all = JSON.stringify(await Promise.all(tables.map((t: string) => admin.get(`/admin/backup/${t}`))))
    for (const secret of ['Leandro', '52998224725', 'cliente0@', '41999990000', '1990-05-10']) expect(all).not.toContain(secret)
    expect((await admin.post('/admin/backup', { rows: 10 })).status).toBe(200)
    expect((await admin.get('/admin/backup')).body.due).toBe(false)
    expect((await admin.get('/admin/audit')).body.entries[0]).toMatchObject({ action: 'copia.baixada', data: { registros: 10 } })
  })

  it('lê tabelas grandes em partes, sem repetir nem pular', async () => {
    const { admin } = await shop()
    await env.DB.prepare("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1203) INSERT INTO time_off (id, starts_at, ends_at) SELECT 'f' || i, i, i + 1 FROM n").run()
    const ids: string[] = []
    let after: number | null = 0
    while (after !== null) {
      const { body }: any = await admin.get(`/admin/backup/time_off?after=${after}`)
      ids.push(...body.rows.map((r: any) => r.id)); after = body.next
    }
    expect(ids.length).toBe(1203)
    expect(new Set(ids).size).toBe(1203)
  })
})
