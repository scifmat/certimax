// 纯业务规则函数（不依赖 store），口径对应《CertiMax 需求规格说明书（正式版）》第 6 章。
import { todayLocal, diffDays, isValidDate } from './date'
import { SUBCATEGORIES, OPEN_TASK_STATUSES, EXTENSION_FIELDS, LEVEL_SEVERITY } from './constants'

// ---------- 续期任务 ----------
export function isOpenTask(t) {
  return !!t && OPEN_TASK_STATUSES.includes(t.status)
}

/** 逾期：期望完成日期早于今天且任务未关闭（BR-08） */
export function isTaskOverdue(t) {
  return isOpenTask(t) && !!t.dueDate && t.dueDate < todayLocal()
}

export function openTaskOf(tasks, credentialId) {
  return tasks.find((t) => t.credentialId === credentialId && isOpenTask(t)) || null
}

// ---------- 到期与级别（6.4） ----------
export function maxAlertDays(rules) {
  const ds = rules.filter((r) => r.enabled && r.level !== 'EXPIRED').map((r) => r.daysBefore)
  return ds.length ? Math.max(...ds) : 0
}

/** BR-13：剩余 < 0 为已过期；否则取"提前天数 ≥ 剩余天数"的最高严重级别 */
export function computeLevel(daysLeft, rules) {
  if (daysLeft === null || daysLeft === undefined) return null
  if (daysLeft < 0) return 'EXPIRED'
  const candidates = rules.filter((r) => r.enabled && r.level !== 'EXPIRED' && r.daysBefore >= daysLeft)
  if (!candidates.length) return null
  candidates.sort((a, b) => a.daysBefore - b.daysBefore)
  return candidates[0].level
}

/** 凭证的组合状态：生命周期 + 到期状态 + 续期标记 → 显示状态（BR-01 ~ BR-05） */
export function credentialState(c, tasks, rules) {
  const openTask = openTaskOf(tasks, c.id)
  const daysLeftValue = c.isLongTerm || !c.expiryDate ? null : diffDays(c.expiryDate, todayLocal())
  const active = c.lifecycle === 'ACTIVE'

  let expiryState = 'NORMAL'
  if (daysLeftValue === null) expiryState = 'LONG_TERM'
  else if (daysLeftValue < 0) expiryState = 'EXPIRED'
  else if (daysLeftValue <= maxAlertDays(rules)) expiryState = 'EXPIRING'

  const renewalFlag = openTask ? 'RENEWING' : 'NONE'

  let display = 'NORMAL'
  if (!active) display = 'ARCHIVED'
  else if (expiryState === 'EXPIRED') display = 'EXPIRED'
  else if (renewalFlag === 'RENEWING') display = 'RENEWING'
  else if (expiryState === 'EXPIRING') display = 'EXPIRING'

  return {
    lifecycle: c.lifecycle,
    expiryState,
    renewalFlag,
    display,
    daysLeft: daysLeftValue,
    level: active ? computeLevel(daysLeftValue, rules) : null,
    openTask,
    overdue: isTaskOverdue(openTask),
    silenced: !!(c.silenceUntil && c.silenceUntil >= todayLocal()),
    // 自动静默：存在未关闭且未逾期的续期任务（FR-ALERT-10）
    autoSilenced: !!openTask && !isTaskOverdue(openTask),
    ownerInactive: false
  }
}

// ---------- 部门树与数据范围（3.2.2） ----------
export function deptDescendantIds(departments, deptId) {
  const ids = [deptId]
  const walk = (id) => {
    for (const d of departments) {
      if (d.parentId === id) {
        ids.push(d.id)
        walk(d.id)
      }
    }
  }
  walk(deptId)
  return ids
}

export function buildDeptTree(departments) {
  const map = new Map(departments.map((d) => [d.id, { ...d, children: [] }]))
  const roots = []
  for (const node of map.values()) {
    if (node.parentId && map.has(node.parentId)) map.get(node.parentId).children.push(node)
    else roots.push(node)
  }
  const sort = (list) => {
    list.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.id - b.id)
    list.forEach((n) => sort(n.children))
  }
  sort(roots)
  return roots
}

