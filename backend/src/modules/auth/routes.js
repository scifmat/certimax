// 认证接口：登录、退出、改密、本人信息。无注册、无找回密码。
import { Router } from 'express'
import { z } from 'zod'
import { ok } from '../../utils/response.js'
import { validate } from '../../middleware/validate.js'
import { requireAuth } from '../../middleware/auth.js'
import { SESSION_COOKIE_NAME, sessionCookieOptions } from './session.js'
import { login, changeOwnPassword, getMe } from './service.js'
import { getDb } from '../../db/index.js'
import { asyncHandler } from '../../utils/async-handler.js'

const router = Router()

const loginSchema = z.object({
  body: z.object({
    account: z.string().min(1, '请输入登录账号').max(64),
    password: z.string().min(1, '请输入密码').max(128)
  })
})
const changeSchema = z.object({
  body: z.object({
    oldPassword: z.string().min(1, '请输入当前密码'),
    newPassword: z.string().min(1, '请输入新密码'),
    confirmPassword: z.string().min(1, '请再次输入新密码')
  })
})

// 登录
router.post('/login', validate(loginSchema), asyncHandler(async (req, res) => {
  const result = await login(req.body, { ip: req.ip, userAgent: req.headers['user-agent'] || '' })
  if (!result.ok) return res.status(401).json({ code: 401, message: result.message, data: null })
  res.cookie(SESSION_COOKIE_NAME, result.token, sessionCookieOptions())
  return ok(res, { mustChangePassword: result.mustChangePassword, me: result.me })
}))

// 退出在 app.js 中单独挂载（兼容令牌已失效时仍能清除 Cookie）

// 获取本人信息（强制改密状态下也放行）
router.get('/me', requireAuth, (req, res) => {
  const user = getDb().prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)
  return ok(res, getMe(user))
})

// 修改本人密码（强制改密状态下放行）
router.post('/change-password', requireAuth, validate(changeSchema), asyncHandler(async (req, res) => {
  const result = await changeOwnPassword(req.user, req.body, { ip: req.ip, userAgent: req.headers['user-agent'] || '' })
  res.clearCookie(SESSION_COOKIE_NAME, { path: '/' })
  return ok(res, result, '密码已修改，请使用新密码重新登录')
}))

export default router
