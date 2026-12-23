// 功能权限校验：从数据库实时读取角色权限码，权限变更即时生效。
import { getDb } from '../db/index.js'
import { AppError } from '../utils/response.js'
import { audit } from '../db/index.js'
import { SYSTEM_PERMISSION_CODES } from '../config/constants.js'

export function requirePermission(code) {
  return (req, res, next) => {
    // 系统管理权限仅系统管理员（超管标记或 SYS_ADMIN 角色）可行使，防止历史误配越权
    if (SYSTEM_PERMISSION_CODES.includes(code)) {
      const role = getDb().prepare('SELECT code FROM roles WHERE id = ?').get(req.user.role_id)
      if (req.user.is_super_admin !== 1 && (!role || role.code !== 'SYS_ADMIN')) {
        audit({ actorUserId: req.user.id, actorAccount: req.user.login_account, action: 'FORBIDDEN', result: 'FAIL', detail: { reason: `系统管理权限仅系统管理员可用：${code}` }, ip: req.ip, userAgent: req.headers['user-agent'] || '' })
        return next(new AppError(403, 'FORBIDDEN', '无权限：系统管理权限仅系统管理员可用'))
      }
    }
    const row = getDb().prepare('SELECT permission_code FROM role_permissions WHERE role_id = ? AND permission_code = ?')
      .get(req.user.role_id, code)
    if (!row) {
      audit({ actorUserId: req.user.id, actorAccount: req.user.login_account, action: 'FORBIDDEN', result: 'FAIL', detail: { reason: `缺少权限码 ${code}` }, ip: req.ip, userAgent: req.headers['user-agent'] || '' })
      return next(new AppError(403, 'FORBIDDEN', '无权限：当前角色缺少该操作权限'))
    }
    next()
  }
}

// 敏感信息查看权限（产品决策：超级管理员默认允许，仍需二次确认/审计/限流/30 秒遮罩）：
// 超管(is_super_admin=1 或 SYS_ADMIN 角色) 或 角色授权(secret:view) 或 用户级补充授权
export function canViewSecret(user) {
  if (!user) return false
  if (user.is_super_admin === 1 || user.is_super_admin === true) return true
  const db = getDb()
  const role = db.prepare('SELECT code FROM roles WHERE id = ?').get(user.role_id)
  if (role && role.code === 'SYS_ADMIN') return true
  const roleGrant = db.prepare("SELECT 1 FROM role_permissions WHERE role_id = ? AND permission_code = 'secret:view'").get(user.role_id)
  const userGrant = db.prepare('SELECT 1 FROM user_secret_grants WHERE user_id = ?').get(user.id)
  return !!roleGrant || !!userGrant
}

export function requireSecretView(req, res, next) {
  if (!canViewSecret(req.user)) {
    return next(new AppError(403, 'FORBIDDEN', '无权限：未获得敏感信息查看授权'))
  }
  next()
}
