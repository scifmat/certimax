// 系统配置接口：仅 config:manage（系统管理员），固定项只读。
import { Router } from 'express'
import { z } from 'zod'
import { ok } from '../../utils/response.js'
import { validate } from '../../middleware/validate.js'
import { requirePermission } from '../../middleware/permission.js'
import { FIXED_CONFIGS } from './constants.js'
import * as service from './service.js'

const router = Router()
router.use(requirePermission('config:manage'))

router.get('/', (req, res) => ok(res, { ...service.listConfigs(), fixed: FIXED_CONFIGS }))

const updateSchema = z.object({
  body: z.object({
    changes: z.array(z.object({
      key: z.string().min(1),
      value: z.union([z.string(), z.number(), z.array(z.string())])
    })).min(1)
  })
})
router.put('/', validate(updateSchema), (req, res) =>
  ok(res, service.updateConfigs(req.body.changes, req.user, req.ip, req.headers['user-agent'] || ''), '配置已保存并即时生效'))

export default router
