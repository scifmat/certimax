// 工作台聚合接口（需求 5.9）：一个接口返回全部统计，统一数据范围，已归档/长期有效按口径排除。
import { Router } from 'express'
import { getDb } from '../../db/index.js'
import { ok } from '../../utils/response.js'
import { requirePermission } from '../../middleware/permission.js'
import { credentialScope } from '../../middleware/scope.js'
import { daysLeft, todayLocal } from '../credentials/date.js'
import { maxAlertDays, computeLevel } from '../credentials/state.js'
import { taskScope, isOverdue } from '../renewals/service.js'
import { STATUS_LABEL, TRIGGER_LABEL } from '../renewals/constants.js'

const router = Router()
router.use(requirePermission('dashboard:view'))

router.get('/', (req, res) => {
  const db = getDb()
  const scope = credentialScope(req.user, 'c')
  const scopeWhere = scope.clause ? `AND ${scope.clause}` : ''
  const sp = scope.params
  // BR-12：业务日期以 Asia/Shanghai 当天为准（时间戳存储仍为 UTC）
  const today = todayLocal()

  // 范围内未归档凭证（一次取回用于所有聚合与 Top10）
  const creds = db.prepare(`SELECT c.*,
      (SELECT name FROM users WHERE id=c.owner_user_id) AS owner_name,
      (SELECT name FROM departments WHERE id=c.owner_dept_id) AS owner_dept_name
    FROM credentials c WHERE c.lifecycle = 'ACTIVE' ${scopeWhere}`).all(...sp)

  // 概览卡片
  const active = creds.length
  const maxDays = maxAlertDays()
  let expiring = 0, expired = 0
  for (const c of creds) {
    if (c.is_long_term || !c.expiry_date) continue
    const d = daysLeft(c.expiry_date, today)
    if (d < 0) expired++
    else if (d <= maxDays) expiring++
  }
  const unread = db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0').get(req.user.id).n
  // 续期任务统计（阶段 5）：与列表使用同一数据范围构造器
  const ts = taskScope(req.user)
  const taskWhere = ts.clause ? `WHERE ${ts.clause}` : ''
  const openTasks = db.prepare(`SELECT COUNT(*) AS n FROM renewal_tasks t JOIN credentials c ON c.id = t.credential_id
    ${taskWhere ? `${taskWhere} AND` : 'WHERE'} t.status IN ('PENDING','IN_PROGRESS','PENDING_VERIFY')`).get(...ts.params).n
  const overdueTasks = db.prepare(`SELECT COUNT(*) AS n FROM renewal_tasks t JOIN credentials c ON c.id = t.credential_id
    ${taskWhere ? `${taskWhere} AND` : 'WHERE'} t.status IN ('PENDING','IN_PROGRESS','PENDING_VERIFY') AND t.due_date < ?`)
    .get(...ts.params, today).n

  // 到期分布（已过期/7天内/30天内/60天内/90天内/90天以上；长期有效与已归档不计入）
  const dist = { EXPIRED: 0, D7: 0, D30: 0, D60: 0, D90: 0, D90PLUS: 0 }
  for (const c of creds) {
    if (c.is_long_term || !c.expiry_date) continue
    const d = daysLeft(c.expiry_date, today)
    if (d < 0) dist.EXPIRED++
    else if (d <= 7) dist.D7++
    else if (d <= 30) dist.D30++
    else if (d <= 60) dist.D60++
    else if (d <= 90) dist.D90++
    else dist.D90PLUS++
  }

  // 分类占比
  const catMap = {}
  for (const c of creds) catMap[c.category] = (catMap[c.category] || 0) + 1
  const category = Object.entries(catMap).map(([name, value]) => ({ name, value }))

  // 部门风险排行（即将到期+已过期，降序）
  const deptMap = {}
  for (const c of creds) {
    if (c.is_long_term || !c.expiry_date) continue
    const d = daysLeft(c.expiry_date, today)
    if (d < 0 || d <= maxDays) {
      const key = c.owner_dept_id || 0
      const name = c.owner_dept_name || '未分配'
      const cur = deptMap[key] || { id: key, name, value: 0 }
      cur.value++
      deptMap[key] = cur
    }
  }
  const deptRisk = Object.values(deptMap).sort((a, b) => b.value - a.value)

  // 最近到期 Top10（未归档、非长期有效，按到期日升序）
  const top10 = creds.filter((c) => !c.is_long_term && c.expiry_date)
    .sort((a, b) => (a.expiry_date < b.expiry_date ? -1 : a.expiry_date > b.expiry_date ? 1 : 0))
    .slice(0, 10)
    .map((c) => {
      const d = daysLeft(c.expiry_date, today)
      return { id: c.id, name: c.name, expiryDate: c.expiry_date, daysLeft: d, level: computeLevel(d), ownerName: c.owner_name }
    })

  // 待办续期任务：未关闭任务，逾期优先（与续期列表口径一致）
  const todoRows = db.prepare(`SELECT t.id, t.credential_id, t.status, t.trigger_type, t.due_date, t.assignee_user_id,
      c.name AS credential_name, u.name AS assignee_name
    FROM renewal_tasks t JOIN credentials c ON c.id = t.credential_id
    LEFT JOIN users u ON u.id = t.assignee_user_id
    ${taskWhere ? `${taskWhere} AND` : 'WHERE'} t.status IN ('PENDING','IN_PROGRESS','PENDING_VERIFY')
    ORDER BY (t.due_date < ?) DESC, t.due_date ASC, t.id DESC LIMIT 20`).all(...ts.params, today)
  const todoTasks = todoRows.map((t) => ({
    id: t.id, credentialId: t.credential_id, credentialName: t.credential_name,
    status: t.status, statusLabel: STATUS_LABEL[t.status], triggerType: t.trigger_type,
    triggerLabel: TRIGGER_LABEL[t.trigger_type], dueDate: t.due_date,
    assigneeUserId: t.assignee_user_id, assigneeName: t.assignee_name, overdue: isOverdue(t, today)
  }))

  return ok(res, {
    overview: { total: active, expiring, expired, openTasks, overdueTasks, unread },
    distribution: dist,
    category,
    deptRisk,
    top10,
    todoTasks
  })
})

export default router
