// Better-SQLite3 连接与 PRAGMA 设置。同步 API，预编译语句，事务封装。
import Database from 'better-sqlite3'
import { config } from '../config/index.js'

let db = null

export function getDb() {
  if (db) return db
  db = new Database(config.dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('synchronous = NORMAL')
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 5000')
  return db
}

export function closeDb() {
  if (db) {
    try { db.pragma('wal_checkpoint(TRUNCATE)') } catch { /* 忽略关闭时的检查点失败 */ }
    db.close()
    db = null
  }
}

export function nowISO() {
  return new Date().toISOString()
}

export function configValue(key, fallback) {
  const row = getDb().prepare('SELECT config_value FROM system_configs WHERE config_key = ?').get(key)
  if (!row) return fallback
  return row.config_value
}

export function configNumber(key, fallback) {
  const v = configValue(key, fallback)
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

// 写审计日志（只追加）。detail 为对象时转 JSON。
export function audit({ actorUserId = null, actorAccount = '', action, targetType = '', targetId = null, result = 'SUCCESS', detail = {}, ip = '', userAgent = '' }) {
  const detailJson = typeof detail === 'string' ? detail : JSON.stringify(detail || {})
  getDb().prepare(`
    INSERT INTO audit_logs (actor_user_id, actor_account, action, target_type, target_id, result, detail_json, ip_address, user_agent, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(actorUserId, actorAccount, action, targetType, targetId, result, detailJson, ip, userAgent, new Date().toISOString())
}
