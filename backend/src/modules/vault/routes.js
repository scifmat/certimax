// 凭证保险库接口：列表(掩码)、录入/更新/删除、查看明文(二次确认)。
import { Router } from 'express'
import { z } from 'zod'
import { ok } from '../../utils/response.js'
import { validate } from '../../middleware/validate.js'
import { requirePermission } from '../../middleware/permission.js'
import { asyncHandler } from '../../utils/async-handler.js'
import { secretViewLimiter } from '../../middleware/rate-limit.js'
import * as service from './service.js'

const router = Router()
const idParam = z.object({ params: z.object({ id: z.coerce.number().int().positive() }) })
const typeParam = z.object({ params: z.object({ id: z.coerce.number().int().positive(), type: z.enum(['platform_password', 'ca_pin', 'other']) }) })

// 列表：掩码，需 credential:view 即可（数据范围在 service）
router.get('/credential/:id', requirePermission('credential:view'), validate(idParam), (req, res) =>
  ok(res, service.listSecrets(req.user, req.params.id)))

// 录入/更新：secret:manage
const upsertSchema = z.object({ body: z.object({ value: z.string().min(1, '请输入敏感值').max(2000) }) })
router.put('/:id/:type', requirePermission('secret:manage'), validate(typeParam.merge(upsertSchema)), (req, res) =>
  ok(res, service.upsertSecret(req.user, req.params.id, req.params.type, req.body.value, req.ip, req.headers['user-agent'] || ''), '敏感信息已保存'))

// 删除：secret:manage
router.delete('/:id/:type', requirePermission('secret:manage'), validate(typeParam), (req, res) =>
  ok(res, service.deleteSecret(req.user, req.params.id, req.params.type, req.ip, req.headers['user-agent'] || ''), '敏感信息已删除'))

// 查看明文：限流 + 二次确认（权限/数据范围/失败计数在 service 判定并写审计）
const viewSchema = z.object({ body: z.object({ confirmPassword: z.string().min(1, '请输入本人登录密码') }) })
router.post('/:id/:type/view', secretViewLimiter, validate(typeParam.merge(viewSchema)), asyncHandler(async (req, res) => {
  const result = await service.viewSecret(req.user, req.params.id, req.params.type, req.body.confirmPassword, req.ip, req.headers['user-agent'] || '')
  res.set('Cache-Control', 'no-store')
  return ok(res, result)
}))

export default router
