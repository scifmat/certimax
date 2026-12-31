// 到期预警计算服务（需求 5.6）：可测试的纯函数接受基准日期参数，生成站内通知 + 记录 job_runs。
import { getDb, nowISO, configNumber } from '../../db/index.js'
import { daysLeft, todayLocal, addDays } from '../credentials/date.js'
import { LEVEL_SEVERITY, LEVEL_LABEL, NOTIF_TYPE, LINK_TYPE, LEVEL_EXTRA_ROLES } from './constants.js'
import { hasOpenTask, hasOpenUnexpiredTask, generateOverdueTaskNotifications } from '../renewals/service.js'
import { CATEGORY_LABEL } from '../credentials/constants.js'

// 启用规则（按 days_before 升序；级别判定取"满足 days_before >= 剩余天数"的第一个，
// 即最高严重级别，符合 BR-13）
function enabledRules() {
  return getDb().prepare('SELECT * FROM alert_rules WHERE enabled = 1 ORDER BY days_before ASC').all()
}

// 计算凭证级别（接受基准日期；长期有效/无到期日返回 null）
export function levelForCredential(c, baseDate, rules = enabledRules()) {
  if (c.is_long_term || !c.expiry_date) return null
  const days = daysLeft(c.expiry_date, baseDate) // 到期日当天=0
  if (days < 0) return { level: 'EXPIRED', days }
  // BR-13：取满足 days_before >= 剩余天数的最小阈值（最高严重级别），
  // 显式排序，避免调用方传入的规则顺序影响判定。
  const candidates = rules.filter((r) => r.level !== 'EXPIRED' && r.days_before >= days)
    .sort((a, b) => a.days_before - b.days_before)
  return candidates.length ? { level: candidates[0].level, days } : null
}

// 部门负责人：取归属部门负责人，为空向上级查找，仍为空由证书管理员兜底
function resolveDeptManager(deptId) {
  const db = getDb()
  let cur = deptId
  const seen = new Set()
  while (cur && !seen.has(cur)) {
    seen.add(cur)
    const dept = db.prepare('SELECT manager_user_id, parent_id FROM departments WHERE id = ?').get(cur)
    if (!dept) break
    if (dept.manager_user_id) {
      const u = db.prepare('SELECT id, status, employment_status FROM users WHERE id = ?').get(dept.manager_user_id)
      if (u && u.status === 'ENABLED' && u.employment_status !== 'LEFT') return [u.id]
    }
    cur = dept.parent_id
  }
  return [] // 兜底由证书管理员角色用户在下面统一加入
}

// 按角色编码取启用用户 id
function usersByRole(code) {
  return getDb().prepare(`SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
    WHERE r.code = ? AND u.status = 'ENABLED' AND u.employment_status <> 'LEFT'`).all(code).map((r) => r.id)
}

// 校验用户可用（启用且未离职）
function isActiveUser(id) {
  const u = getDb().prepare('SELECT status, employment_status FROM users WHERE id = ?').get(id)
  return !!u && u.status === 'ENABLED' && u.employment_status !== 'LEFT'
}

// 解析某凭证某级别的通知对象（需求 5.6.2、FR-ALERT-04）
export function resolveRecipients(c, level) {
  const base = [c.owner_user_id, c.custodian_user_id, c.account_owner_user_id].filter(Boolean)
  const baseActive = base.filter(isActiveUser)
  const hasInactiveBase = baseActive.length < base.length

  const extra = LEVEL_EXTRA_ROLES[level] || []
  const ids = new Set(baseActive)
  if (extra.includes('DEPT_MANAGER')) resolveDeptManager(c.owner_dept_id).forEach((id) => ids.add(id))
  if (extra.includes('CERT_ADMIN')) usersByRole('CERT_ADMIN').forEach((id) => ids.add(id))
  if (extra.includes('SYS_ADMIN')) usersByRole('SYS_ADMIN').forEach((id) => ids.add(id))
  // 基础对象有人停用时，每一级都追加部门负责人与证书管理员
  if (hasInactiveBase) {
    resolveDeptManager(c.owner_dept_id).forEach((id) => ids.add(id))
    usersByRole('CERT_ADMIN').forEach((id) => ids.add(id))
  }
  return [...ids].filter(isActiveUser)
}

