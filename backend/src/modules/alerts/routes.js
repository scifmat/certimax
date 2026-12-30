// 预警规则配置 + 手动触发 + 执行记录（仅 alert:manage）。
import { Router } from 'express'
import { z } from 'zod'
import { getDb, nowISO, audit, configValue } from '../../db/index.js'
import { ok, Err } from '../../utils/response.js'
import { validate } from '../../middleware/validate.js'
import { requirePermission } from '../../middleware/permission.js'
import { executeAlertJob, listJobRuns } from './jobs.js'
import { LEVEL_LABEL } from './constants.js'
import { configSpec } from '../config/constants.js'

const router = Router()
router.use(requirePermission('alert:manage'))

// 查询规则 + 复核提前天数 + 执行时间 + 最近执行记录
router.get('/', (req, res) => {
  const db = getDb()
  const rules = db.prepare('SELECT * FROM alert_rules ORDER BY sort_order').all()
    .map((r) => ({ ...r, notifyRoles: safeParse(r.notify_roles), levelLabel: LEVEL_LABEL[r.level] || r.level }))
  return ok(res, {
    rules,
    reviewDaysBefore: Number(configValue('reviewDaysBefore', 30)),
    alertJobTime: configValue('alertJobTime', '08:00'),
    notificationReadRetentionDays: Number(configValue('notificationReadRetentionDays', 180)),
    recentRuns: listJobRuns('alert-computation', 10)
  })
})

function safeParse(s) { try { return JSON.parse(s || '[]') } catch { return [] } }

// 保存规则：严格校验（提前天数正整数且严格递减、至少一个启用、每启用级别至少一个对象、已过期级别条件固定）
const saveSchema = z.object({
  body: z.object({
    rules: z.array(z.object({
      level: z.enum(['REMIND', 'ATTENTION', 'WARNING', 'URGENT', 'EXPIRED']),
      days_before: z.number().int().min(0),
      notify_roles: z.array(z.string()),
      repeat_interval_days: z.number().int().min(0),
      enabled: z.union([z.boolean(), z.number()])
    })).min(1),
    reviewDaysBefore: z.number().int().min(1).optional(),
    alertJobTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional()
  })
})
router.put('/rules', validate(saveSchema), (req, res) => {
  const { rules, reviewDaysBefore, alertJobTime } = req.body
  const enabled = rules.filter((r) => r.enabled === true || r.enabled === 1)
  if (!enabled.length) throw Err.validation('至少保留一个启用级别')
  for (const r of enabled) {
    if (!r.notify_roles.length) throw Err.validation(`${LEVEL_LABEL[r.level]} 级别至少选择一个通知对象`)
  }
  // 按级别顺序校验（提醒 > 关注 > 警告 > 紧急 > 已过期），避免级别语义倒置
  const normalLevels = ['REMIND', 'ATTENTION', 'WARNING', 'URGENT']
  const normal = normalLevels.map((level) => rules.find((r) => r.level === level))
  if (normal.some((r) => !r)) throw Err.validation('须完整配置提醒、关注、警告、紧急四个级别')
  const levelLabels = normal.map((r) => LEVEL_LABEL[r.level])
  for (let i = 0; i < normal.length; i++) {
    if (!Number.isInteger(normal[i].days_before) || normal[i].days_before <= 0) {
      throw Err.validation(`${levelLabels[i]} 的提前天数必须为正整数`)
    }
    if (i > 0 && normal[i].days_before >= normal[i - 1].days_before) {
      throw Err.validation(`级别顺序与提前天数须满足：提醒 > 关注 > 警告 > 紧急（如 60 > 30 > 14 > 7），当前 ${levelLabels[i - 1]} ${normal[i - 1].days_before} 天不大于 ${levelLabels[i]} ${normal[i].days_before} 天`)
    }
  }
  const expired = rules.find((r) => r.level === 'EXPIRED')
  if (expired && expired.days_before !== 0) throw Err.validation('已过期级别触发条件固定，不可修改')
  if (reviewDaysBefore !== undefined) {
    const spec = configSpec('reviewDaysBefore')
    if (!Number.isInteger(reviewDaysBefore) || reviewDaysBefore < spec.min || reviewDaysBefore > spec.max) {
      throw Err.validation(`${spec.label} 必须为 ${spec.min}–${spec.max} 之间的整数`)
    }
  }

  const db = getDb()
  const before = db.prepare('SELECT level, days_before, notify_roles, repeat_interval_days, enabled FROM alert_rules ORDER BY sort_order').all()
  const upd = db.prepare(`UPDATE alert_rules SET days_before=?, notify_roles=?, repeat_interval_days=?, enabled=?, updated_by=?, updated_at=? WHERE level=?`)
  const run = db.transaction(() => {
    for (const r of rules) {
      upd.run(r.days_before, JSON.stringify(r.notify_roles), r.repeat_interval_days, r.enabled ? 1 : 0, req.user.id, nowISO(), r.level)
    }
    if (reviewDaysBefore !== undefined) {
      db.prepare('UPDATE system_configs SET config_value=?, updated_by=?, updated_at=? WHERE config_key=?')
        .run(String(reviewDaysBefore), req.user.id, nowISO(), 'reviewDaysBefore')
    }
    if (alertJobTime !== undefined) {
      db.prepare('UPDATE system_configs SET config_value=?, updated_by=?, updated_at=? WHERE config_key=?')
        .run(alertJobTime, req.user.id, nowISO(), 'alertJobTime')
    }
  })
  run()
  audit({ actorUserId: req.user.id, actorAccount: req.user.login_account, action: 'ALERT_RULE_UPDATE',
    targetType: 'SYSTEM', detail: { before, after: rules.map((r) => ({ level: r.level, days: r.days_before, enabled: !!r.enabled })) } })
  return ok(res, { saved: true }, '预警规则已保存')
})

// 手动触发预警计算
router.post('/run', (req, res) => {
  const result = executeAlertJob({ actor: req.user })
  return ok(res, result, result.skipped === true ? '任务正在执行中' : '预警计算已执行')
})

// 执行记录
router.get('/runs', (req, res) => ok(res, listJobRuns('alert-computation', 20)))

export default router
