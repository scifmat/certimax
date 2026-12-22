// 用户管理业务：创建、编辑、禁用、离职、重置密码、角色/部门调整、超管标记、同步部门。
import { getDb, nowISO, audit } from '../../db/index.js'
import { hashPassword, validatePassword, generateStrongPassword } from '../../utils/password.js'
import { AppError, Err } from '../../utils/response.js'
import { assertNotLastSuperAdmin } from '../../utils/guards.js'
import { revokeAllSessions } from '../auth/session.js'
import { removeBootstrapPasswordFile } from '../auth/bootstrap.js'
import { assertNoOpenTasksForUser, openTasksOfUser } from '../renewals/service.js'

const ACCOUNT_RE = /^[a-z0-9._-]{4,32}$/

export function listUsers() {
  const db = getDb()
  const rows = db.prepare(`SELECT u.id, u.login_account, u.name, u.employee_no, u.role_id, u.dept_id,
    u.is_super_admin, u.status, u.employment_status, u.must_change_password, u.failed_login_count,
    u.locked_until, u.last_login_at, u.created_at, u.disabled_at,
    r.name AS role_name, r.code AS role_code, d.name AS dept_name
    FROM users u LEFT JOIN roles r ON r.id = u.role_id LEFT JOIN departments d ON d.id = u.dept_id
    ORDER BY u.id`).all()
  return rows.map((u) => ({ ...u, locked: !!(u.locked_until && new Date(u.locked_until).getTime() > Date.now()) }))
}

export function getUser(id) {
  const row = getDb().prepare('SELECT id, login_account, name, employee_no, role_id, dept_id, is_super_admin, status, employment_status, must_change_password, last_login_at, created_at FROM users WHERE id = ?').get(id)
  if (!row) throw Err.notFound('用户不存在')
  return row
}

export async function createUser(form, actor) {
  const db = getDb()
  const account = String(form.login_account || '').trim().toLowerCase()
  if (!ACCOUNT_RE.test(account)) throw Err.validation('登录账号须为 4–32 位小写字母、数字、点或连字符')
  if (db.prepare('SELECT 1 FROM users WHERE login_account = ?').get(account)) throw Err.conflict('登录账号已存在')
  if (!String(form.name || '').trim()) throw Err.validation('姓名不能为空')
  const role = db.prepare('SELECT id FROM roles WHERE id = ?').get(form.role_id)
  if (!role) throw Err.validation('角色不存在')
  const dept = db.prepare('SELECT id FROM departments WHERE id = ?').get(form.dept_id)
  if (!dept) throw Err.validation('部门不存在')
  const password = String(form.password || '')
  const perr = validatePassword(password, account)
  if (perr) throw Err.validation(perr)

  const now = nowISO()
  const hash = await hashPassword(password)
  const info = db.prepare(`INSERT INTO users (login_account, name, password_hash, password_algo, role_id, dept_id,
    employee_no, is_super_admin, status, employment_status, must_change_password, password_changed_at,
    created_by, created_at, updated_at)
    VALUES (?, ?, ?, 'argon2id', ?, ?, ?, 0, 'ENABLED', 'ACTIVE', 1, ?, ?, ?, ?)`).run(
    account, String(form.name).trim(), hash, form.role_id, form.dept_id, String(form.employee_no || '').trim(), now, actor.id, now, now
  )
  audit({ actorUserId: actor.id, actorAccount: actor.login_account, action: 'USER_CREATE', targetType: 'USER', targetId: Number(info.lastInsertRowid), detail: { account, name: form.name } })
  return getUser(Number(info.lastInsertRowid))
}

export function updateUser(id, form, actor) {
  const db = getDb()
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id)
  if (!user) throw Err.notFound('用户不存在')
  if (form.login_account && String(form.login_account).toLowerCase() !== user.login_account) {
    throw Err.validation('登录账号创建后不可修改')
  }
  const roleId = form.role_id ?? user.role_id
  const deptId = form.dept_id ?? user.dept_id
  if (!db.prepare('SELECT 1 FROM roles WHERE id = ?').get(roleId)) throw Err.validation('角色不存在')
  if (!db.prepare('SELECT 1 FROM departments WHERE id = ?').get(deptId)) throw Err.validation('部门不存在')
  // 修改角色：若目标用户是最后一个启用超管，且新角色非系统管理员，需拒绝
  if (roleId !== user.role_id) assertNotLastSuperAdmin(id)

  db.prepare(`UPDATE users SET name = ?, employee_no = ?, role_id = ?, dept_id = ?, updated_at = ? WHERE id = ?`)
    .run(String(form.name ?? user.name).trim(), String(form.employee_no ?? user.employee_no).trim(), roleId, deptId, nowISO(), id)
  audit({ actorUserId: actor.id, actorAccount: actor.login_account, action: 'USER_UPDATE', targetType: 'USER', targetId: id, detail: { name: form.name, roleId, deptId } })
  return getUser(id)
}

