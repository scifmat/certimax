// 接口限流：登录每 IP 每分钟 10 次；敏感查看/导出按需扩展。
import rateLimit from 'express-rate-limit'
import { AppError } from '../utils/response.js'

const handler = (req, res, next, options) => {
  res.status(429).json({ code: 429, message: options.message, data: null })
}

export const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.CERTIMAX_LOGIN_RATE_LIMIT || 10),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: '登录请求过于频繁，请一分钟后再试',
  handler,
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

export { AppError }
