// 会话鉴权中间件：解析令牌 → 校验会话 → 用户启用状态 → 强制改密放行 → 写接口自定义头。
import { getDb } from '../db/index.js'
import { resolveSession, getTokenFromReq } from '../modules/auth/session.js'
import { AppError } from '../utils/response.js'
import { audit } from '../db/index.js'

// 强制改密状态下允许的接口白名单
const PW_CHANGE_ALLOW = [
  ['POST', '/api/auth/change-password'],
  ['POST', '/api/auth/logout'],
  ['GET', '/api/auth/me']
]

function attachSession(req) {
  const token = getTokenFromReq(req)
  req.sessionToken = token
  const user = resolveSession(token)
  if (!user) return null
  req.user = user
  return user
}

// 可选登录：不强制，用于退出接口
export function optionalAuth(req, res, next) {
  attachSession(req)
  next()
}

// 必须登录
export function requireAuth(req, res, next) {
  const user = attachSession(req)
  if (!user) return next(new AppError(401, 'UNAUTHORIZED', '未登录或会话已失效，请重新登录'))
  next()
}

// 全局鉴权：挂在 /api 上，处理强制改密放行与写接口自定义头
export function authGate(req, res, next) {
  const user = attachSession(req)
  if (!user) return next(new AppError(401, 'UNAUTHORIZED', '未登录或会话已失效，请重新登录'))

  if (user.must_change_password) {
    const key = [req.method, req.path]
    const allowed = PW_CHANGE_ALLOW.some(([m, p]) => m === key[0] && p === key[1])
    if (!allowed) {
      return next(new AppError(403, 'PASSWORD_CHANGE_REQUIRED', '首次登录必须先修改密码'))
    }
  }

  // 写接口要求 X-Requested-With 自定义头（CSRF 防护的一环）
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    if (req.headers['x-requested-with'] !== 'XMLHttpRequest') {
      audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'FORBIDDEN', result: 'FAIL', detail: { reason: '缺少 X-Requested-With' }, ip: req.ip, userAgent: req.headers['user-agent'] || '' })
      return next(new AppError(403, 'FORBIDDEN', '请求被拒绝：缺少必需的自定义请求头'))
    }
  }
  next()
}

// 超级管理员专属（init-admin 之外的管理接口按需使用）
export function requireSuperAdmin(req, res, next) {
  const role = getDb().prepare('SELECT code FROM roles WHERE id = ?').get(req.user.role_id)
  if (req.user.is_super_admin !== 1 && (!role || role.code !== 'SYS_ADMIN')) {
    audit({ actorUserId: req.user.id, actorAccount: req.user.login_account, action: 'FORBIDDEN', result: 'FAIL', detail: { reason: '仅超级管理员可执行此操作' }, ip: req.ip, userAgent: req.headers['user-agent'] || '' })
    return next(new AppError(403, 'FORBIDDEN', '仅超级管理员可执行此操作'))
  }
  next()
}

export function currentUserPermissions(req) {
  return getDb().prepare('SELECT permission_code FROM role_permissions WHERE role_id = ?').all(req.user.role_id).map((r) => r.permission_code)
}
