// 品牌接口：公开只读品牌信息/Logo（登录前可用），Logo 上传/恢复默认仅 config:manage。
import { Router } from 'express'
import multer from 'multer'
import { ok, Err } from '../../utils/response.js'
import { authGate } from '../../middleware/auth.js'
import { requirePermission } from '../../middleware/permission.js'
import { asyncHandler } from '../../utils/async-handler.js'
import { getBranding, uploadLogo, resetLogo, currentLogoFile } from './service.js'

const router = Router()
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 1024 * 1024, files: 1 }
})

router.get('/', (req, res) => ok(res, getBranding()))
router.get('/logo', (req, res) => {
  const file = currentLogoFile()
  if (!file) {
    res.set('Cache-Control', 'public, max-age=60')
    return res.redirect(302, '/logo.png')
  }
  res.set('Content-Type', file.mime)
  res.set('X-Content-Type-Options', 'nosniff')
  res.set('Content-Disposition', 'inline')
  // SVG 仅作为 img/favicon 引用：禁止脚本执行与内联加载外部资源
  res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox")
  res.set('Cache-Control', 'public, max-age=300')
  return res.sendFile(file.absPath)
})

router.post('/logo', authGate, requirePermission('config:manage'), (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err?.code === 'LIMIT_FILE_SIZE') return next(Err.validation('Logo 文件不能超过 1MB'))
    if (err?.code === 'LIMIT_UNEXPECTED_FILE') return next(Err.validation('一次只能上传一个 Logo 文件'))
    if (err) return next(err)
    next()
  })
}, asyncHandler(async (req, res) => {
  const brand = await uploadLogo(req.file, req.user, req.ip, req.headers['user-agent'] || '')
  return ok(res, brand, 'Logo 已上传并生效')
}))

router.delete('/logo', authGate, requirePermission('config:manage'), (req, res) => {
  const brand = resetLogo(req.user, req.ip, req.headers['user-agent'] || '')
  return ok(res, brand, '已恢复默认 Logo')
})

export default router
