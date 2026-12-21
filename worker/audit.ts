import type { Env } from './config.ts'
import { mac } from './crypto.ts'

export interface AuditEvent {
  actorId: string | null
  actorRole: string
  action: string
  entity: string
  entityId: string | null
  /** Só ids, valores e estados. Nunca nome, CPF, telefone ou e-mail. */
  data?: Record<string, unknown>
}

export interface AuditRow {
  seq: number; at: number; actor_id: string | null; actor_role: string
  action: string; entity: string; entity_id: string | null
  data: string; prev_hash: string; hash: string
}

const seal = (env: Env, r: Omit<AuditRow, 'seq' | 'hash'>) =>
  mac(env, 'audit', JSON.stringify([
    r.prev_hash, r.at, r.actor_id, r.actor_role, r.action, r.entity, r.entity_id, r.data,
  ]))

/**
 * Grava as mudanças e o registro de auditoria na mesma transação: ou ficam os dois, ou nenhum.
 * Se outra gravação entrar no meio, a coluna prev_hash (única) recusa e tentamos de novo.
 */
export async function mutate(env: Env, statements: D1PreparedStatement[], event: AuditEvent) {
  for (let attempt = 0; ; attempt++) {
    const last = await env.DB.prepare('SELECT hash FROM audit_log ORDER BY seq DESC LIMIT 1').first<{ hash: string }>()
    const row = {
      prev_hash: last?.hash ?? 'inicio', at: Date.now(),
      actor_id: event.actorId, actor_role: event.actorRole, action: event.action,
      entity: event.entity, entity_id: event.entityId, data: JSON.stringify(event.data ?? {}),
    }
    const insert = env.DB.prepare(
      `INSERT INTO audit_log (at, actor_id, actor_role, action, entity, entity_id, data, prev_hash, hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(row.at, row.actor_id, row.actor_role, row.action, row.entity, row.entity_id, row.data,
      row.prev_hash, await seal(env, row))
    try {
      return await env.DB.batch([...statements, insert])
    } catch (e) {
      if (attempt < 6 && violates(e, 'audit_log.prev_hash')) continue
      throw e
    }
  }
}

export const violates = (e: unknown, constraint: string) =>
  String((e as Error)?.message).includes(`UNIQUE constraint failed: ${constraint}`)

/** Confere um trecho da corrente. Devolve o primeiro registro que não bate, se houver. */
export async function verify(env: Env, afterSeq: number, limit = 200) {
  const before = afterSeq
    ? await env.DB.prepare('SELECT hash FROM audit_log WHERE seq = ?').bind(afterSeq).first<{ hash: string }>()
    : { hash: 'inicio' }
  const { results } = await env.DB.prepare('SELECT * FROM audit_log WHERE seq > ? ORDER BY seq LIMIT ?')
    .bind(afterSeq, limit).all<AuditRow>()
  let expected = before?.hash
  for (const row of results) {
    if (row.prev_hash !== expected || row.hash !== (await seal(env, row)))
      return { brokenAt: row.seq, checked: results.length, last: null, more: false }
    expected = row.hash
  }
  return { brokenAt: null, checked: results.length, last: results.at(-1)?.seq ?? afterSeq, more: results.length === limit }
}

export const event = (
  viewer: { id: string; role: string }, action: string, entity: string, entityId: string | null, data?: Record<string, unknown>,
): AuditEvent => ({ actorId: viewer.id, actorRole: viewer.role, action, entity, entityId, data })
