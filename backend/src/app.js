// Express 应用装配：中间件、路由、错误处理。
// 请求链固定：参数校验 → 会话鉴权 → 功能权限 → 数据范围 → 业务处理 → 统一响应。
import express from 'express'
import helmet from 'helmet'
import compression from 'compression'
import cookieParser from 'cookie-parser'
import path from 'node:path'
import { config } from './config/index.js'
import { requestLogger } from './utils/logger.js'
import { authGate, optionalAuth, requireSuperAdmin } from './middleware/auth.js'
import { apiLimiter, loginLimiter } from './middleware/rate-limit.js'
import { notFoundHandler, errorHandler } from './middleware/error.js'
import authRoutes from './modules/auth/routes.js'
import usersRoutes from './modules/users/routes.js'
import departmentsRoutes from './modules/departments/routes.js'
import rolesRoutes from './modules/roles/routes.js'
import grantsRoutes from './modules/vault/grants-routes.js'
import credentialsRoutes from './modules/credentials/routes.js'
import filesRoutes from './modules/files/routes.js'
import vaultRoutes from './modules/vault/routes.js'
import auditRoutes from './modules/audit/routes.js'
import alertsRoutes from './modules/alerts/routes.js'
import notificationsRoutes from './modules/notifications/routes.js'
import dashboardRoutes from './modules/dashboard/routes.js'
import renewalsRoutes from './modules/renewals/routes.js'
import importExportRoutes from './modules/import-export/routes.js'
import refRoutes from './modules/ref/routes.js'
import configRoutes from './modules/config/routes.js'
import { healthStatus, publicHealthStatus } from './modules/health/service.js'
import brandRoutes from './modules/branding/routes.js'
import backupRoutes from './modules/backup/routes.js'
import certExportRoutes from './modules/certificate-exports/routes.js'
import { checkChineseFontWarning } from './modules/certificate-exports/watermark.js'
import { logout } from './modules/auth/service.js'

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', config.trustProxy)

  // 生产 HTTPS 由 cookieSecure 决定；内网纯 HTTP（cookieSecure=false）关闭 HSTS，
  // 否则浏览器缓存 HSTS 后会对局域网 HTTP 主机强制升级 HTTPS 导致无法访问。
  app.use(helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: false,
    hsts: config.cookieSecure ? undefined : false
  }))
  app.use(compression())
  app.use(express.json({ limit: '1mb' }))
  app.use(cookieParser())
  app.use(requestLogger)

  // 公共健康检查（无需鉴权）：仅最小存活信息，供部署冒烟/CI/监控使用
  app.get('/api/health', (req, res) => {
    const data = publicHealthStatus()
    res.status(data.status === 'up' ? 200 : 503).json({ code: 0, message: 'ok', data })
  })

  // 公开品牌信息（登录前可读，仅品牌字段；Logo 写操作在路由内单独鉴权 + config:manage）
  app.use('/api/branding', brandRoutes)

  // 公开接口：登录（限流）。退出用 optionalAuth 挂在鉴权前，兼容令牌失效场景。
  app.use('/api/auth', loginLimiter)
  app.post('/api/auth/logout', optionalAuth, (req, res) => {
    if (req.user) logout(req.sessionToken, req.user)
    res.clearCookie('certimax_session', { path: '/' })
    res.json({ code: 0, message: 'ok', data: { loggedOut: true } })
  })
  app.use('/api/auth', authRoutes)

  // 以下所有接口需会话鉴权 + 强制改密放行 + 写接口自定义头
  app.use('/api', apiLimiter)
  app.use('/api', authGate)

  // 详细健康信息仅超级管理员可访问（进程、数据库、磁盘与最近任务）
  app.get('/api/health/detail', requireSuperAdmin, (req, res) => {
    const data = healthStatus()
    res.status(data.status === 'up' ? 200 : 503).json({ code: 0, message: 'ok', data })
  })

  app.use('/api/ref', refRoutes)
  app.use('/api/config', configRoutes)
  app.use('/api/backups', backupRoutes)
  app.use('/api/credentials', credentialsRoutes)
  app.use('/api/files', filesRoutes)
  app.use('/api/users', usersRoutes)
  app.use('/api/departments', departmentsRoutes)
  app.use('/api/roles', rolesRoutes)
  app.use('/api/vault', vaultRoutes)
  app.use('/api/secret-grants', grantsRoutes)
  app.use('/api/audit', auditRoutes)
  app.use('/api/alerts', alertsRoutes)
  app.use('/api/notifications', notificationsRoutes)
  app.use('/api/dashboard', dashboardRoutes)
  app.use('/api/renewals', renewalsRoutes)
  app.use('/api/import-export', importExportRoutes)
  app.use('/api/certificate-exports', certExportRoutes)
  // 启动只记录中文字体警告，不阻断其他模块；预览/生成时严格检测
  checkChineseFontWarning()

  // 静态前端（若由 Express 托管）
  const distDir = path.resolve(config.backendRoot, '..', 'frontend', 'dist')
  app.use(express.static(distDir))

  app.use(notFoundHandler)
  app.use(errorHandler)
  return app
}
