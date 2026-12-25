// 审计日志查询：分页、筛选、只读；导出 CSV(UTF-8 BOM) 且导出本身写审计。
import { getDb, audit } from '../../db/index.js'
import { Err } from '../../utils/response.js'
import { AUDIT_ACTIONS, AUDIT_TARGETS } from '../../config/constants.js'
import { CONFIG_SPECS } from '../config/constants.js'

const EXPORT_MAX = 10000
const CONFIG_LABELS = { siteName: '站点名称（旧配置）', ...Object.fromEntries(CONFIG_SPECS.map((s) => [s.key, s.label])) }
const localTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
})

/** ISO UTC → Asia/Shanghai 可读时间 YYYY-MM-DD HH:mm:ss（审计导出与列表同源） */
export function formatAuditTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  const parts = localTimeFormatter.formatToParts(d)
  const get = (t) => (parts.find((p) => p.type === t) || {}).value || ''
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`
}

function parseDetail(json) {
  try { return JSON.parse(json || '{}') || {} } catch { return {} }
}

const LOOKUPS = {
  USER: (db, id) => db.prepare('SELECT name, login_account FROM users WHERE id = ?').get(id),
  ROLE: (db, id) => db.prepare('SELECT name FROM roles WHERE id = ?').get(id),
  DEPT: (db, id) => db.prepare('SELECT name FROM departments WHERE id = ?').get(id),
  DEPARTMENT: (db, id) => db.prepare('SELECT name FROM departments WHERE id = ?').get(id),
  CREDENTIAL: (db, id) => db.prepare('SELECT name FROM credentials WHERE id = ?').get(id),
  SECRET: (db, id) => db.prepare('SELECT name FROM credentials WHERE id = ?').get(id),
  FILE: (db, id) => db.prepare('SELECT file_name FROM credential_files WHERE id = ?').get(id),
  TASK: (db, id) => db.prepare(`SELECT t.id, c.name AS credential_name FROM renewal_tasks t
    LEFT JOIN credentials c ON c.id = t.credential_id WHERE t.id = ?`).get(id),
  BACKUP: (db, id) => db.prepare('SELECT file_name FROM backups WHERE id = ?').get(id)
}

/** 生成可读“操作对象”：优先审计详情中的名称/角色/配置项，再回查主表，不留空或仅编号 */
export function auditObjectLabel(row, db = getDb()) {
  const d = parseDetail(row.detail_json)
  const targetType = row.target_type || ''
  const base = AUDIT_TARGETS[targetType] || targetType || '系统'
  const id = row.target_id

  // 配置变更：列出具体配置项中文名称（而非仅编号/键名）
  if (targetType === 'CONFIG') {
    const keys = (Array.isArray(d.changes) ? d.changes.map((c) => c.key) : [])
      .concat(d.key ? [d.key] : [])
      .filter(Boolean)
    if (keys.length) {
      const names = [...new Set(keys.map((k) => CONFIG_LABELS[k] || k))]
      return `${base}：${names.join('、')}`
    }
  }
  const detailName = [d.role, d.name, d.dept, d.credential, d.fileName, d.file, d.account, d.type]
    .find((v) => typeof v === 'string' && v.trim())
  if (detailName) return `${base}：${detailName.trim()}`

  if (id && LOOKUPS[targetType]) {
    try {
      const rec = LOOKUPS[targetType](db, id)
      if (rec) {
        const name = rec.name || rec.login_account || rec.file_name || rec.credential_name
        if (name) return targetType === 'TASK' ? `${base} #${id}（${name}）` : `${base}：${name}`
      }
    } catch { /* 表不存在或记录已清理时回退到类型 + 编号 */ }
  }
  return id ? `${base} #${id}` : base
}

export function listAudit(query) {
  const db = getDb()
  const where = []
  const params = []
  if (query.dateFrom) { where.push('created_at >= ?'); params.push(query.dateFrom) }
  if (query.dateTo) { where.push('created_at <= ?'); params.push(query.dateTo + 'T23:59:59.999Z') }
  if (query.actor) { where.push('actor_account = ?'); params.push(query.actor) }
  if (query.action) { where.push('action = ?'); params.push(query.action) }
  if (query.targetType) { where.push('target_type = ?'); params.push(query.targetType) }
  if (query.result) { where.push('result = ?'); params.push(query.result) }
  if (query.keyword) { where.push('detail_json LIKE ?'); params.push(`%${String(query.keyword).slice(0, 50)}%`) }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const page = Math.max(1, Number(query.page) || 1)
  const pageSize = [20, 50, 100].includes(Number(query.pageSize)) ? Number(query.pageSize) : 20
  const total = db.prepare(`SELECT COUNT(*) AS n FROM audit_logs ${whereSql}`).get(...params).n
  const rows = db.prepare(`SELECT * FROM audit_logs ${whereSql} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`)
    .all(...params, pageSize, (page - 1) * pageSize)
  return {
    items: rows.map((r) => ({
      ...r,
      createdAtLocal: formatAuditTime(r.created_at),
      actionLabel: AUDIT_ACTIONS[r.action] || r.action,
      targetLabel: AUDIT_TARGETS[r.targetType] || AUDIT_TARGETS[r.target_type] || r.target_type,
      objectLabel: auditObjectLabel(r, db)
    })),
    total, page, pageSize
  }
}

function csvCell(v) {
  const s = v === null || v === undefined ? '' : String(v)
  return `"${s.replace(/"/g, '""')}"`
}

// 导出：返回 CSV 文本（含 BOM），时间按 Asia/Shanghai 格式化、对象列可读，不含明文敏感值
export function exportAudit(query, user, ip = '', userAgent = '') {
  const db = getDb()
  const where = []
  const params = []
  if (query.dateFrom) { where.push('created_at >= ?'); params.push(query.dateFrom) }
  if (query.dateTo) { where.push('created_at <= ?'); params.push(query.dateTo + 'T23:59:59.999Z') }
  if (query.actor) { where.push('actor_account = ?'); params.push(query.actor) }
  if (query.action) { where.push('action = ?'); params.push(query.action) }
  if (query.targetType) { where.push('target_type = ?'); params.push(query.targetType) }
  if (query.result) { where.push('result = ?'); params.push(query.result) }
  if (query.keyword) { where.push('detail_json LIKE ?'); params.push(`%${String(query.keyword).slice(0, 50)}%`) }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const total = db.prepare(`SELECT COUNT(*) AS n FROM audit_logs ${whereSql}`).get(...params).n
  if (total > EXPORT_MAX) throw Err.validation(`单次导出不得超过 ${EXPORT_MAX} 条，请缩小筛选范围`)
  const rows = db.prepare(`SELECT * FROM audit_logs ${whereSql} ORDER BY created_at DESC, id DESC LIMIT ?`).all(...params, EXPORT_MAX)

  const header = ['时间', '操作人', '操作类型', '操作对象', '对象编号', '结果', '详情', 'IP']
  const lines = [header.map(csvCell).join(',')]
  for (const r of rows) {
    lines.push([
      formatAuditTime(r.created_at), r.actor_account, AUDIT_ACTIONS[r.action] || r.action,
      auditObjectLabel(r, db), r.target_id, r.result, r.detail_json, r.ip_address
    ].map(csvCell).join(','))
  }
  // 导出本身写审计
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'EXPORT', targetType: 'SYSTEM',
    detail: { type: '审计日志', count: rows.length }, ip, userAgent })
  return '\uFEFF' + lines.join('\r\n')
}
