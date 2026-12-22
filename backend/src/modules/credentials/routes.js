// 凭证台账接口。权限码：view/create/edit/archive/batch/transfer。数据范围在服务层统一注入。
import { Router } from 'express'
import { z } from 'zod'
import { ok } from '../../utils/response.js'
import { validate } from '../../middleware/validate.js'
import { requirePermission } from '../../middleware/permission.js'
import * as service from './service.js'

const router = Router()

// 列表/详情/变更历史：仅需 credential:view
const listSchema = z.object({
  query: z.object({
    page: z.string().optional(), pageSize: z.string().optional(),
    keyword: z.string().max(50).optional(),
    category: z.string().optional(), subcategory: z.string().optional(),
    owner_user_id: z.string().optional(), owner_dept_id: z.string().optional(),
    custodian_user_id: z.string().optional(), account_owner_user_id: z.string().optional(),
    expiry_from: z.string().optional(), expiry_to: z.string().optional(),
    is_long_term: z.string().optional(), is_silenced: z.string().optional(), tags: z.string().optional(),
    lifecycle: z.string().optional(),
    displayStatus: z.enum(['EXPIRED', 'EXPIRING', 'NORMAL', 'LONG_TERM', 'RENEWING', 'ARCHIVED']).optional(),
    sort: z.enum(['expiry', 'expiry_desc', 'updated', 'name']).optional()
  }).default({})
})
router.get('/', requirePermission('credential:view'), validate(listSchema), (req, res) => ok(res, service.listCredentials(req.user, req.query)))

// 批量操作（必须定义在 /:id 之前，避免 batch 被当作 id 匹配）
const batchIds = z.object({ body: z.object({ ids: z.array(z.number().int().positive()).min(1).max(500) }).passthrough() })
router.post('/batch/edit', requirePermission('credential:batch'), validate(batchIds), (req, res) => ok(res, service.batchEdit(req.user, req.body.ids, req.body), '批量修改完成'))
router.post('/batch/transfer', requirePermission('credential:transfer'), validate(batchIds), (req, res) => ok(res, service.batchTransfer(req.user, req.body.ids, req.body), '批量转移完成'))
const batchArchiveSchema = z.object({ body: z.object({ ids: z.array(z.number().int().positive()).min(1).max(500), reason: z.string().min(1, '请填写归档原因').max(500) }) })
router.post('/batch/archive', requirePermission('credential:archive'), validate(batchArchiveSchema), (req, res) => ok(res, service.batchArchive(req.user, req.body.ids, req.body.reason), '批量归档完成'))

const idParam = z.object({ params: z.object({ id: z.coerce.number().int().positive() }) })
router.get('/:id', requirePermission('credential:view'), validate(idParam), (req, res) => ok(res, service.getCredential(req.user, req.params.id)))
router.get('/:id/change-logs', requirePermission('credential:view'), validate(idParam), (req, res) => ok(res, service.changeLogsOf(req.user, req.params.id)))

// 新建：credential:create
const createSchema = z.object({
  body: z.object({
    name: z.string().max(200).optional(),
    category: z.string().optional(), subcategory: z.string().optional(),
    owner_user_id: z.number().int().positive().optional(), owner_dept_id: z.number().int().positive().optional(),
    tags: z.array(z.string()).max(10).optional(), notes: z.string().max(2000).optional(),
    updated_at: z.string().optional()
  }).passthrough()
})
router.post('/', requirePermission('credential:create'), validate(createSchema), (req, res) => ok(res, service.createCredential(req.user, req.body), '凭证已创建'))

// 编辑：credential:edit
const updateSchema = z.object({
  body: z.object({ updated_at: z.string().optional() }).passthrough()
})
router.put('/:id', requirePermission('credential:edit'), validate(idParam.merge(updateSchema)), (req, res) => ok(res, service.updateCredential(req.user, req.params.id, req.body), '凭证已保存'))

// 归档/恢复：credential:archive
const archiveSchema = z.object({ body: z.object({ reason: z.string().min(1, '请填写归档原因').max(500) }) })
router.post('/:id/archive', requirePermission('credential:archive'), validate(idParam.merge(archiveSchema)), (req, res) => ok(res, service.archiveCredential(req.user, req.params.id, req.body.reason), '凭证已归档'))
router.post('/:id/restore', requirePermission('credential:archive'), validate(idParam), (req, res) => ok(res, service.restoreCredential(req.user, req.params.id), '凭证已恢复'))

// 手动静默（阶段 4）：credential:edit + 数据范围
const silenceSchema = z.object({ body: z.object({ until: z.string().min(1, '请选择静默截止日期'), reason: z.string().min(1, '请填写静默原因').max(200) }) })
router.post('/:id/silence', requirePermission('credential:edit'), validate(idParam.merge(silenceSchema)), (req, res) =>
  ok(res, service.setSilence(req.user, req.params.id, req.body.until, req.body.reason, req.ip, req.headers['user-agent'] || ''), '静默已设置'))
router.post('/:id/clear-silence', requirePermission('credential:edit'), validate(idParam), (req, res) =>
  ok(res, service.clearSilence(req.user, req.params.id, req.ip, req.headers['user-agent'] || ''), '静默已取消'))

export default router
