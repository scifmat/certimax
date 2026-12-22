// 凭证状态计算（BR-01~05、BR-12~17）：全部为计算值，不落库。
import { getDb } from '../../db/index.js'
import { daysLeft, todayLocal } from './date.js'

// 最大启用预警级别的提前天数（BR-02 默认 60）
export function maxAlertDays() {
  const rules = getDb().prepare('SELECT level, days_before FROM alert_rules WHERE enabled = 1 AND level <> ?').all('EXPIRED')
  return rules.length ? Math.max(...rules.map((r) => r.days_before)) : 0
}

// BR-13：剩余 < 0 已过期；否则取"提前天数 >= 剩余天数"的最高严重级别
export function computeLevel(days) {
  if (days === null || days === undefined) return null
  if (days < 0) return 'EXPIRED'
  const rules = getDb().prepare('SELECT level, days_before FROM alert_rules WHERE enabled = 1 AND level <> ?').all('EXPIRED')
  const candidates = rules.filter((r) => r.days_before >= days).sort((a, b) => a.days_before - b.days_before)
  return candidates.length ? candidates[0].level : null
}

// 组合状态：生命周期 + 到期状态 + 续期标记 → 显示状态
// openTaskIds: 存在未关闭续期任务的凭证 id 集合（阶段 5 前为空集合）
export function credentialState(c, openTaskIds = new Set()) {
  const active = c.lifecycle === 'ACTIVE'
  const days = c.is_long_term || !c.expiry_date ? null : daysLeft(c.expiry_date)
  let expiryState = 'NORMAL'
  if (days === null) expiryState = 'LONG_TERM'
  else if (days < 0) expiryState = 'EXPIRED'
  else if (days <= maxAlertDays()) expiryState = 'EXPIRING'

  const renewalFlag = openTaskIds.has(c.id) ? 'RENEWING' : 'NONE'

  let display = 'NORMAL'
  if (!active) display = 'ARCHIVED'
  else if (expiryState === 'EXPIRED') display = 'EXPIRED'
  else if (renewalFlag === 'RENEWING') display = 'RENEWING'
  else if (expiryState === 'EXPIRING') display = 'EXPIRING'
  else if (expiryState === 'LONG_TERM') display = 'NORMAL'

  return {
    lifecycle: c.lifecycle,
    expiryState,
    renewalFlag,
    display,
    daysLeft: days,
    level: active ? computeLevel(days) : null,
    isLongTerm: !!c.is_long_term,
    silenced: !!(c.silence_until && c.silence_until >= todayLocal()),
    ownerInactive: false
  }
}

export function decorate(credential, openTaskIds = new Set()) {
  return { ...credential, state: credentialState(credential, openTaskIds) }
}