// ISO 时间戳（UTC）→ Asia/Shanghai 自然日 YYYY-MM-DD
function shanghaiDateOf(iso) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date(iso))
}

// 上海自然日 YYYY-MM-DD 00:00 对应的 UTC ISO 时间戳（用于按上海自然日清理）
export function shanghaiMidnightUtc(dateStr) {
  return new Date(Date.parse(`${dateStr}T00:00:00+08:00`)).toISOString()
}

// 去重判定：接收人+凭证+级别+当前到期日，在重复间隔内不重复（统一上海自然日，避免跨零点偏一天）
function shouldGenerate(userId, credentialId, level, expiryDate, repeatDays, baseDate) {
  const db = getDb()
  const last = db.prepare(`SELECT created_at FROM notifications
    WHERE user_id = ? AND credential_id = ? AND level = ? AND body LIKE ?
    ORDER BY created_at DESC LIMIT 1`).get(userId, credentialId, level, `%到期日：${expiryDate}%`)
  if (!last) return true
  if (repeatDays === 0) return false // 仅一次
  const lastDay = shanghaiDateOf(last.created_at)
  const elapsed = daysLeft(baseDate, lastDay) // baseDate - lastDay
  return elapsed >= repeatDays
}

// 复核提醒去重：接收人+凭证+复核日期仅生成一次
function hasReviewNotification(userId, credentialId, reviewDate) {
  return !!getDb().prepare(`SELECT 1 FROM notifications
    WHERE user_id = ? AND credential_id = ? AND type = ? AND body LIKE ? LIMIT 1`)
    .get(userId, credentialId, NOTIF_TYPE.REVIEW, `%复核日期为 ${reviewDate}%`)
}

function buildBody(c, level, days) {
  const cat = CATEGORY_LABEL[c.category] || c.category
  const ownerName = c.owner_user_id
    ? (getDb().prepare('SELECT name FROM users WHERE id = ?').get(c.owner_user_id)?.name || `用户 #${c.owner_user_id}`)
    : '—'
  const expiryText = c.is_long_term ? '长期有效' : c.expiry_date
  const statusText = days < 0 ? '已过期' : days === 0 ? '今日到期' : `${LEVEL_LABEL[level]}（剩余 ${days} 天）`
  return [
    `凭证：${c.name}`,
    `分类：${cat}`,
    `归属人：${ownerName}`,
    `到期日：${expiryText}`,
    `剩余天数：${days < 0 ? `已过期 ${Math.abs(days)} 天` : days}`,
    `当前状态：${statusText}`,
    '建议动作：请尽快创建续期任务并完成续期'
  ].join('\n')
}

/**
 * 执行预警计算（纯服务）。
 * @param baseDate 基准日期 YYYY-MM-DD（默认今天）；可传入以便测试边界
 * @returns { scanned, generated, skipped, byLevel, failures, durationMs }
 */
