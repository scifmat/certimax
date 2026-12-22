// 角色权限接口（需 role:manage 权限）。
import { Router } from 'express'
import { z } from 'zod'
import { ok } from '../../utils/response.js'
import { validate } from '../../middleware/validate.js'
import { requirePermission } from '../../middleware/permission.js'
import * as service from './service.js'

const router = Router()
router.use(requirePermission('role:manage'))

const idParam = z.object({ params: z.object({ id: z.coerce.number().int().positive() }) })
const saveSchema = z.object({
  body: z.object({
    code: z.string().min(3).max(32).optional(),
    name: z.string().min(1).max(50),
    description: z.string().max(200).optional().default(''),
    data_scope: z.enum(['ALL', 'DEPT_TREE', 'SELF']),
    permissions: z.array(z.string()).default([])
  })
})
const updateSchema = saveSchema.omit({ body: true }).extend({
  body: saveSchema.shape.body.omit({ code: true })
})

router.get('/', (req, res) => ok(res, service.listRoles()))
router.post('/', validate(saveSchema), (req, res) => ok(res, service.createRole(req.body, req.user), '角色已创建'))
router.put('/:id', validate(idParam.merge(updateSchema)), (req, res) => ok(res, service.updateRole(req.params.id, req.body, req.user), '角色已保存'))
router.delete('/:id', validate(idParam), (req, res) => ok(res, service.deleteRole(req.params.id, req.user), '角色已删除'))

export default router
