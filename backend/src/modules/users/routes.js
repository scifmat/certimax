// 用户管理接口（需 user:manage 权限）。
import { Router } from 'express'
import { z } from 'zod'
import { ok } from '../../utils/response.js'
import { validate } from '../../middleware/validate.js'
import { requirePermission } from '../../middleware/permission.js'
import { requireSuperAdmin } from '../../middleware/auth.js'
import { asyncHandler } from '../../utils/async-handler.js'
import * as service from './service.js'

const router = Router()
router.use(requirePermission('user:manage'))

const idParam = z.object({ params: z.object({ id: z.coerce.number().int().positive() }) })
const createSchema = z.object({
  body: z.object({
    login_account: z.string().min(4).max(32),
    name: z.string().min(1).max(50),
    password: z.string().min(1),
    role_id: z.number().int().positive(),
    dept_id: z.number().int().positive(),
    employee_no: z.string().max(32).optional().default('')
  })
})
const updateSchema = z.object({
  body: z.object({
    name: z.string().min(1).max(50).optional(),
    employee_no: z.string().max(32).optional(),
    role_id: z.number().int().positive().optional(),
    dept_id: z.number().int().positive().optional()
  })
})
const statusSchema = z.object({
  body: z.object({
    status: z.enum(['ENABLED', 'DISABLED']).optional(),
    employmentStatus: z.enum(['ACTIVE', 'LEFT']).optional()
  })
})

router.get('/', (req, res) => ok(res, service.listUsers()))
router.get('/:id', validate(idParam), (req, res) => ok(res, service.getUser(req.params.id)))
router.post('/', validate(createSchema), asyncHandler(async (req, res) => ok(res, await service.createUser(req.body, req.user), '用户已创建')))
router.put('/:id', validate(idParam.merge(updateSchema)), (req, res) => ok(res, service.updateUser(req.params.id, req.body, req.user), '用户已保存'))
router.post('/:id/status', validate(idParam.merge(statusSchema)), (req, res) => ok(res, service.setUserStatus(req.params.id, req.body, req.user), '状态已更新'))
router.post('/:id/reset-password', validate(idParam), asyncHandler(async (req, res) => ok(res, await service.resetUserPassword(req.params.id, req.user), '密码已重置')))
router.post('/:id/super', validate(idParam.merge(z.object({ body: z.object({ flag: z.boolean() }) }))), requireSuperAdmin, (req, res) => ok(res, service.setSuperAdmin(req.params.id, req.body.flag, req.user), '超级管理员标记已更新'))
router.get('/:id/open-tasks', validate(idParam), (req, res) => ok(res, service.openTasksOfUser(req.params.id)))
router.post('/:id/sync-dept', validate(idParam), (req, res) => ok(res, service.syncUserCredentialDept(req.params.id, req.user), '同步完成'))

export default router
