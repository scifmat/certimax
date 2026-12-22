// 备份管理接口：手动触发/列表/下载/校验/删除；不提供恢复接口或按钮。
import fs from 'node:fs'
import { Router } from 'express'
import { z } from 'zod'
import { ok, Err } from '../../utils/response.js'
import { validate } from '../../middleware/validate.js'
import { requirePermission } from '../../middleware/permission.js'
import { asyncHandler } from '../../utils/async-handler.js'
import { audit } from '../../db/index.js'
import * as service from './service.js'

const router = Router()
router.use(requirePermission('backup:manage'))

// 手动触发备份（同步执行，结果直接返回；简单可靠，便于页面立即看到记录）
router.post('/', asyncHandler(async (req, res) => {
  const record = await service.createBackup({ triggerType: 'manual', user: req.user })
  return ok(res, record, '备份已创建')
}))

const listSchema = z.object({
  query: z.object({
    page: z.string().optional(), pageSize: z.string().optional(),
    status: z.string().optional(), triggerType: z.string().optional(),
    dateFrom: z.string().optional(), dateTo: z.string().optional()
  }).default({})
})
router.get('/', validate(listSchema), (req, res) => ok(res, service.listBackups(req.query)))

const idParam = z.object({ params: z.object({ id: z.coerce.number().int().positive() }) })

router.get('/:id/download', validate(idParam), asyncHandler(async (req, res) => {
  const row = service.getBackup(req.params.id)
  const file = service.safeBackupPath(row.file_name)
  if (!fs.existsSync(file)) throw Err.notFound('备份文件不存在')
  audit({ actorUserId: req.user.id, actorAccount: req.user.login_account, action: 'BACKUP_DOWNLOAD', targetType: 'SYSTEM', targetId: row.id,
    detail: { fileName: row.file_name }, ip: req.ip, userAgent: req.headers['user-agent'] || '' })
  res.set('Content-Type', 'application/octet-stream')
  res.set('X-Content-Type-Options', 'nosniff')
  res.set('Cache-Control', 'no-store')
  const safe = row.file_name.replace(/[\r\n"\\]/g, '_')
  res.set('Content-Disposition', `attachment; filename="${encodeURIComponent(safe)}"; filename*=UTF-8''${encodeURIComponent(safe)}`)
  fs.createReadStream(file).pipe(res)
}))

router.post('/:id/verify', validate(idParam), asyncHandler(async (req, res) => {
  const result = await service.verifyBackup(req.params.id, req.user)
  return ok(res, result, result.ok ? '校验通过' : '校验失败：校验值不一致')
}))

router.delete('/:id', validate(idParam), (req, res) => ok(res, service.deleteBackup(req.params.id, req.user), '备份已删除'))

export default router
