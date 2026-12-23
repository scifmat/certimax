// 认证业务：登录、退出、修改本人密码、获取本人信息、强制改密放行判定。
import { getDb, nowISO, configNumber, audit } from '../../db/index.js'
import { hashPassword, verifyPassword, validatePassword } from '../../utils/password.js'
import { AppError, Err } from '../../utils/response.js'
import { createSession, revokeSession, revokeAllSessions } from './session.js'
import { removeBootstrapPasswordFile } from './bootstrap.js'
import { canViewSecret } from '../../middleware/permission.js'
import { SYSTEM_PERMISSION_CODES } from '../../config/constants.js'

const ACCOUNT_RE = /^[a-z0-9._-]{4,32}$/

export function getMe(user) {
  const db = getDb()
  const role = db.prepare('SELECT id, code, name, data_scope FROM roles WHERE id = ?').get(user.role_id)
  const dept = db.prepare('SELECT id, name, parent_id FROM departments WHERE id = ?').get(user.dept_id)
  const isSysAdmin = user.is_super_admin === 1 || (role && role.code === 'SYS_ADMIN')
  const permissions = db.prepare('SELECT permission_code FROM role_permissions WHERE role_id = ?').all(user.role_id)
    .map((r) => r.permission_code)
    .filter((p) => isSysAdmin || !SYSTEM_PERMISSION_CODES.includes(p))
  // 与后端 viewSecret 判定同源：超管默认可查看，其他角色需显式授权
  const secretViewAllowed = canViewSecret(user)
  return {
    id: user.id,
    account: user.login_account,
    name: user.name,
    employeeNo: user.employee_no,
    role: role ? { id: role.id, code: role.code, name: role.name, dataScope: role.data_scope } : null,
    dept: dept ? { id: dept.id, name: dept.name, parentId: dept.parent_id } : null,
    permissions,
    dataScope: role ? role.data_scope : null,
    isSuperAdmin: !!user.is_super_admin,
    mustChangePassword: !!user.must_change_password,
    status: user.status,
    employmentStatus: user.employment_status,
    lastLoginAt: user.last_login_at || null,
    canViewSecret: secretViewAllowed
  }
}

export async function login({ account, password }, { ip = '', userAgent = '' } = {}) {
  const db = getDb()
  const acc = String(account || '').trim().toLowerCase()
  if (!ACCOUNT_RE.test(acc)) {
    audit({ actorAccount: acc, action: 'LOGIN_FAIL', result: 'FAIL', detail: { reason: '账号格式非法' }, ip, userAgent })
    return { ok: false, message: '账号或密码错误' }
  }
  let user = db.prepare('SELECT * FROM users WHERE login_account = ?').get(acc)

  // 账号不存在时也执行一次哈希，避免通过响应时间推断账号是否存在
  if (!user) {
    await hashPassword(password || 'dummy-password-for-timing')
    audit({ actorAccount: acc, action: 'LOGIN_FAIL', result: 'FAIL', detail: { reason: '账号不存在' }, ip, userAgent })
    return { ok: false, message: '账号或密码错误' }
  }

  const now = Date.now()
  if (user.locked_until && new Date(user.locked_until).getTime() > now) {
    const minutes = Math.max(1, Math.ceil((new Date(user.locked_until).getTime() - now) / 60000))
    audit({ actorUserId: user.id, actorAccount: acc, action: 'LOGIN_FAIL', result: 'FAIL', detail: { reason: '账号锁定中' }, ip, userAgent })
    return { ok: false, message: `账号已锁定，请 ${minutes} 分钟后重试或联系系统管理员` }
  }
  if (user.status !== 'ENABLED') {
    audit({ actorUserId: user.id, actorAccount: acc, action: 'LOGIN_FAIL', result: 'FAIL', detail: { reason: '账号已停用' }, ip, userAgent })
    return { ok: false, message: '账号已停用，请联系系统管理员' }
  }

  const matched = await verifyPassword(user.password_hash, String(password || ''))
  if (!matched) {
    const maxFail = configNumber('loginMaxFailures', 5)
    const lockMin = configNumber('loginLockMinutes', 15)
    const failed = (user.failed_login_count || 0) + 1
    if (failed >= maxFail) {
      const lockedUntil = new Date(now + lockMin * 60000).toISOString()
      db.prepare('UPDATE users SET failed_login_count = 0, locked_until = ? WHERE id = ?').run(lockedUntil, user.id)
      audit({ actorUserId: user.id, actorAccount: acc, action: 'LOGIN_LOCK', detail: { reason: `连续 ${maxFail} 次密码错误`, lockMinutes: lockMin }, ip, userAgent })
      return { ok: false, message: `连续 ${maxFail} 次密码错误，账号已锁定 ${lockMin} 分钟` }
    }
    db.prepare('UPDATE users SET failed_login_count = ? WHERE id = ?').run(failed, user.id)
    audit({ actorUserId: user.id, actorAccount: acc, action: 'LOGIN_FAIL', result: 'FAIL', detail: { reason: '密码错误', failedCount: failed }, ip, userAgent })
    return { ok: false, message: '账号或密码错误' }
  }

  // 登录成功：清零失败计数、更新最后登录、新建令牌（防会话固定）
  db.prepare(`UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = ?, last_login_ip = ? WHERE id = ?`)
    .run(nowISO(), ip, user.id)
  const session = createSession(user.id, ip, userAgent)
  audit({ actorUserId: user.id, actorAccount: acc, action: 'LOGIN', targetType: 'USER', targetId: user.id, ip, userAgent })
  user = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id)
  return { ok: true, token: session.token, cookieName: session.cookieName, expiresAt: session.expiresAt, mustChangePassword: !!user.must_change_password, me: getMe(user) }
}

export function logout(token, user) {
  revokeSession(token)
  if (user) {
    audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'LOGOUT', targetType: 'USER', targetId: user.id })
  }
}

export async function changeOwnPassword(user, { oldPassword, newPassword, confirmPassword }, { ip = '', userAgent = '' } = {}) {
  const db = getDb()
  if (!oldPassword) throw Err.validation('请输入当前密码')
  if (newPassword !== confirmPassword) throw Err.validation('两次输入的新密码不一致')
  const matched = await verifyPassword(user.password_hash, String(oldPassword))
  if (!matched) {
    audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'PASSWORD_CHANGE', result: 'FAIL', detail: { reason: '当前密码不正确' }, ip, userAgent })
    throw Err.validation('当前密码不正确')
  }
  const err = validatePassword(String(newPassword), user.login_account)
  if (err) throw Err.validation(err)
  // 不得与当前密码相同：库里只有哈希，用 verify 判定
  if (await verifyPassword(user.password_hash, String(newPassword))) {
    throw Err.validation('新密码不得与当前密码相同')
  }
  const now = nowISO()
  const newHash = await hashPassword(String(newPassword))
  db.prepare(`UPDATE users SET password_hash = ?, password_algo = 'argon2id', must_change_password = 0,
    password_changed_at = ?, updated_at = ? WHERE id = ?`).run(newHash, now, now, user.id)
  // 改密后该用户全部会话失效（含当前）
  revokeAllSessions(user.id)
  removeBootstrapPasswordFile()
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'PASSWORD_CHANGE', targetType: 'USER', targetId: user.id, ip, userAgent })
  return { changed: true }
}