export function setUserStatus(id, { status, employmentStatus }, actor) {
  const db = getDb()
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id)
  if (!user) throw Err.notFound('用户不存在')
  const disabling = status === 'DISABLED' || employmentStatus === 'LEFT'
  if (disabling && user.status === 'ENABLED') {
    assertNotLastSuperAdmin(id)
    // BR-25：禁用/离职前必须先改派未关闭的续期任务，错误信息明确列出任务编号
    assertNoOpenTasksForUser(id)
  }

  const now = nowISO()
  const newStatus = employmentStatus === 'LEFT' ? 'DISABLED' : (status ?? user.status)
  const newEmp = employmentStatus ?? user.employment_status
  db.prepare(`UPDATE users SET status = ?, employment_status = ?, disabled_at = ?, disabled_by = ?, updated_at = ? WHERE id = ?`)
    .run(newStatus, newEmp, newStatus === 'DISABLED' ? now : null, newStatus === 'DISABLED' ? actor.id : null, now, id)
  if (newStatus === 'DISABLED') revokeAllSessions(id)
  audit({ actorUserId: actor.id, actorAccount: actor.login_account, action: newStatus === 'DISABLED' ? 'USER_DISABLE' : 'USER_ENABLE', targetType: 'USER', targetId: id, detail: { status: newStatus, employmentStatus: newEmp } })
  return getUser(id)
}

export async function resetUserPassword(id, actor) {
  const db = getDb()
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id)
  if (!user) throw Err.notFound('用户不存在')
  const temp = generateStrongPassword(user.login_account)
  const hash = await hashPassword(temp)
  const now = nowISO()
  db.prepare(`UPDATE users SET password_hash = ?, password_algo = 'argon2id', must_change_password = 1,
    failed_login_count = 0, locked_until = NULL, password_changed_at = ?, updated_at = ? WHERE id = ?`)
    .run(hash, now, now, id)
  revokeAllSessions(id)
  audit({ actorUserId: actor.id, actorAccount: actor.login_account, action: 'USER_RESET_PWD', targetType: 'USER', targetId: id, detail: { account: user.login_account } })
  return { tempPassword: temp }
}

export function setSuperAdmin(id, flag, actor) {
  const db = getDb()
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id)
  if (!user) throw Err.notFound('用户不存在')
  if (!flag && user.is_super_admin === 1 && user.status === 'ENABLED') assertNotLastSuperAdmin(id)
  db.prepare('UPDATE users SET is_super_admin = ?, updated_at = ? WHERE id = ?').run(flag ? 1 : 0, nowISO(), id)
  audit({ actorUserId: actor.id, actorAccount: actor.login_account, action: 'USER_SET_SUPER', targetType: 'USER', targetId: id, detail: { flag } })
  return getUser(id)
}

// 未关闭续期任务检查（阶段 5 接入真实 renewal_tasks）：阶段 1 占位已替换。
export { openTasksOfUser }

// 调岗同步名下凭证归属部门（BR-26）：真实更新并写变更历史
export function syncUserCredentialDept(id, actor) {
  const db = getDb()
  const user = db.prepare('SELECT id, dept_id FROM users WHERE id = ?').get(id)
  if (!user) throw Err.notFound('用户不存在')
  const targets = db.prepare('SELECT id, owner_dept_id FROM credentials WHERE owner_user_id = ? AND lifecycle = ?')
    .all(id, 'ACTIVE').filter((c) => c.owner_dept_id !== user.dept_id)
  const now = nowISO()
  const run = db.transaction(() => {
    for (const c of targets) {
      db.prepare('UPDATE credentials SET owner_dept_id = ?, updated_by = ?, updated_at = ? WHERE id = ?')
        .run(user.dept_id, actor.id, now, c.id)
      db.prepare(`INSERT INTO change_logs (credential_id, field_name, old_value, new_value, changed_by, change_source, changed_at)
        VALUES (?, '归属部门', ?, ?, ?, 'MANUAL', ?)`)
        .run(c.id, String(c.owner_dept_id), String(user.dept_id), actor.id, now)
    }
  })
  run()
  audit({ actorUserId: actor.id, actorAccount: actor.login_account, action: 'USER_UPDATE', targetType: 'USER', targetId: id,
    detail: { syncDept: true, deptId: user.dept_id, updated: targets.length } })
  return { updated: targets.length }
}
