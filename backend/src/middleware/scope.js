// 统一数据范围过滤构造器：所有列表/详情/导出/统计/附件/续期接口必须复用，不允许各自拼条件。
// 返回 { clause, params }，clause 形如 "owner_dept_id IN (?,?)" 或空串。
import { getDb } from '../db/index.js'
import { AppError } from '../utils/response.js'

// 展开部门树（本部门及全部下级）
export function deptTreeIds(deptId) {
  const db = getDb()
  const result = []
  const walk = (id) => {
    result.push(id)
    const children = db.prepare('SELECT id FROM departments WHERE parent_id = ?').all(id)
    for (const c of children) walk(c.id)
  }
  walk(deptId)
  return result
}

/**
 * 构造凭证的数据范围 WHERE 条件。
 * @param user 当前用户行（含 role_id, dept_id, id）
 * @param alias 表别名，默认空
 */
export function credentialScope(user, alias = '') {
  const db = getDb()
  const role = db.prepare('SELECT data_scope FROM roles WHERE id = ?').get(user.role_id)
  const scope = role ? role.data_scope : 'SELF'
  const p = alias ? `${alias}.` : ''
  if (scope === 'ALL') return { clause: '', params: [] }
  if (scope === 'DEPT_TREE') {
    const ids = deptTreeIds(user.dept_id)
    if (!ids.length) return { clause: '1=0', params: [] }
    return { clause: `${p}owner_dept_id IN (${ids.map(() => '?').join(',')})`, params: ids }
  }
  // SELF：归属人 / 保管人 / 账号责任人任一为本人
  return {
    clause: `(${p}owner_user_id = ? OR ${p}custodian_user_id = ? OR ${p}account_owner_user_id = ?)`,
    params: [user.id, user.id, user.id]
  }
}

// 校验单个凭证是否在数据范围内（用于详情/操作）
export function assertCredentialInScope(user, credential) {
  const { clause, params } = credentialScope(user)
  if (!clause) return true
  const row = getDb().prepare(`SELECT id FROM credentials WHERE id = ? AND ${clause}`).get(credential.id, ...params)
  if (!row) throw new AppError(404, 'NOT_FOUND', '资源不存在或不在数据范围内')
  return true
}

// 阶段 1 无凭证表，此函数在阶段 2 凭证模块接入；此处提供能力骨架供测试直接验证构造逻辑。
export function scopeClauseForRole(dataScope, user, alias = '') {
  const p = alias ? `${alias}.` : ''
  if (dataScope === 'ALL') return { clause: '', params: [] }
  if (dataScope === 'DEPT_TREE') {
    const ids = deptTreeIds(user.dept_id)
    return { clause: `${p}owner_dept_id IN (${ids.map(() => '?').join(',')})`, params: ids }
  }
  return { clause: `(${p}owner_user_id = ? OR ${p}custodian_user_id = ? OR ${p}account_owner_user_id = ?)`, params: [user.id, user.id, user.id] }
}
