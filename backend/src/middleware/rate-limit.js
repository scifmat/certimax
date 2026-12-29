// 接口限流：登录每 IP 每分钟 10 次；敏感查看/导出按需扩展。
import rateLimit from 'express-rate-limit'
import { AppError } from '../utils/response.js'

const handler = (req, res, next, options) => {
  res.status(429).json({ code: 429, message: options.message, data: null })
}

// 登录限流单独返回剩余等待秒数（与 Retry-After 头同源），不改变 10 次/分钟/IP 策略
const loginHandler = (req, res, next, options) => {
  const resetAt = req.rateLimit?.resetTime
  const seconds = Math.max(1, resetAt ? Math.ceil((resetAt.getTime() - Date.now()) / 1000) : Math.ceil(options.windowMs / 1000))
  const message = `登录请求过于频繁，请 ${seconds} 秒后再试`
  res.setHeader('Retry-After', String(seconds))
  res.status(429).json({ code: 429, message, data: { retryAfterSeconds: seconds } })
}

// 默认保持 10 次/分钟/IP；窗口仅用于受控回归测试加速恢复，生产默认 60s 不变
export const loginLimiter = rateLimit({
  windowMs: Number(process.env.CERTIMAX_LOGIN_RATE_WINDOW_MS || 60 * 1000),
  limit: Number(process.env.CERTIMAX_LOGIN_RATE_LIMIT || 10),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: '登录请求过于频繁，请稍后再试',
  handler: loginHandler,
  skip: (req) => false
})

export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: '操作过于频繁，请稍后再试',
  handler
})

// 敏感查看：每用户每分钟 20 次（按会话用户键流控）
export const secretViewLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.CERTIMAX_SECRET_VIEW_RATE_LIMIT || 20),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: '查看敏感信息过于频繁，请稍后再试',
  handler,
  keyGenerator: (req) => `secretview:${req.user ? req.user.id : (req.ip || 'unknown')}`
})

// 审计导出：每用户每分钟 10 次
export const exportLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: '导出过于频繁，请稍后再试',
  handler,
  keyGenerator: (req) => `export:${req.user ? req.user.id : (req.ip || 'unknown')}`
})

// 证照导出：预览 60 次/分钟/IP、生成 5 次/分钟/IP；生产默认不变，测试可用环境变量放宽
export const certExportPreviewLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT || 60),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: '水印预览请求过于频繁，请稍后再试',
  handler
})

export const certExportGenerateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT || 5),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: '证照导出生成过于频繁，请稍后再试',
  handler
})

export { AppError }
