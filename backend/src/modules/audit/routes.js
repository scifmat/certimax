// 审计日志接口：只读查询 + CSV 导出。仅 audit:view（系统管理员）。
import { Router } from 'express'
import { z } from 'zod'
import { ok } from '../../utils/response.js'
import { validate } from '../../middleware/validate.js'
import { requirePermission } from '../../middleware/permission.js'
import { exportLimiter } from '../../middleware/rate-limit.js'
import * as service from './service.js'

const router = Router()
router.use(requirePermission('audit:view'))

const querySchema = z.object({
  query: z.object({
    page: z.string().optional(), pageSize: z.string().optional(),
    dateFrom: z.string().optional(), dateTo: z.string().optional(),
    actor: z.string().max(64).optional(), action: z.string().max(64).optional(),
    targetType: z.string().max(64).optional(), result: z.enum(['SUCCESS', 'FAIL']).optional(),
    keyword: z.string().max(50).optional()
  }).default({})
})

router.get('/', validate(querySchema), (req, res) => ok(res, service.listAudit(req.query)))

router.get('/export', exportLimiter, validate(querySchema), (req, res) => {
  const csv = service.exportAudit(req.query, req.user, req.ip, req.headers['user-agent'] || '')
  res.set('Content-Type', 'text/csv; charset=utf-8')
  res.set('Content-Disposition', `attachment; filename="audit-${Date.now()}.csv"`)
  res.set('X-Content-Type-Options', 'nosniff')
  return res.send(csv)
})

export default router
