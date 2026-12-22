// 审计日志查询：分页、筛选、只读；导出 CSV(UTF-8 BOM) 且导出本身写审计。
import { getDb, audit } from '../../db/index.js'
import { Err } from '../../utils/response.js'
import { AUDIT_ACTIONS, AUDIT_TARGETS } from '../../config/constants.js'

const EXPORT_MAX = 10000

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
    items: rows.map((r) => ({ ...r, actionLabel: AUDIT_ACTIONS[r.action] || r.action, targetLabel: AUDIT_TARGETS[r.targetType] || r.targetType })),
    total, page, pageSize
  }
}

function csvCell(v) {
  const s = v === null || v === undefined ? '' : String(v)
  return `"${s.replace(/"/g, '""')}"`
}

// 导出：返回 CSV 文本（含 BOM），不含明文敏感值（detail_json 由审计写入时保证）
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
      r.created_at, r.actor_account, AUDIT_ACTIONS[r.action] || r.action,
      AUDIT_TARGETS[r.targetType] || r.targetType, r.target_id, r.result, r.detail_json, r.ip_address
    ].map(csvCell).join(','))
  }
  // 导出本身写审计
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'EXPORT', targetType: 'SYSTEM',
    detail: { type: '审计日志', count: rows.length }, ip, userAgent })
  return '\uFEFF' + lines.join('\r\n')
}
