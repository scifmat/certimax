// 部门树业务：树形查询、增删改，仅可删除空部门。
import { getDb, nowISO, audit } from '../../db/index.js'
import { Err } from '../../utils/response.js'

export function deptTree() {
  const db = getDb()
  const rows = db.prepare(`SELECT d.id, d.name, d.parent_id, d.manager_user_id, d.sort_order,
    u.name AS manager_name FROM departments d LEFT JOIN users u ON u.id = d.manager_user_id
    ORDER BY d.sort_order, d.id`).all()
  const byId = new Map()
  for (const r of rows) byId.set(r.id, { ...r, children: [] })
  const roots = []
  for (const r of rows) {
    const node = byId.get(r.id)
    if (r.parent_id && byId.has(r.parent_id)) byId.get(r.parent_id).children.push(node)
    else roots.push(node)
  }
  return roots
}

export function listDepartments() {
  return getDb().prepare(`SELECT d.*, u.name AS manager_name FROM departments d LEFT JOIN users u ON u.id = d.manager_user_id ORDER BY d.sort_order, d.id`).all()
}

export function createDept(form, actor) {
  const db = getDb()
  const name = String(form.name || '').trim()
  if (!name) throw Err.validation('部门名称不能为空')
  const parentId = form.parent_id ?? null
  if (parentId && !db.prepare('SELECT 1 FROM departments WHERE id = ?').get(parentId)) throw Err.validation('上级部门不存在')
  if (parentId && db.prepare('SELECT 1 FROM departments WHERE parent_id = ? AND name = ?').get(parentId, name)) {
    throw Err.conflict('同级下部门名称已存在')
  }
  if (!parentId && db.prepare('SELECT 1 FROM departments WHERE parent_id IS NULL AND name = ?').get(name)) {
    throw Err.conflict('同级下部门名称已存在')
  }
  const now = nowISO()
  const info = db.prepare(`INSERT INTO departments (name, parent_id, manager_user_id, sort_order, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)`).run(name, parentId, form.manager_user_id ?? null, Number(form.sort_order ?? 0), now, now)
  audit({ actorUserId: actor.id, actorAccount: actor.login_account, action: 'DEPT_CREATE', targetType: 'DEPARTMENT', targetId: Number(info.lastInsertRowid), detail: { name, parentId } })
  return { id: Number(info.lastInsertRowid) }
}

export function updateDept(id, form, actor) {
  const db = getDb()
  const dept = db.prepare('SELECT * FROM departments WHERE id = ?').get(id)
  if (!dept) throw Err.notFound('部门不存在')
  const name = String(form.name ?? dept.name).trim()
  if (!name) throw Err.validation('部门名称不能为空')
  const parentId = form.parent_id !== undefined ? form.parent_id : dept.parent_id
  if (parentId === id) throw Err.validation('上级部门不能是自己')
  if (parentId && !db.prepare('SELECT 1 FROM departments WHERE id = ?').get(parentId)) {
    throw Err.validation('上级部门不存在')
  }
  if (parentId) {
    const dup = db.prepare('SELECT 1 FROM departments WHERE parent_id = ? AND name = ? AND id <> ?').get(parentId, name, id)
    if (dup) throw Err.conflict('同级下部门名称已存在')
  } else if (db.prepare('SELECT 1 FROM departments WHERE parent_id IS NULL AND name = ? AND id <> ?').get(name, id)) {
    throw Err.conflict('同级下部门名称已存在')
  }
  // 防循环：上级不能是自己的后代
  if (parentId) {
    const descendants = collectDescendants(id)
    if (descendants.includes(parentId)) throw Err.validation('上级部门不能是自己的下级部门')
  }
  try {
    db.prepare(`UPDATE departments SET name = ?, parent_id = ?, manager_user_id = ?, sort_order = ?, updated_at = ? WHERE id = ?`)
      .run(name, parentId, form.manager_user_id !== undefined ? form.manager_user_id : dept.manager_user_id,
        Number(form.sort_order ?? dept.sort_order), nowISO(), id)
  } catch (e) {
    if (String(e.code || '').includes('CONSTRAINT')) throw Err.conflict('该部门仍被其他数据引用或引用了无效数据，保存失败')
    throw e
  }
  audit({ actorUserId: actor.id, actorAccount: actor.login_account, action: 'DEPT_UPDATE', targetType: 'DEPARTMENT', targetId: id, detail: { name, parentId } })
  return { id }
}

function collectDescendants(id) {
  const db = getDb()
  const out = []
  const walk = (pid) => {
    for (const row of db.prepare('SELECT id FROM departments WHERE parent_id = ?').all(pid)) {
      out.push(row.id); walk(row.id)
    }
  }
  walk(id)
  return out
}

export function deleteDept(id, actor) {
  const db = getDb()
  if (!db.prepare('SELECT 1 FROM departments WHERE id = ?').get(id)) throw Err.notFound('部门不存在')
  const children = db.prepare('SELECT COUNT(*) AS n FROM departments WHERE parent_id = ?').get(id).n
  const users = db.prepare('SELECT COUNT(*) AS n FROM users WHERE dept_id = ?').get(id).n
  // FR-DEPT-02：存在凭证的部门不可删除，提示先迁移
  const creds = db.prepare('SELECT COUNT(*) AS n FROM credentials WHERE owner_dept_id = ?').get(id).n
  if (children > 0) throw Err.conflict('存在子部门，不可删除')
  if (users > 0) throw Err.conflict('存在用户，不可删除')
  if (creds > 0) throw Err.conflict(`该部门下存在 ${creds} 条凭证，请先迁移凭证后再删除`)
  try {
    db.prepare('DELETE FROM departments WHERE id = ?').run(id)
  } catch (e) {
    // 兜底：其他外键约束（如部门负责人引用）也转成 409 业务错误
    if (String(e.code || '').includes('CONSTRAINT')) throw Err.conflict('该部门仍被其他数据引用，不可删除')
    throw e
  }
  audit({ actorUserId: actor.id, actorAccount: actor.login_account, action: 'DEPT_DELETE', targetType: 'DEPARTMENT', targetId: id })
  return { id }
}
