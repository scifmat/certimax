// 续期任务接口：创建/状态流转/改派/证据附件，全部走鉴权 + 功能权限 + 数据范围。
import { Router } from 'express'
import multer from 'multer'
import { z } from 'zod'
import { ok } from '../../utils/response.js'
import { configNumber } from '../../db/index.js'
import { validate } from '../../middleware/validate.js'
import { requirePermission } from '../../middleware/permission.js'
import { asyncHandler } from '../../utils/async-handler.js'
import * as service from './service.js'

const router = Router()
router.use(requirePermission('renewal:view'))
const uploadForRequest = () => multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: configNumber('uploadMaxSizeMb', 20) * 1024 * 1024, files: 1 }
})

const idParam = z.object({ params: z.object({ id: z.coerce.number().int().positive() }) })
const listSchema = z.object({
  query: z.object({
    status: z.string().optional(), triggerType: z.string().optional(),
    assigneeId: z.string().optional(), credentialId: z.string().optional(), keyword: z.string().optional(),
    overdue: z.string().optional(), page: z.string().optional(), pageSize: z.string().optional(),
    baseDate: z.string().optional()
  }).default({})
})
const createSchema = z.object({
  body: z.object({
    credentialId: z.number().int().positive(),
    triggerType: z.enum(['MANUAL', 'ALERT', 'REVIEW']).optional(),
    assigneeUserId: z.number().int().positive().optional(),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
  })
})
const declarationFields = {
  newExpiryDate: z.string().optional().nullable(),
  newIsLongTerm: z.union([z.boolean(), z.number(), z.string()]).optional(),
  newReviewDate: z.string().optional().nullable(),
  completionNotes: z.string().optional(),
  costActual: z.union([z.number(), z.string()]).optional().nullable(),
  costCurrency: z.string().optional().nullable()
}
const declarationSchema = z.object({ body: z.object(declarationFields).optional() })
const completeSchema = z.object({
  body: z.object({
    ...declarationFields,
    correctionNote: z.string().optional().nullable()
  }).optional()
})
const reasonSchema = z.object({ body: z.object({ reason: z.string().min(1).max(500) }) })
const reassignSchema = z.object({ body: z.object({ assigneeUserId: z.number().int().positive() }) })

router.get('/', validate(listSchema), (req, res) => ok(res, service.listTasks(req.user, req.query)))
router.get('/creatable-credentials', (req, res) => ok(res, service.creatableCredentials(req.user)))
router.get('/:id', validate(idParam), (req, res) => ok(res, service.getTask(req.user, req.params.id)))
router.post('/', requirePermission('renewal:create'), validate(createSchema), (req, res) =>
  ok(res, service.createTask(req.user, req.body), '续期任务已创建'))
const batchCreateSchema = z.object({
  body: z.object({
    credentialIds: z.array(z.number().int().positive()).min(1),
    triggerType: z.enum(['MANUAL', 'ALERT', 'REVIEW']).optional(),
    assigneeUserId: z.number().int().positive().optional(),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
  })
})
router.post('/batch-create', requirePermission('renewal:create'), validate(batchCreateSchema), (req, res) =>
  ok(res, service.batchCreateTasks(req.user, req.body), '批量续期任务已创建'))

router.post('/:id/start', requirePermission('renewal:handle'), validate(idParam), (req, res) =>
  ok(res, service.startTask(req.user, req.params.id), '已接单'))
router.post('/:id/declaration', requirePermission('renewal:handle'), validate(idParam.merge(declarationSchema)), (req, res) =>
  ok(res, service.saveDeclaration(req.user, req.params.id, req.body || {}), '申报结果已保存'))
router.post('/:id/submit', requirePermission('renewal:handle'), validate(idParam.merge(declarationSchema)), (req, res) =>
  ok(res, service.submitTask(req.user, req.params.id, req.body || {}), '已提交待验证'))
router.post('/:id/complete', requirePermission('renewal:verify'), validate(idParam.merge(completeSchema)), (req, res) =>
  ok(res, service.completeTask(req.user, req.params.id, req.body || {}), '验证完成，凭证已回写'))
router.post('/:id/reject', requirePermission('renewal:verify'), validate(idParam.merge(reasonSchema)), (req, res) =>
  ok(res, service.rejectTask(req.user, req.params.id, req.body.reason), '任务已退回'))
router.post('/:id/cancel', requirePermission('renewal:verify'), validate(idParam.merge(reasonSchema)), (req, res) =>
  ok(res, service.cancelTask(req.user, req.params.id, req.body.reason), '任务已取消'))
router.post('/:id/reassign', requirePermission('renewal:handle'), validate(idParam.merge(reassignSchema)), (req, res) =>
  ok(res, service.reassignTask(req.user, req.params.id, req.body.assigneeUserId), '已改派'))

// 证据附件：列表/上传（经办人）+ 预览/下载/软删除
router.get('/:id/files', validate(idParam), (req, res) => ok(res, service.listTaskFiles(req.user, req.params.id)))
router.post('/:id/files', requirePermission('file:upload'), (req, res, next) => uploadForRequest().single('file')(req, res, next),
  asyncHandler(async (req, res) => ok(res, await service.uploadTaskFile(req.user, req.params.id, req.file, req.ip, req.headers['user-agent'] || ''), '证据已上传')))

function sendFile(req, res, next, mode) {
  try {
    const f = service.readTaskFile(req.user, Number(req.params.id), mode)
    res.set('Content-Type', f.mime)
    res.set('X-Content-Type-Options', 'nosniff')
    res.set('Cache-Control', 'no-store')
    const safeName = String(f.fileName || 'file').replace(/[\r\n"\\]/g, '_')
    res.set('Content-Disposition', `${mode === 'download' ? 'attachment' : 'inline'}; filename="${encodeURIComponent(safeName)}"; filename*=UTF-8''${encodeURIComponent(safeName)}`)
    return res.send(f.data)
  } catch (e) { next(e) }
}
const fileParam = z.object({ params: z.object({ id: z.coerce.number().int().positive() }) })
router.get('/files/:id/preview', requirePermission('file:download'), validate(fileParam), (req, res, next) => sendFile(req, res, next, 'preview'))
router.get('/files/:id/download', requirePermission('file:download'), validate(fileParam), (req, res, next) => sendFile(req, res, next, 'download'))
router.delete('/files/:id', requirePermission('file:delete'), validate(fileParam), (req, res) =>
  ok(res, service.deleteTaskFile(req.user, req.params.id, req.ip, req.headers['user-agent'] || ''), '证据已删除'))

export default router
