// 部门树接口（需 dept:manage 权限）。
import { Router } from 'express'
import { z } from 'zod'
import { ok } from '../../utils/response.js'
import { validate } from '../../middleware/validate.js'
import { requirePermission } from '../../middleware/permission.js'
import * as service from './service.js'

const router = Router()
router.use(requirePermission('dept:manage'))

const idParam = z.object({ params: z.object({ id: z.coerce.number().int().positive() }) })
const saveSchema = z.object({
  body: z.object({
    name: z.string().min(1).max(50),
    parent_id: z.number().int().positive().nullable().optional(),
    manager_user_id: z.number().int().positive().nullable().optional(),
    sort_order: z.number().int().optional()
  })
})

router.get('/tree', (req, res) => ok(res, service.deptTree()))
router.get('/', (req, res) => ok(res, service.listDepartments()))
router.post('/', validate(saveSchema), (req, res) => ok(res, service.createDept(req.body, req.user), '部门已创建'))
router.put('/:id', validate(idParam.merge(saveSchema)), (req, res) => ok(res, service.updateDept(req.params.id, req.body, req.user), '部门已保存'))
router.delete('/:id', validate(idParam), (req, res) => ok(res, service.deleteDept(req.params.id, req.user), '部门已删除'))

export default router
