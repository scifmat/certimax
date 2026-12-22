// Pino 结构化日志 + 脱敏清单：密码、令牌、Cookie、敏感明文一律不落日志。
import pino from 'pino'
import { config } from '../config/index.js'

const redactPaths = [
  'req.headers.cookie',
  'req.headers.authorization',
  'req.headers["x-requested-with"]',
  'password', 'oldPassword', 'newPassword', 'confirmPassword',
  'req.body.password', 'req.body.oldPassword', 'req.body.newPassword', 'req.body.confirmPassword',
  'token', 'sessionToken', 'password_hash', 'encrypted_value', 'iv', 'auth_tag'
]

export const logger = pino({
  level: config.logLevel,
  redact: { paths: redactPaths, censor: '[REDACTED]' }
})

// 请求日志中间件（轻量，仅记录必要字段，不记录 body）
export function requestLogger(req, res, next) {
  const start = Date.now()
  res.on('finish', () => {
    logger.info({
      method: req.method,
      path: req.path,
      status: res.statusCode,
      durationMs: Date.now() - start,
      ip: req.ip,
      userId: req.user ? req.user.id : null
    }, 'request')
  })
  next()
}
