// 角色权限业务：列表、创建、编辑、删除；内置角色不可删，系统管理员角色锁定。
import { getDb, nowISO, audit } from '../../db/index.js'
import { Err } from '../../utils/response.js'
import { ALL_PERMISSION_CODES, SYSTEM_PERMISSION_CODES } from '../../config/constants.js'

export function listRoles() {
  const db = getDb()
  const roles = db.prepare('SELECT * FROM roles ORDER BY id').all()
  return roles.map((r) => ({
    ...r,
    permissions: db.prepare('SELECT permission_code FROM role_permissions WHERE role_id = ?').all(r.id).map((x) => x.permission_code),
    userCount: db.prepare('SELECT COUNT(*) AS n FROM users WHERE role_id = ?').get(r.id).n
  }))
}

export function createRole(form, actor) {
  const db = getDb()
  const code = String(form.code || '').trim().toUpperCase()
  if (!/^[A-Z0-9_]{3,32}$/.test(code)) throw Err.validation('角色编码须为 3–32 位大写字母、数字或下划线')
  if (db.prepare('SELECT 1 FROM roles WHERE code = ?').get(code)) throw Err.conflict('角色编码已存在')
  const name = String(form.name || '').trim()
  if (!name) throw Err.validation('角色名称不能为空')
  const perms = Array.isArray(form.permissions) ? form.permissions.filter((p) => ALL_PERMISSION_CODES.includes(p)) : []
  const illegal = perms.filter((p) => SYSTEM_PERMISSION_CODES.includes(p))
  if (illegal.length) throw Err.validation(`系统管理权限仅系统管理员角色可用：${illegal.join('、')}`)
  const now = nowISO()
  const run = db.transaction(() => {
    const info = db.prepare(`INSERT INTO roles (code, name, description, data_scope, is_builtin, is_locked, created_at, updated_at)
      VALUES (?, ?, ?, ?, 0, 0, ?, ?)`).run(code, name, String(form.description || ''), form.data_scope || 'SELF', now, now)
    const id = Number(info.lastInsertRowid)
    const ins = db.prepare('INSERT INTO role_permissions (role_id, permission_code) VALUES (?, ?)')
    for (const p of perms) ins.run(id, p)
    return id
  })
  const id = run()
  audit({ actorUserId: actor.id, actorAccount: actor.login_account, action: 'ROLE_CREATE', targetType: 'ROLE', targetId: id, detail: { code, name, permissions: perms } })
  return listRoles().find((r) => r.id === id)
}

export function updateRole(id, form, actor) {
  const db = getDb()
  const role = db.prepare('SELECT * FROM roles WHERE id = ?').get(id)
  if (!role) throw Err.notFound('角色不存在')
  if (role.is_locked) throw Err.conflict('系统管理员角色的权限与数据范围已锁定，不可修改')
  const perms = Array.isArray(form.permissions) ? form.permissions.filter((p) => ALL_PERMISSION_CODES.includes(p)) : []
  const illegal = perms.filter((p) => SYSTEM_PERMISSION_CODES.includes(p))
  if (illegal.length) throw Err.validation(`系统管理权限仅系统管理员角色可用：${illegal.join('、')}`)
  const run = db.transaction(() => {
    db.prepare(`UPDATE roles SET name = ?, description = ?, data_scope = ?, updated_at = ? WHERE id = ?`)
      .run(String(form.name ?? role.name).trim(), String(form.description ?? role.description), form.data_scope ?? role.data_scope, nowISO(), id)
    db.prepare('DELETE FROM role_permissions WHERE role_id = ?').run(id)
    const ins = db.prepare('INSERT INTO role_permissions (role_id, permission_code) VALUES (?, ?)')
    for (const p of perms) ins.run(id, p)
  })
  run()
  audit({ actorUserId: actor.id, actorAccount: actor.login_account, action: 'ROLE_UPDATE', targetType: 'ROLE', targetId: id, detail: { code: role.code, permissions: perms, dataScope: form.data_scope } })
  return listRoles().find((r) => r.id === id)
}

export function deleteRole(id, actor) {
  const db = getDb()
  const role = db.prepare('SELECT * FROM roles WHERE id = ?').get(id)
  if (!role) throw Err.notFound('角色不存在')
  if (role.is_builtin) throw Err.conflict('内置角色不可删除')
  if (role.is_locked) throw Err.conflict('系统管理员角色不可删除')
  const users = db.prepare('SELECT COUNT(*) AS n FROM users WHERE role_id = ?').get(id).n
  if (users > 0) throw Err.conflict('存在用户关联的角色不可删除')
  db.prepare('DELETE FROM roles WHERE id = ?').run(id)
  audit({ actorUserId: actor.id, actorAccount: actor.login_account, action: 'ROLE_DELETE', targetType: 'ROLE', targetId: id, detail: { code: role.code } })
  return { id }
}
