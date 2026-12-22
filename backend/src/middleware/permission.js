// 功能权限校验：从数据库实时读取角色权限码，权限变更即时生效。
import { getDb } from '../db/index.js'
import { AppError } from '../utils/response.js'
import { audit } from '../db/index.js'

export function requirePermission(code) {
  return (req, res, next) => {
    const row = getDb().prepare('SELECT permission_code FROM role_permissions WHERE role_id = ? AND permission_code = ?')
      .get(req.user.role_id, code)
    if (!row) {
      audit({ actorUserId: req.user.id, actorAccount: req.user.login_account, action: 'FORBIDDEN', result: 'FAIL', detail: { reason: `缺少权限码 ${code}` }, ip: req.ip, userAgent: req.headers['user-agent'] || '' })
      return next(new AppError(403, 'FORBIDDEN', '无权限：当前角色缺少该操作权限'))
    }
    next()
  }
}

// 敏感信息查看权限：角色授权(permission_code=secret:view) 或 用户级补充授权
export function canViewSecret(user) {
  const db = getDb()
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
