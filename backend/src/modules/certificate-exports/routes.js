// 证照导出接口：全部要求 credential:export + file:download，数据范围与可见性在服务层逐项校验。
import { Router } from 'express'
import { z } from 'zod'
import { ok, Err } from '../../utils/response.js'
import { validate } from '../../middleware/validate.js'
import { requirePermission } from '../../middleware/permission.js'
import { certExportPreviewLimiter, certExportGenerateLimiter } from '../../middleware/rate-limit.js'
import * as service from './service.js'

const router = Router()
const guard = [requirePermission('credential:export'), requirePermission('file:download')]
router.use(guard)

const idParam = z.object({ params: z.object({ id: z.coerce.number().int().positive() }) })
const itemQuery = z.object({ query: z.object({
  itemId: z.coerce.number().int().positive(),
  page: z.coerce.number().int().positive().optional(),
  watermarkConfig: z.string().optional()
}) })

function sendPng(res, result) {
  res.set('Content-Type', 'image/png')
  res.set('Cache-Control', 'no-store')
  res.set('X-Content-Type-Options', 'nosniff')
  res.set('X-PDF-Pages', String(result.numPages || 1))
  return res.send(result.png)
}

// 未保存临时预览（附件ID + 水印配置 + 页码）
router.post('/preview', certExportPreviewLimiter, async (req, res, next) => {
  try {
    const result = await service.previewTemporary(req.user, { ...req.body, ip: req.ip, userAgent: req.headers['user-agent'] || '' })
    return sendPng(res, result)
  } catch (e) { next(e) }
})

// 候选项
router.get('/candidates', (req, res) => ok(res, service.getCandidates(req.user, req.query)))

// 项目列表
router.get('/', (req, res) => ok(res, { items: service.listProjects(req.user) }))

// 新建草稿
router.post('/', async (req, res, next) => {
  try {
    const data = service.createProject(req.user, { ...req.body, ip: req.ip, userAgent: req.headers['user-agent'] || '' })
    return ok(res, data, '导出项目已创建')
  } catch (e) { next(e) }
})

// 项目详情
router.get('/:id', validate(idParam), (req, res) => ok(res, service.getProject(req.user, req.params.id)))

// 更新草稿
router.put('/:id/draft', validate(idParam), async (req, res, next) => {
  try {
    const data = service.updateDraft(req.user, req.params.id, { ...req.body, ip: req.ip, userAgent: req.headers['user-agent'] || '' })
    return ok(res, data, '草稿已保存')
  } catch (e) { next(e) }
})

// 已保存项目同源预览（可选 watermarkConfig JSON 覆盖，便于编辑中未保存参数实时预览）
router.get('/:id/preview', certExportPreviewLimiter, validate(idParam.merge(itemQuery)), async (req, res, next) => {
  try {
    let override = null
    if (req.query.watermarkConfig) {
      try { override = JSON.parse(String(req.query.watermarkConfig)) }
      catch { throw Err.validation('水印配置格式错误') }
    }
    const result = await service.previewSaved(req.user, req.params.id, req.query.itemId, req.query.page || 1, override)
    return sendPng(res, result)
  } catch (e) { next(e) }
})

// 同步生成
router.post('/:id/generate', certExportGenerateLimiter, validate(idParam), async (req, res, next) => {
  try {
    const data = await service.generateProject(req.user, req.params.id, { regenerate: false })
    return ok(res, data, '证照导出包已生成')
  } catch (e) { next(e) }
})

// 重新生成（FAILED 或输出缺失）
router.post('/:id/regenerate', certExportGenerateLimiter, validate(idParam), async (req, res, next) => {
  try {
    const data = await service.generateProject(req.user, req.params.id, { regenerate: true })
    return ok(res, data, '证照导出包已重新生成')
  } catch (e) { next(e) }
})

// 下载
router.get('/:id/download', validate(idParam), (req, res, next) => {
  try {
    const f = service.getDownloadFile(req.user, req.params.id)
    const safe = String(f.fileName || 'export.zip').replace(/[\r\n"\\]/g, '_')
    res.set('Content-Type', 'application/zip')
    res.set('Content-Disposition', `attachment; filename="${encodeURIComponent(safe)}"; filename*=UTF-8''${encodeURIComponent(safe)}`)
    res.set('X-Content-Type-Options', 'nosniff')
    res.set('Cache-Control', 'no-store')
    return res.sendFile(f.abs)
  } catch (e) { next(e) }
})

// 删除
router.delete('/:id', validate(idParam), (req, res) => ok(res, service.deleteProject(req.user, req.params.id), '导出项目已删除'))

export default router
