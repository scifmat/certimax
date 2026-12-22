// 站内通知接口：仅本人通知（数据范围=本人），notification:view。
import { Router } from 'express'
import { z } from 'zod'
import { getDb, nowISO } from '../../db/index.js'
import { ok, Err } from '../../utils/response.js'
import { validate } from '../../middleware/validate.js'
import { requirePermission } from '../../middleware/permission.js'

const router = Router()
router.use(requirePermission('notification:view'))

// 未读数（铃铛轮询）
router.get('/unread-count', (req, res) => {
  const n = getDb().prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0').get(req.user.id).n
  return ok(res, { count: n })
})

// 最近未读（铃铛展开）
router.get('/recent', (req, res) => {
  const rows = getDb().prepare(`SELECT * FROM notifications WHERE user_id = ? AND is_read = 0 ORDER BY created_at DESC LIMIT 5`).all(req.user.id)
  return ok(res, rows)
})

// 列表：筛选 + 分页
const listSchema = z.object({
  query: z.object({
    page: z.string().optional(), pageSize: z.string().optional(),
    level: z.string().optional(), type: z.string().optional(),
    isRead: z.enum(['0', '1', '']).optional(),
    dateFrom: z.string().optional(), dateTo: z.string().optional()
  }).default({})
})
router.get('/', validate(listSchema), (req, res) => {
  const db = getDb()
  const where = ['user_id = ?']
  const params = [req.user.id]
  const q = req.query
  if (q.level) { where.push('level = ?'); params.push(q.level) }
  if (q.type) { where.push('type = ?'); params.push(q.type) }
  if (q.isRead === '0' || q.isRead === '1') { where.push('is_read = ?'); params.push(Number(q.isRead)) }
  if (q.dateFrom) { where.push('created_at >= ?'); params.push(q.dateFrom) }
  if (q.dateTo) { where.push('created_at <= ?'); params.push(q.dateTo + 'T23:59:59.999Z') }
  const whereSql = where.join(' AND ')
  const page = Math.max(1, Number(q.page) || 1)
  const pageSize = [20, 50, 100].includes(Number(q.pageSize)) ? Number(q.pageSize) : 20
  const total = db.prepare(`SELECT COUNT(*) AS n FROM notifications WHERE ${whereSql}`).get(...params).n
  const items = db.prepare(`SELECT * FROM notifications WHERE ${whereSql} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`)
    .all(...params, pageSize, (page - 1) * pageSize)
  return ok(res, { items, total, page, pageSize })
})

// 单条已读：只操作本人通知，越权 404
const idParam = z.object({ params: z.object({ id: z.coerce.number().int().positive() }) })
router.post('/:id/read', validate(idParam), (req, res) => {
  const db = getDb()
  const row = db.prepare('SELECT id FROM notifications WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id)
  if (!row) throw Err.notFound('通知不存在')
  db.prepare('UPDATE notifications SET is_read = 1, read_at = ? WHERE id = ?').run(nowISO(), row.id)
  return ok(res, { id: row.id })
})

// 全部已读
router.post('/read-all', (req, res) => {
  const info = getDb().prepare('UPDATE notifications SET is_read = 1, read_at = ? WHERE user_id = ? AND is_read = 0').run(nowISO(), req.user.id)
  return ok(res, { updated: info.changes })
})

export default router