/** 凭证是否在用户的数据范围内 */
export function inScope(c, user, role, departments) {
  if (!user || !role) return false
  if (role.dataScope === 'ALL') return true
  if (role.dataScope === 'DEPT_TREE') {
    return deptDescendantIds(departments, user.deptId).includes(c.ownerDeptId)
  }
  if (role.dataScope === 'SELF') {
    return c.ownerUserId === user.id || c.custodianUserId === user.id || c.accountOwnerUserId === user.id
  }
  return false
}

export function scopeCredentials(list, user, role, departments) {
  return list.filter((c) => inScope(c, user, role, departments))
}

/** 续期任务范围：关联凭证在范围内，或本人是经办人（仅本人范围时） */
export function scopeTasks(tasks, user, role, departments, credentials) {
  if (!user || !role) return []
  if (role.dataScope === 'ALL') return tasks.slice()
  const credMap = new Map(credentials.map((c) => [c.id, c]))
  return tasks.filter((t) => {
    if (role.dataScope === 'SELF' && t.assigneeUserId === user.id) return true
    const c = credMap.get(t.credentialId)
    return !!c && inScope(c, user, role, departments)
  })
}

// ---------- 校验 ----------
function isBlank(v) {
  return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)
}

/**
 * 凭证表单校验（4.3 / 4.5）。
 * @param {Object} form
 * @param {{users: Array, credentials: Array, mode: 'create'|'edit'}} ctx
 * @returns {Object} 字段 → 错误信息
 */
export function validateCredential(form, { users, credentials, mode }) {
  const errors = {}
  const name = String(form.name || '').trim()
  if (!name) errors.name = '凭证名称不能为空'
  else if (name.length > 200) errors.name = '凭证名称不能超过 200 字符'

  const subs = SUBCATEGORIES[form.category] || []
  if (!form.category || !SUBCATEGORIES[form.category]) errors.category = '请选择一级分类'
  if (!subs.some((s) => s.value === form.subcategory)) errors.subcategory = '二级分类必须属于所选一级分类'

  const owner = users.find((u) => u.id === form.ownerUserId)
  if (!owner) errors.ownerUserId = '请选择归属人'
  else if (mode === 'create' && owner.status !== 'ENABLED') errors.ownerUserId = '新建时归属人必须为启用状态'
  if (!form.ownerDeptId) errors.ownerDeptId = '请选择归属部门'

  if (form.isLongTerm) {
    if (form.expiryDate) errors.expiryDate = '勾选长期有效时，到期日期必须为空'
  } else if (!form.expiryDate) {
    errors.expiryDate = '非长期有效时必须填写到期日期'
  } else if (!isValidDate(form.expiryDate)) {
    errors.expiryDate = '到期日期格式应为 YYYY-MM-DD'
  }

  if (form.effectiveDate && !isValidDate(form.effectiveDate)) {
    errors.effectiveDate = '生效日期格式应为 YYYY-MM-DD'
  }
  if (
    form.effectiveDate &&
    form.expiryDate &&
    isValidDate(form.effectiveDate) &&
    isValidDate(form.expiryDate) &&
    form.expiryDate < form.effectiveDate
  ) {
    errors.expiryDate = '到期日期不得早于生效日期'
  }
  if (form.reviewDate && !isValidDate(form.reviewDate)) errors.reviewDate = '复核日期格式应为 YYYY-MM-DD'
  // 与后端及续期申报规则一致：非长期有效时复核日期不得晚于到期日期
  if (!form.isLongTerm && form.reviewDate && form.expiryDate
    && isValidDate(form.reviewDate) && isValidDate(form.expiryDate)
    && form.reviewDate > form.expiryDate) {
    errors.reviewDate = '复核日期不得晚于到期日期'
  }
  if (String(form.notes || '').length > 2000) errors.notes = '备注不能超过 2000 字符'

  const tags = Array.isArray(form.tags) ? form.tags : []
  if (tags.length > 10) errors.tags = '标签最多 10 个'
  else if (tags.some((t) => String(t).length > 20)) errors.tags = '单个标签不能超过 20 字符'

  // 分类扩展字段的条件必填（支持按二级分类与同表单关联字段）
  for (const f of EXTENSION_FIELDS[form.category] || []) {
    let need = !!f.required
    if (f.requiredWhen?.subcategory) need = need || form.subcategory === f.requiredWhen.subcategory
    if (f.requiredWhen?.field) need = need || form[f.requiredWhen.field] === f.requiredWhen.value
    if (need && isBlank(form[f.key])) errors[f.key] = `${f.label}为必填项`
  }

  if (form.category === 'CA') {
    if (form.fingerprintSha256 && !/^[0-9a-fA-F]{64}$/.test(String(form.fingerprintSha256))) {
      errors.fingerprintSha256 = 'SHA-256 指纹必须为 64 位十六进制字符'
    }
    if (isSuspiciousPinHint(form.pinPasswordHint)) {
      errors.pinPasswordHint = '此处只能填写存放位置；疑似填写了 PIN 明文（不超过 8 位的纯数字）'
    }
  }

  if (form.category === 'PLATFORM') {
    if (form.loginUrl && !/^https?:\/\//i.test(String(form.loginUrl))) {
      errors.loginUrl = '登录地址必须以 http:// 或 https:// 开头，或留空'
    }
    const dup = credentials.find(
      (c) =>
        c.lifecycle === 'ACTIVE' &&
        c.category === 'PLATFORM' &&
        c.platformName === form.platformName &&
        c.accountIdentifier === form.accountIdentifier &&
        c.id !== form.id
    )
    if (dup) errors.accountIdentifier = `同一平台下账号登录名已存在（凭证：${dup.name}）`
  }

  if (form.cost !== null && form.cost !== undefined && form.cost !== '') {
    const n = Number(form.cost)
    if (!Number.isFinite(n) || n < 0) errors.cost = '费用必须为不小于 0 的数字'
    else if (Math.abs(Math.round(n * 100) - n * 100) > 1e-6) errors.cost = '费用最多保留两位小数'
  }

  return errors
}

