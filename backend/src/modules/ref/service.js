// 只读引用数据（需求 5.3.4 / 5.7）：任何已登录用户可读，仅返回最小字段，按角色数据范围过滤。
// 管理接口 /api/users、/api/departments/tree 权限不变；引用数据不得返回账号、哈希、手机等敏感字段。
import { getDb, configNumber, configValue } from '../../db/index.js'
import { deptTreeIds } from '../../middleware/scope.js'

/**
 * 公开展示配置：仅供已登录前端渲染附件提示等非敏感文案，白名单字段。
 * 不含管理配置（会话/审计/备份/预警等），管理接口 /api/config 权限与行为不变。
 */
export function refPublicConfig() {
  let uploadMaxSizeMb = configNumber('uploadMaxSizeMb', 20)
  if (!Number.isInteger(uploadMaxSizeMb) || uploadMaxSizeMb < 1) uploadMaxSizeMb = 20
  let allowedFileTypes
  try { allowedFileTypes = JSON.parse(configValue('allowedFileTypes', 'pdf,jpg,png')) } catch { allowedFileTypes = [] }
  if (!Array.isArray(allowedFileTypes) || !allowedFileTypes.length) allowedFileTypes = ['pdf', 'jpg', 'png']
  return { uploadMaxSizeMb, allowedFileTypes }
}

function scopeOf(user) {
  const role = getDb().prepare('SELECT data_scope FROM roles WHERE id = ?').get(user.role_id)
  return role ? role.data_scope : 'SELF'
}

/** 引用用户：id / name / deptId / deptName / status / employmentStatus（JOIN 部门表，保留完整子部门名称） */
export function refUsers(user) {
  const db = getDb()
  const scope = scopeOf(user)
  const where = ["u.status = 'ENABLED'", "u.employment_status <> 'LEFT'"]
  const params = []
  if (scope === 'DEPT_TREE') {
    const ids = deptTreeIds(user.dept_id)
    where.push(`u.dept_id IN (${ids.map(() => '?').join(',')})`)
    params.push(...ids)
  } else if (scope === 'SELF') {
    // 仅本人 + 本部门最小集
    where.push('(u.id = ? OR u.dept_id = ?)')
    params.push(user.id, user.dept_id)
  }
  return db.prepare(`SELECT u.id, u.name, u.dept_id, d.name AS dept_name, u.status, u.employment_status
    FROM users u LEFT JOIN departments d ON d.id = u.dept_id
    WHERE ${where.join(' AND ')} ORDER BY u.dept_id, u.id`).all(...params)
    .map((u) => ({
      id: u.id, name: u.name, deptId: u.dept_id, deptName: u.dept_name || '',
      status: u.status, employmentStatus: u.employment_status
    }))
}

/** 引用部门树：id / name / parent_id / manager_user_id / sort_order（必要字段） */
export function refDepartmentTree(user) {
  const db = getDb()
  const scope = scopeOf(user)
  let rows
  if (scope === 'ALL') {
    rows = db.prepare('SELECT id, name, parent_id, manager_user_id, sort_order FROM departments ORDER BY sort_order, id').all()
  } else {
    const ids = scope === 'DEPT_TREE' ? deptTreeIds(user.dept_id) : [user.dept_id]
    rows = db.prepare(`SELECT id, name, parent_id, manager_user_id, sort_order FROM departments
      WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY sort_order, id`).all(...ids)
  }
  const byId = new Map()
  for (const r of rows) byId.set(r.id, { id: r.id, name: r.name, parentId: r.parent_id, managerUserId: r.manager_user_id, sortOrder: r.sort_order, children: [] })
  const roots = []
  for (const n of byId.values()) {
    if (n.parentId && byId.has(n.parentId)) byId.get(n.parentId).children.push(n)
    else roots.push(n)
  }
  return roots
}
