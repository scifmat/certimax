// 敏感信息查看授权：角色授权/取消、用户补充授权/取消、原因必填、审计、最近30天查看摘要。
// 判定规则：角色已授权 或 用户被单独授权；超管不自动；系统管理员锁定角色不可通过此接口改权限。
import { Router } from 'express'
import { z } from 'zod'
import { getDb, nowISO, audit } from '../../db/index.js'
import { ok } from '../../utils/response.js'
import { validate } from '../../middleware/validate.js'
import { requirePermission } from '../../middleware/permission.js'
import { requireSuperAdmin } from '../../middleware/auth.js'
import { Err } from '../../utils/response.js'
import { recentViews } from './service.js'

const router = Router()
router.use(requireSuperAdmin)
router.use(requirePermission('secret:grant'))

const grantSchema = z.object({
  body: z.object({
    type: z.enum(['ROLE', 'USER']),
    targetId: z.number().int().positive(),
    grant: z.boolean(),
    reason: z.string().min(1, '请填写原因').max(200)
  }).superRefine((v, ctx) => {
    const reason = String(v.reason || '').trim()
    if (!reason) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['reason'], message: v.grant ? '请填写授权原因' : '请填写取消授权原因' })
    }
  })
})

router.get('/', (req, res) => {
  const db = getDb()
  const roleGrants = db.prepare("SELECT r.id, r.code, r.name, r.is_locked FROM roles r JOIN role_permissions rp ON rp.role_id = r.id WHERE rp.permission_code = 'secret:view'").all()
  const userGrants = db.prepare(`SELECT g.id, g.user_id, g.reason, g.created_at, u.name, u.login_account
    FROM user_secret_grants g JOIN users u ON u.id = g.user_id ORDER BY g.created_at DESC`).all()
  return ok(res, { roleGrants, userGrants, recentViews: recentViews(30) })
})

router.post('/', validate(grantSchema), (req, res) => {
  const db = getDb()
  const { type, targetId, grant } = req.body
  const reason = String(req.body.reason || '').trim()
  if (type === 'ROLE') {
    const role = db.prepare('SELECT id, code, is_locked, name FROM roles WHERE id = ?').get(targetId)
    if (!role) throw Err.notFound('角色不存在')
    // 系统管理员角色锁定：不允许通过敏感授权接口修改其权限集合（避免绕过锁定）
    if (role.is_locked) throw Err.conflict('系统管理员角色已锁定，不可通过敏感授权修改')
    if (grant) {
      db.prepare("INSERT OR IGNORE INTO role_permissions (role_id, permission_code) VALUES (?, 'secret:view')").run(targetId)
    } else {
      db.prepare("DELETE FROM role_permissions WHERE role_id = ? AND permission_code = 'secret:view'").run(targetId)
    }
    audit({ actorUserId: req.user.id, actorAccount: req.user.login_account, action: 'SECRET_GRANT', targetType: 'ROLE', targetId,
      detail: { role: role.name, grant, reason }, ip: req.ip, userAgent: req.headers['user-agent'] || '' })
  } else {
    const u = db.prepare('SELECT id, login_account FROM users WHERE id = ?').get(targetId)
    if (!u) throw Err.notFound('用户不存在')
    if (grant) {
      db.prepare('INSERT OR IGNORE INTO user_secret_grants (user_id, granted_by, reason, created_at) VALUES (?, ?, ?, ?)')
        .run(targetId, req.user.id, reason, nowISO())
    } else {
      db.prepare('DELETE FROM user_secret_grants WHERE user_id = ?').run(targetId)
    }
    audit({ actorUserId: req.user.id, actorAccount: req.user.login_account, action: 'SECRET_GRANT', targetType: 'USER', targetId,
      detail: { account: u.login_account, grant, reason }, ip: req.ip, userAgent: req.headers['user-agent'] || '' })
  }
  return ok(res, { type, targetId, grant }, '授权已更新')
})

export default router
