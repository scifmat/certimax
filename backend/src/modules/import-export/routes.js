// 导入导出接口（需求 5.10）：模板下载、上传校验、错误明细、确认导入、批次历史、脱敏流式导出。
import fs from 'node:fs'
import path from 'node:path'
import ExcelJS from 'exceljs'
import { Router } from 'express'
import multer from 'multer'
import { z } from 'zod'
import { ok, Err } from '../../utils/response.js'
import { validate } from '../../middleware/validate.js'
import { requirePermission } from '../../middleware/permission.js'
import { asyncHandler } from '../../utils/async-handler.js'
import { fixOriginalName } from '../../utils/filename.js'
import * as service from './service.js'
import { EXPORT_COLUMNS } from './constants.js'

const router = Router()
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } })

function downloadHeaders(res, fileName) {
  const safe = String(fileName || 'export').replace(/[\r\n"\\]/g, '_')
  res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  res.set('Content-Disposition', `attachment; filename="${encodeURIComponent(safe)}"; filename*=UTF-8''${encodeURIComponent(safe)}`)
  res.set('X-Content-Type-Options', 'nosniff')
  res.set('Cache-Control', 'no-store')
}

// 模板下载（credential:import）
router.get('/template', requirePermission('credential:import'), asyncHandler(async (req, res) => {
  downloadHeaders(res, 'CertiMax_凭证导入模板.xlsx')
  const wb = service.buildTemplateWorkbook()
  await wb.xlsx.write(res)
  res.end()
}))

// 上传校验（credential:import）
router.post('/validate', requirePermission('credential:import'), upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file || !req.file.buffer) throw Err.validation('未收到文件')
    // R2-11：multipart 文件名被 latin1 误解码，先修正再入库，避免中文乱码
    const originalName = fixOriginalName(req.file.originalname)
    const report = await service.validateImport(req.file.buffer, originalName, req.user)
    return ok(res, report, '校验完成')
  }))

// 错误明细下载（credential:import，仅本人批次）
router.get('/errors/:id', requirePermission('credential:import'), validate(z.object({ params: z.object({ id: z.coerce.number().int().positive() }) })), (req, res, next) => {
  try {
    const abs = service.errorFilePath(req.params.id, req.user)
    downloadHeaders(res, `CertiMax_导入错误明细_${req.params.id}.xlsx`)
    res.sendFile(abs, (err) => { if (err && !res.headersSent) next(err) })
  } catch (e) { next(e) }
})

// 校验阶段错误明细下载（暂存批次 UUID，仅本人）
router.get('/errors/staging/:batchId', requirePermission('credential:import'), (req, res, next) => {
  try {
    const abs = service.stagingErrorFilePath(req.params.batchId, req.user)
    downloadHeaders(res, `CertiMax_导入错误明细_${req.params.batchId.slice(0, 8)}.xlsx`)
    res.sendFile(abs, (err) => { if (err && !res.headersSent) next(err) })
  } catch (e) { next(e) }
})

// 确认导入（credential:import）
router.post('/confirm', requirePermission('credential:import'),
  validate(z.object({ body: z.object({ batchId: z.string().min(1) }) })),
  asyncHandler(async (req, res) => ok(res, await service.confirmImport(req.body.batchId, req.user), '导入完成')))

// 批次历史（credential:import）
router.get('/batches', requirePermission('credential:import'),
  asyncHandler(async (req, res) => ok(res, await service.listBatches())))

// 导出预览（credential:export）：与导出文件同一套脱敏结果，不写审计
router.get('/export/preview', requirePermission('credential:export'),
  validate(z.object({ query: z.object({
    keyword: z.string().optional(), category: z.string().optional(), status: z.string().optional(),
    deptId: z.string().optional(), ids: z.string().optional()
  }).default({}) })),
  (req, res) => ok(res, service.prepareExportRows(req.user, { ...req.query, preview: true })))

// 导出（credential:export）：流式写入，脱敏后输出
router.get('/export', requirePermission('credential:export'),
  validate(z.object({ query: z.object({
    keyword: z.string().optional(), category: z.string().optional(), status: z.string().optional(),
    deptId: z.string().optional(), ids: z.string().optional(), filterDesc: z.string().optional()
  }).default({}) })),
  asyncHandler(async (req, res) => {
    const { rows, count } = service.prepareExportRows(req.user, req.query)
    downloadHeaders(res, `CertiMax_凭证导出_${count}条.xlsx`)
    const writer = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: res, useStyles: false, useSharedStrings: false })
    const ws = writer.addWorksheet('凭证')
    ws.columns = EXPORT_COLUMNS.map((c) => ({ header: c.label, key: c.label, width: 18 }))
    for (const row of rows) ws.addRow(row).commit()
    ws.commit()
    await writer.commit()
  }))

export default router