export function runAlertComputation(baseDate) {
  const db = getDb()
  const rules = enabledRules()
  const ruleByLevel = Object.fromEntries(rules.map((r) => [r.level, r]))
  const today = baseDate || todayLocal()
  const started = Date.now()
  const result = { scanned: 0, generated: 0, skipped: 0, byLevel: {}, failures: [] }

  // 扫描未归档凭证（长期有效也扫描但在级别计算时跳过；静默期跳过）
  const creds = db.prepare("SELECT * FROM credentials WHERE lifecycle = 'ACTIVE'").all()
  const ins = db.prepare(`INSERT INTO notifications (user_id, type, level, title, body, credential_id, task_id, link_type, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, NULL, ?, 0, ?)`)

  for (const c of creds) {
    result.scanned++
    // 复核提醒（需求 5.6.3 FR：review_date 临近）：手动/自动静默只暂停到期预警，不影响复核提醒。
    if (c.review_date) {
      const reviewDays = configNumber('reviewDaysBefore', 30)
      const dLeft = daysLeft(c.review_date, today)
      if (dLeft >= 0 && dLeft <= reviewDays) {
        for (const uid of resolveRecipients(c, 'ATTENTION')) {
          if (hasReviewNotification(uid, c.id, c.review_date)) { result.skipped++; continue }
          try {
            const cat = CATEGORY_LABEL[c.category] || c.category
            const expiryText = c.is_long_term ? '长期有效' : (c.expiry_date || '—')
            ins.run(uid, NOTIF_TYPE.REVIEW, 'INFO', `复核提醒：${c.name}`,
              [
                `凭证：${c.name}`,
                `分类：${cat}`,
                `到期日：${expiryText}`,
                `复核日期为 ${c.review_date}（剩余 ${dLeft} 天）`,
                '当前状态：待复核',
                '建议动作：请及时完成复核'
              ].join('\n'),
              c.id, LINK_TYPE.CREDENTIAL, nowISO())
            result.generated++
          } catch (e) { result.failures.push({ credentialId: c.id, userId: uid, error: e.message }) }
        }
      }
    }

    // 手动静默：静默截止日 >= 今天则暂停到期通知
    if (c.silence_until && c.silence_until >= today) { result.skipped++; continue }
    // 自动静默（FR-ALERT-10）：存在未关闭且未逾期续期任务时暂停到期预警；
    // 任务关闭、逾期或凭证到期日更新后（due_date 或到期日改变）恢复。
    if (hasOpenUnexpiredTask(c.id, today)) { result.skipped++; continue }

    const lvl = levelForCredential(c, today, rules)
    if (!lvl) { result.skipped++; continue } // 长期有效/正常（未进入任何预警区间）

    const rule = ruleByLevel[lvl.level]
    if (!rule) { result.skipped++; continue }
    let recipients = resolveRecipients(c, lvl.level)
    // 未响应升级（FR-ALERT-09）：紧急/已过期且无未关闭任务时追加通知证书/系统管理员。
    // resolveRecipients 已按级别包含这些角色，此处显式合并保证即使规则被改也能兜底。
    if (!hasOpenTask(c.id) && (lvl.level === 'URGENT' || lvl.level === 'EXPIRED')) {
      const extra = lvl.level === 'URGENT' ? usersByRole('CERT_ADMIN') : usersByRole('SYS_ADMIN')
      recipients = [...new Set([...recipients, ...extra])]
    }
    for (const uid of recipients) {
      if (!shouldGenerate(uid, c.id, lvl.level, c.expiry_date, rule.repeat_interval_days, today)) {
        result.skipped++
        continue
      }
      try {
        ins.run(uid, NOTIF_TYPE.EXPIRY, lvl.level, `${LEVEL_LABEL[lvl.level]}：${c.name}`,
          buildBody(c, lvl.level, lvl.days), c.id, LINK_TYPE.CREDENTIAL, nowISO())
        result.generated++
        result.byLevel[lvl.level] = (result.byLevel[lvl.level] || 0) + 1
      } catch (e) {
        result.failures.push({ credentialId: c.id, userId: uid, error: e.message })
      }
    }
  }
  // 续期任务逾期通知（FR-REN-02）：按用户+任务+日期去重，避免同一天重复轰炸。
  result.overdueTasks = generateOverdueTaskNotifications(today)
  result.durationMs = Date.now() - started
  return result
}

// 清理已读超期通知（FR-NOTIF-06）
export function cleanupNotifications(baseDate) {
  const db = getDb()
  const today = baseDate || todayLocal()
  const days = configNumber('notificationReadRetentionDays', 180)
  const cutoff = addDays(today, -days)
  // 上海自然日截止日 → 次日 00:00 上海时间（即当日 16:00Z），避免按 UTC 零点提前 8 小时清理
  const utcUpper = shanghaiMidnightUtc(addDays(cutoff, 1))
  const info = db.prepare('DELETE FROM notifications WHERE is_read = 1 AND created_at < ?').run(utcUpper)
  return { deleted: info.changes, cutoff, utcUpper }
}