/** 疑似把 PIN 明文填进了"存放位置提示"（4.5） */
export function isSuspiciousPinHint(v) {
  return !!v && /^\d{1,8}$/.test(String(v).trim())
}

/** 密码策略（5.1.2）。返回空串表示通过 */
export function validatePassword(pwd, account) {
  const s = String(pwd || '')
  if (s.length < 10 || s.length > 64) return '密码长度需为 10–64 位'
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(s)).length
  if (classes < 3) return '密码需至少包含大写字母、小写字母、数字、特殊符号中的 3 类'
  if (account && s.toLowerCase().includes(String(account).toLowerCase())) return '密码不得包含登录账号'
  return ''
}

/** 预警规则校验（5.6.7 FR-ALERT-15）。返回空串表示通过 */
export function validateAlertRules(rules) {
  const normal = LEVEL_SEVERITY.filter((l) => l !== 'EXPIRED').map((l) => rules.find((r) => r.level === l))
  const enabled = normal.filter((r) => r && r.enabled)
  if (!enabled.length) return '至少保留一个启用级别'
  let prev = null
  for (const r of normal) {
    if (!r || !r.enabled) continue
    if (!Number.isInteger(r.daysBefore) || r.daysBefore <= 0) return `${r.level} 的提前天数必须为正整数`
    if (prev && r.daysBefore >= prev.daysBefore) return '各级提前天数必须严格递减（如 60 > 30 > 14 > 7）'
    prev = r
    if (!Array.isArray(r.notifyRoles) || !r.notifyRoles.length) return `${r.level} 至少需要一个通知对象`
    if (r.repeatIntervalDays !== null && (!Number.isInteger(r.repeatIntervalDays) || r.repeatIntervalDays <= 0)) {
      return `${r.level} 的重复间隔必须为正整数，或设为"仅一次"`
    }
  }
  return ''
}

/** 系统配置取值区间（5.12.1 FR-CFG-02） */
export const CONFIG_RANGES = {
  uploadMaxSizeMb: { min: 1, max: 100, label: '单文件上传大小上限（MB）' },
  sessionTtlHours: { min: 1, max: 24, label: '会话绝对有效期（小时）' },
  sessionIdleMinutes: { min: 5, max: 240, label: '会话空闲超时（分钟）' },
  loginMaxFailures: { min: 3, max: 20, label: '登录失败次数上限' },
  loginLockMinutes: { min: 1, max: 1440, label: '账号锁定时长（分钟）' },
  reviewDaysBefore: { min: 1, max: 365, label: '复核提醒提前天数' },
  notificationReadRetentionDays: { min: 30, max: 3650, label: '已读通知保留天数' },
  backupKeepCount: { min: 1, max: 365, label: '备份保留份数' }
}
