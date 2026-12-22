// 附件接口：上传/列表/预览/下载/软删除。全部走鉴权 + 数据范围；响应 nosniff。
import { Router } from 'express'
import multer from 'multer'
import { z } from 'zod'
import { ok } from '../../utils/response.js'
import { validate } from '../../middleware/validate.js'
import { requirePermission } from '../../middleware/permission.js'
import { configNumber } from '../../db/index.js'
import * as service from './service.js'

const router = Router()
// 上传上限以数据库配置为准，按请求创建 multer，改配置即时生效（无需重启）。
const uploadForRequest = () => multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: configNumber('uploadMaxSizeMb', 20) * 1024 * 1024, files: 1 }
})

const idParam = z.object({ params: z.object({ id: z.coerce.number().int().positive() }) })

// 列表：file:download
router.get('/credential/:id', requirePermission('file:download'), validate(idParam), (req, res) =>
  ok(res, service.listFiles(req.user, req.params.id)))

// 上传：file:upload（单次一个文件）
router.post('/credential/:id', requirePermission('file:upload'), (req, res, next) => uploadForRequest().single('file')(req, res, next), async (req, res, next) => {
  try {
    const result = await service.uploadFile(req.user, req.params.id, req.file, req.ip, req.headers['user-agent'] || '')
    return ok(res, result, '上传成功')
  } catch (e) { next(e) }
})

// 预览：inline；下载：attachment。均 nosniff + no-store
function sendFile(req, res, next, mode) {
  try {
    const f = service.readFile(req.user, Number(req.params.id), mode)
    res.set('Content-Type', f.mime)
    res.set('X-Content-Type-Options', 'nosniff')
    res.set('Cache-Control', 'no-store')
    const safeName = String(f.fileName || 'file').replace(/[\r\n"\\]/g, '_')
    res.set('Content-Disposition', `${mode === 'download' ? 'attachment' : 'inline'}; filename="${encodeURIComponent(safeName)}"; filename*=UTF-8''${encodeURIComponent(safeName)}`)
    return res.send(f.data)
  } catch (e) { next(e) }
}
router.get('/:id/preview', requirePermission('file:download'), validate(idParam), (req, res, next) => sendFile(req, res, next, 'preview'))
router.get('/:id/download', requirePermission('file:download'), validate(idParam), (req, res, next) => sendFile(req, res, next, 'download'))

// 软删除：file:delete
router.delete('/:id', requirePermission('file:delete'), validate(idParam), (req, res) =>
  ok(res, service.deleteFile(req.user, req.params.id, req.ip, req.headers['user-agent'] || ''), '附件已删除'))

export default router
