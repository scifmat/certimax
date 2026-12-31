// 续期工作流业务（需求 5.7 / 6.2）：状态机、数据范围、完成联动、逾期、改派、证据附件、通知。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { getDb, nowISO, audit, configNumber, configValue } from '../../db/index.js'
import { config } from '../../config/index.js'
import { Err } from '../../utils/response.js'
import { credentialScope } from '../../middleware/scope.js'
import { sha256 } from '../../utils/crypto.js'
import { fixOriginalName } from '../../utils/filename.js'
import { assertParseablePdf } from '../files/validate.js'
import { todayLocal, addDays, isValidDate, daysLeft } from '../credentials/date.js'
import { FIELD_LABEL } from '../credentials/constants.js'
import { NOTIF_TYPE, LINK_TYPE } from '../alerts/constants.js'
import {
  TRIGGER_TYPES, OPEN_STATUSES, CLOSED_STATUSES, ALLOWED_TRANSITIONS,
  STATUS_LABEL, TRIGGER_LABEL, AUDIT_ACTIONS, BATCH_CREATE_MAX
} from './constants.js'
import {
  valuesFromTask, mergeDeclaration, validateDeclaration,
  diffDeclared, summaryText, auditSnapshot
} from './declaration.js'

const MAX_FILES = 20
const MIME_TO_EXT = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }

// ---------- 通用辅助 ----------

// 期望完成日期默认值：min(到期日−7天, 今天+30天)，不早于今天；长期有效取今天+30天。
export function defaultDueDate(credential, today = todayLocal()) {
  const candidates = [addDays(today, 30)]
  if (!credential.is_long_term && credential.expiry_date) candidates.push(addDays(credential.expiry_date, -7))
  const pick = candidates.sort()[0]
  return pick < today ? today : pick
}

// 续期任务数据范围：关联凭证满足凭证范围条件，或本人是经办人（技术 7.4）。
export function taskScope(user, taskAlias = 't', credAlias = 'c') {
  const { clause, params } = credentialScope(user, credAlias)
  const t = taskAlias ? `${taskAlias}.` : ''
  if (!clause) return { clause: '', params: [] }
  return {
    clause: `(${clause} OR ${t}assignee_user_id = ?)`,
    params: [...params, user.id]
  }
}

// 存在未关闭任务的凭证 id 集合（供凭证状态/预警使用）
export function openTaskIdsAll() {
  const rows = getDb().prepare(`SELECT DISTINCT credential_id FROM renewal_tasks WHERE status IN ('PENDING','IN_PROGRESS','PENDING_VERIFY')`).all()
  return new Set(rows.map((r) => r.credential_id))
}

// 自动静默判断：存在未关闭且未逾期任务时暂停到期预警；任务逾期则恢复。
export function hasOpenUnexpiredTask(credentialId, baseDate = todayLocal()) {
  const row = getDb().prepare(`SELECT 1 FROM renewal_tasks
    WHERE credential_id = ? AND status IN ('PENDING','IN_PROGRESS','PENDING_VERIFY') AND due_date >= ?
    LIMIT 1`).get(credentialId, baseDate)
  return !!row
}

export function openTasksOfCredential(credentialId) {
  return getDb().prepare(`SELECT id, status, due_date FROM renewal_tasks
    WHERE credential_id = ? AND status IN ('PENDING','IN_PROGRESS','PENDING_VERIFY') ORDER BY id`).all(credentialId)
}

export function hasOpenTask(credentialId) {
  return openTasksOfCredential(credentialId).length > 0
}

// 5.7.6：重复创建时给出友好提示，列出已有未关闭任务编号
function rejectDuplicateTask(credentialId) {
  const tasks = openTasksOfCredential(credentialId)
  if (!tasks.length) return
  const list = tasks.map((t) => `#${t.id}`).join('、')
  const err = Err.conflict(`该凭证已有未关闭续期任务 ${list}，请先办结或取消后再创建`)
  err.details = { code: 'OPEN_TASK_EXISTS', openTaskIds: tasks.map((t) => t.id), taskList: list }
  throw err
}

// 归档前未关闭任务校验：错误信息明确列出任务编号与状态（BR-30）
export function assertNoOpenTasksForArchive(credentialId) {
  const tasks = getDb().prepare(`SELECT id, status, due_date FROM renewal_tasks
    WHERE credential_id = ? AND status IN ('PENDING','IN_PROGRESS','PENDING_VERIFY') ORDER BY id`).all(credentialId)
  if (tasks.length) {
    const list = tasks.map((t) => `#${t.id}（${STATUS_LABEL[t.status]}，期望完成 ${t.due_date}）`).join('、')
    const err = Err.conflict(`该凭证存在未关闭的续期任务：${list}，请先办结或取消后再归档`)
    err.tasks = tasks
    throw err
  }
  return { supported: true, count: tasks.length, tasks }
}

// 用户停用/离职前未关闭任务校验（BR-25）：错误信息明确列出未关闭任务编号
export function assertNoOpenTasksForUser(userId) {
  const tasks = getDb().prepare(`SELECT id, credential_id, status, due_date FROM renewal_tasks
    WHERE assignee_user_id = ? AND status IN ('PENDING','IN_PROGRESS','PENDING_VERIFY') ORDER BY id`).all(userId)
  if (tasks.length) {
    const list = tasks.map((t) => `#${t.id}（凭证 #${t.credential_id}，${STATUS_LABEL[t.status]}）`).join('、')
    throw Err.conflict(`该用户有 ${tasks.length} 个未关闭的续期任务：${list}，请先改派经办人`)
  }
  return tasks
}

export function openTasksOfUser(userId) {
  const tasks = getDb().prepare(`SELECT t.id, t.credential_id, t.status, t.due_date, c.name AS credential_name
    FROM renewal_tasks t JOIN credentials c ON c.id = t.credential_id
    WHERE t.assignee_user_id = ? AND t.status IN ('PENDING','IN_PROGRESS','PENDING_VERIFY')
    ORDER BY t.due_date, t.id`).all(userId)
  return { supported: true, count: tasks.length, tasks }
}

// 站内通知写入（续期任务类，跳任务详情）
function notifyTask(userIds, { title, body, credentialId = null, taskId = null }) {
  const db = getDb()
  const ins = db.prepare(`INSERT INTO notifications (user_id, type, level, title, body, credential_id, task_id, link_type, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`)
  const now = nowISO()
  for (const id of new Set(userIds.filter(Boolean))) {
    const u = db.prepare("SELECT status, employment_status FROM users WHERE id = ?").get(id)
    if (!u || u.status !== 'ENABLED' || u.employment_status === 'LEFT') continue
    ins.run(id, NOTIF_TYPE.RENEWAL, 'INFO', title, body, credentialId, taskId, LINK_TYPE.TASK, now)
  }
}

function activeUser(userId) {
  const u = getDb().prepare('SELECT id, name, status, employment_status FROM users WHERE id = ?').get(userId)
  return u && u.status === 'ENABLED' && u.employment_status !== 'LEFT' ? u : null
}

function usersByRole(code) {
  return getDb().prepare(`SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
    WHERE r.code = ? AND u.status = 'ENABLED' AND u.employment_status <> 'LEFT'`).all(code).map((r) => r.id)
}

function getTaskRow(user, id) {
  const { clause, params } = taskScope(user)
  const row = getDb().prepare(`SELECT t.*, c.name AS credential_name, c.category AS credential_category,
      c.owner_user_id, c.owner_dept_id, c.custodian_user_id, c.account_owner_user_id, c.expiry_date, c.renewal_date, c.lifecycle,
      u.name AS assignee_name, cr.name AS created_by_name, vr.name AS verified_by_name
    FROM renewal_tasks t JOIN credentials c ON c.id = t.credential_id
    LEFT JOIN users u ON u.id = t.assignee_user_id
    LEFT JOIN users cr ON cr.id = t.created_by
    LEFT JOIN users vr ON vr.id = t.verified_by
    WHERE t.id = ?${clause ? ` AND ${clause}` : ''}`).get(id, ...params)
  if (!row) throw Err.notFound('任务不存在或不在数据范围内')
  return row
}

function assertStatus(task, expected, action) {
  if (task.status !== expected) {
    throw Err.conflict(`当前状态为「${STATUS_LABEL[task.status] || task.status}」，只有「${STATUS_LABEL[expected]}」的任务可以${action}`)
  }
}

function assertHandleScope(user, task) {
  const role = getDb().prepare('SELECT data_scope FROM roles WHERE id = ?').get(user.role_id)
  const scope = role ? role.data_scope : 'SELF'
  if (scope === 'SELF' && task.assignee_user_id !== user.id) {
    throw Err.forbidden('普通员工仅可经办指派给自己的任务')
  }
}

function logChange(credentialId, field, oldValue, newValue, actorId, source = 'RENEWAL') {
  const db = getDb()
  const label = FIELD_LABEL[field] || field
  db.prepare(`INSERT INTO change_logs (credential_id, field_name, old_value, new_value, changed_by, change_source, changed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(credentialId, label, String(oldValue ?? ''), String(newValue ?? ''), actorId, source, nowISO())
}

// ---------- 列表 / 详情 ----------

export function listTasks(user, query = {}) {
  const db = getDb()
  const { clause: scopeClause, params: scopeParams } = taskScope(user)
  const where = []
  const params = []
  if (scopeClause) { where.push(`(${scopeClause})`); params.push(...scopeParams) }
  if (query.status && ['PENDING', 'IN_PROGRESS', 'PENDING_VERIFY', 'COMPLETED', 'CANCELLED'].includes(query.status)) {
    where.push('t.status = ?'); params.push(query.status)
  }
  if (query.triggerType && TRIGGER_TYPES.includes(query.triggerType)) { where.push('t.trigger_type = ?'); params.push(query.triggerType) }
  if (query.assigneeId) { where.push('t.assignee_user_id = ?'); params.push(Number(query.assigneeId)) }
  if (query.credentialId) { where.push('t.credential_id = ?'); params.push(Number(query.credentialId)) }
  if (query.keyword) {
    const kw = `%${String(query.keyword).slice(0, 50)}%`
    where.push('(c.name LIKE ? OR CAST(t.id AS TEXT) LIKE ?)'); params.push(kw, kw)
  }
  if (query.overdue === 'true' || query.overdue === '1' || query.overdue === true) {
    where.push("t.due_date < ? AND t.status IN ('PENDING','IN_PROGRESS','PENDING_VERIFY')")
    params.push(query.baseDate || todayLocal())
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const page = Math.max(1, Number(query.page) || 1)
  const pageSize = [10, 20, 50, 100].includes(Number(query.pageSize)) ? Number(query.pageSize) : 20
  const total = db.prepare(`SELECT COUNT(*) AS n FROM renewal_tasks t JOIN credentials c ON c.id = t.credential_id ${whereSql}`).get(...params).n
  const rows = db.prepare(`SELECT t.*, c.name AS credential_name, c.category AS credential_category,
      u.name AS assignee_name, cr.name AS created_by_name,
      (SELECT COUNT(*) FROM renewal_task_files f WHERE f.task_id = t.id AND f.deleted_at IS NULL) AS evidence_count
    FROM renewal_tasks t JOIN credentials c ON c.id = t.credential_id
    LEFT JOIN users u ON u.id = t.assignee_user_id LEFT JOIN users cr ON cr.id = t.created_by
    ${whereSql} ORDER BY (t.status IN ('PENDING','IN_PROGRESS','PENDING_VERIFY') AND t.due_date < ?) DESC,
      t.due_date ASC, t.id DESC LIMIT ? OFFSET ?`)
    .all(...params, query.baseDate || todayLocal(), pageSize, (page - 1) * pageSize)
  const items = rows.map((r) => ({ ...r, overdue: isOverdue(r, query.baseDate || todayLocal()) }))
  return { items, total, page, pageSize }
}

export function getTask(user, id) {
  const row = getTaskRow(user, id)
  // 零迁移：验证人修正说明与差异记录在 TASK_COMPLETE 审计 detail_json，任务详情按任务编号精确回查
  const completeAudit = getDb().prepare(`SELECT detail_json FROM audit_logs
    WHERE action = ? AND target_type = 'TASK' AND target_id = ? ORDER BY id DESC LIMIT 1`).get(AUDIT_ACTIONS.COMPLETE, id)
  let correctionNote = ''
  let correctionChanges = null
  if (completeAudit) {
    try {
      const d = JSON.parse(completeAudit.detail_json || '{}')
      if (d.correction && d.correctionNote) {
        correctionNote = d.correctionNote
        correctionChanges = { declared: d.correction.declared, final: d.correction.final, changes: d.correction.changes }
      }
    } catch { /* 忽略异常历史审计 */ }
  }
  return { ...row, overdue: isOverdue(row, todayLocal()), correction_note: correctionNote, correction_changes: correctionChanges }
}

// 可创建任务的凭证：未归档、无未关闭任务、在数据范围内（供新建弹窗使用）
export function creatableCredentials(user) {
  const db = getDb()
  const { clause, params } = credentialScope(user, 'c')
  const openIds = [...openTaskIdsAll()]
  const rows = db.prepare(`SELECT c.id, c.name, c.category, c.expiry_date, c.is_long_term
    FROM credentials c WHERE c.lifecycle = 'ACTIVE' ${clause ? `AND (${clause})` : ''}
    ORDER BY c.expiry_date ASC, c.id LIMIT 500`).all(...params)
  const today = todayLocal()
  return rows.filter((c) => !openIds.includes(c.id))
    .map((c) => ({ ...c, suggestedDueDate: defaultDueDate(c, today) }))
}

export function isOverdue(task, today = todayLocal()) {
  const d = daysLeft(task.due_date, today)
  return OPEN_STATUSES.includes(task.status) && d !== null && d < 0
}

// ---------- 状态流转 ----------

export function createTask(user, body) {
  const db = getDb()
  const today = todayLocal()
  const credentialId = Number(body.credentialId ?? body.credential_id)
  const cred = db.prepare('SELECT * FROM credentials WHERE id = ?').get(credentialId)
  if (!cred || cred.lifecycle !== 'ACTIVE') throw Err.notFound('凭证不存在或已归档')
  // 凭证须在功能权限与数据范围内
  const { clause, params } = credentialScope(user)
  const inScope = db.prepare(`SELECT 1 FROM credentials WHERE id = ?${clause ? ` AND ${clause}` : ''}`).get(credentialId, ...params)
  if (!inScope) throw Err.notFound('凭证不存在或不在数据范围内')

  const triggerType = body.triggerType ?? body.trigger_type ?? 'MANUAL'
  if (!TRIGGER_TYPES.includes(triggerType)) throw Err.validation('触发类型不合法')
  const assigneeId = Number(body.assigneeUserId ?? body.assignee_user_id ?? user.id)
  if (!activeUser(assigneeId)) throw Err.validation('经办人不存在或不是启用状态')

  let dueDate = body.dueDate ?? body.due_date
  if (!dueDate) dueDate = defaultDueDate(cred, today)
  if (!isValidDate(dueDate)) throw Err.validation('期望完成日期格式应为 YYYY-MM-DD')
  if (dueDate < today) throw Err.validation('期望完成日期不得早于今天')
  // 5.7.6：先查未关闭任务，返回友好提示（唯一索引作为并发兜底）
  rejectDuplicateTask(credentialId)

  const now = nowISO()
  let info
  try {
    info = db.prepare(`INSERT INTO renewal_tasks
      (credential_id, trigger_type, status, assignee_user_id, created_by, started_at, due_date, cost_actual_cents, cost_currency,
       new_expiry_date, new_is_long_term, new_review_date, completion_notes, cancel_reason, reject_reason, verified_by, verified_at, created_at, updated_at)
      VALUES (?, ?, 'PENDING', ?, ?, NULL, ?, NULL, 'CNY', NULL, 0, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?)`)
      .run(credentialId, triggerType, assigneeId, user.id, dueDate, now, now)
  } catch (e) {
    if (String(e.code || '').includes('CONSTRAINT')) rejectDuplicateTask(credentialId)
    throw e
  }
  const id = Number(info.lastInsertRowid)
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: AUDIT_ACTIONS.CREATE, targetType: 'TASK', targetId: id,
    detail: { credentialId, triggerType, assigneeId, dueDate }, ip: user.ip || '', userAgent: user.userAgent || '' })
  notifyTask([assigneeId], {
    title: `【续期任务】${cred.name} 已指派给您`,
    body: `任务编号：${id}\n关联凭证：${cred.name}\n触发类型：${TRIGGER_LABEL[triggerType]}\n期望完成日期：${dueDate}\n请接单后开始办理。`,
    credentialId, taskId: id
  })
  return getTask(user, id)
}

/**
 * 批量创建续期任务（需求 5.4.5）：权限 renewal:create + 数据范围；单次 ≤500；
 * 选中凭证须全部在范围内、未归档、无未关闭任务，否则整批拒绝并列出原因；事务内整批写入或回滚。
 */
export function batchCreateTasks(user, body) {
  const db = getDb()
  const today = todayLocal()
  const idsRaw = body.credentialIds ?? body.credential_ids ?? []
  const ids = [...new Set((Array.isArray(idsRaw) ? idsRaw : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))]
  if (!ids.length) throw Err.validation('请选择要创建续期任务的凭证')
  if (ids.length > BATCH_CREATE_MAX) throw Err.validation(`单次批量创建不得超过 ${BATCH_CREATE_MAX} 条`)

  const triggerType = body.triggerType ?? body.trigger_type ?? 'MANUAL'
  if (!TRIGGER_TYPES.includes(triggerType)) throw Err.validation('触发类型不合法')
  const assigneeId = Number(body.assigneeUserId ?? body.assignee_user_id ?? user.id)
  if (!activeUser(assigneeId)) throw Err.validation('经办人不存在或不是启用状态')
  let dueDate = body.dueDate ?? body.due_date ?? null
  if (dueDate !== null && (!isValidDate(dueDate) || dueDate < today)) throw Err.validation('期望完成日期格式应为 YYYY-MM-DD 且不早于今天')

  // 逐条校验：列出全部不满足项及原因，整批拒绝
  const { clause: scopeClause, params: scopeParams } = credentialScope(user)
  const problems = []
  const targets = []
  for (const id of ids) {
    const cred = db.prepare('SELECT * FROM credentials WHERE id = ?').get(id)
    if (!cred) { problems.push(`凭证 #${id}：不存在`); continue }
    const inScope = db.prepare(`SELECT 1 FROM credentials WHERE id = ?${scopeClause ? ` AND ${scopeClause}` : ''}`).get(id, ...scopeParams)
    if (!inScope) { problems.push(`凭证 #${id}（${cred.name}）：不在您的数据范围内`); continue }
    if (cred.lifecycle !== 'ACTIVE') { problems.push(`凭证 #${id}（${cred.name}）：已归档`); continue }
    if (hasOpenTask(id)) { problems.push(`凭证 #${id}（${cred.name}）：已有未关闭的续期任务`); continue }
    targets.push({ cred, due: dueDate || defaultDueDate(cred, today) })
  }
  if (problems.length) throw Err.conflict(`批量创建已整批拒绝，以下凭证不满足条件：${problems.join('；')}`)

  const now = nowISO()
  const createdIds = []
  const run = db.transaction(() => {
    const insTask = db.prepare(`INSERT INTO renewal_tasks
      (credential_id, trigger_type, status, assignee_user_id, created_by, started_at, due_date, cost_actual_cents, cost_currency,
       new_expiry_date, new_is_long_term, new_review_date, completion_notes, cancel_reason, reject_reason, verified_by, verified_at, created_at, updated_at)
      VALUES (?, ?, 'PENDING', ?, ?, NULL, ?, NULL, 'CNY', NULL, 0, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?)`)
    const insLog = db.prepare(`INSERT INTO change_logs (credential_id, field_name, old_value, new_value, changed_by, change_source, changed_at)
      VALUES (?, '续期任务', '', ?, ?, 'RENEWAL', ?)`)
    const insAudit = db.prepare(`INSERT INTO audit_logs (actor_user_id, actor_account, action, target_type, target_id, result, detail_json, ip_address, user_agent, created_at)
      VALUES (?, ?, ?, 'TASK', ?, 'SUCCESS', ?, '', '', ?)`)
    for (const { cred, due } of targets) {
      const info = insTask.run(cred.id, triggerType, assigneeId, user.id, due, now, now)
      const tid = Number(info.lastInsertRowid)
      createdIds.push(tid)
      insLog.run(cred.id, `创建续期任务 #${tid}`, user.id, now)
      insAudit.run(user.id, user.login_account, AUDIT_ACTIONS.CREATE, tid, JSON.stringify({ credentialId: cred.id, triggerType, assigneeId, dueDate: due, batch: true }), now)
    }
  })
  run()

  // 通知与批次审计在事务外，避免耗时操作阻塞写事务
  for (let i = 0; i < targets.length; i++) {
    const { cred, due } = targets[i]
    const tid = createdIds[i]
    notifyTask([assigneeId], {
      title: `【续期任务】${cred.name} 已指派给您`,
      body: `任务编号：${tid}\n关联凭证：${cred.name}\n触发类型：${TRIGGER_LABEL[triggerType]}\n期望完成日期：${due}\n请接单后开始办理。`,
      credentialId: cred.id, taskId: tid
    })
  }
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: AUDIT_ACTIONS.BATCH_CREATE, targetType: 'TASK',
    detail: { count: createdIds.length, taskIds: createdIds, triggerType, assigneeId } })
  return { success: createdIds.length, taskIds: createdIds }
}

export function startTask(user, id) {
  const db = getDb()
  const task = getTaskRow(user, id)
  assertStatus(task, 'PENDING', '接单')
  assertHandleScope(user, task)
  db.prepare("UPDATE renewal_tasks SET status = 'IN_PROGRESS', started_at = ?, updated_at = ? WHERE id = ?")
    .run(todayLocal(), nowISO(), id)
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: AUDIT_ACTIONS.START, targetType: 'TASK', targetId: id })
  return getTask(user, id)
}

function writeTaskDeclaration(db, id, values, toVerify = false) {
  const statusSql = toVerify ? ", status = 'PENDING_VERIFY'" : ''
  db.prepare(`UPDATE renewal_tasks SET new_expiry_date = ?, new_is_long_term = ?, new_review_date = ?,
    cost_actual_cents = ?, cost_currency = ?, completion_notes = ?, updated_at = ?${statusSql} WHERE id = ?`)
    .run(values.newIsLongTerm ? null : values.newExpiryDate, values.newIsLongTerm ? 1 : 0, values.newReviewDate,
      values.costActualCents, values.costCurrency || 'CNY', values.completionNotes, nowISO(), id)
}

// 进行中（IN_PROGRESS）暂存/更新申报结果：不改变状态与权限边界，允许部分字段草稿保存。
export function saveDeclaration(user, id, body = {}) {
  const db = getDb()
  const task = getTaskRow(user, id)
  assertStatus(task, 'IN_PROGRESS', '填写申报结果')
  assertHandleScope(user, task)
  const { values, costInvalid } = mergeDeclaration(valuesFromTask(task), body, task.trigger_type)
  const errors = validateDeclaration(values, task.trigger_type, { partial: true, today: todayLocal(), costInvalid })
  if (errors.length) throw Err.validation(errors[0].message, errors)
  writeTaskDeclaration(db, id, values)
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: AUDIT_ACTIONS.DECLARE, targetType: 'TASK', targetId: id,
    detail: { credentialId: task.credential_id, declared: auditSnapshot(values, task.trigger_type) } })
  return getTask(user, id)
}

// 提交待验证：证据 ≥1 + 申报结果完整性校验，写入现有申报字段并进入 PENDING_VERIFY。
export function submitTask(user, id, body = {}) {
  const db = getDb()
  const task = getTaskRow(user, id)
  assertStatus(task, 'IN_PROGRESS', '提交待验证')
  assertHandleScope(user, task)
  const count = db.prepare('SELECT COUNT(*) AS n FROM renewal_task_files WHERE task_id = ? AND deleted_at IS NULL').get(id).n
  if (!count) {
    const err = Err.conflict('请先上传至少 1 个证据附件，再提交待验证')
    err.details = { code: 'EVIDENCE_REQUIRED', field: 'evidence' }
    throw err
  }
  const { values, costInvalid } = mergeDeclaration(valuesFromTask(task), body, task.trigger_type)
  const errors = validateDeclaration(values, task.trigger_type, { partial: false, today: todayLocal(), costInvalid })
  if (errors.length) throw Err.validation(errors[0].message, errors)
  writeTaskDeclaration(db, id, values, true)
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: AUDIT_ACTIONS.SUBMIT, targetType: 'TASK', targetId: id,
    detail: { credentialId: task.credential_id, evidence: count, declared: auditSnapshot(values, task.trigger_type) } })
  const recipients = [task.created_by, ...usersByRole('CERT_ADMIN'), ...usersByRole('DEPT_MANAGER')]
  notifyTask(recipients, {
    title: `【待验证】${task.credential_name} 续期任务待验证`,
    body: `任务编号：${id}\n关联凭证：${task.credential_name}\n经办人：${task.assignee_name || task.assignee_user_id}\n已上传 ${count} 个证据附件\n申报结果摘要：${summaryText(values, task.trigger_type)}\n请核验后确认完成或退回。\n跳转链接：/#/renewals?taskId=${id}`,
    credentialId: task.credential_id, taskId: id
  })
  return getTask(user, id)
}

export function completeTask(user, id, body = {}) {
  const db = getDb()
  const today = todayLocal()
  const task = getTaskRow(user, id)
  assertStatus(task, 'PENDING_VERIFY', '验证完成')
  const isReview = task.trigger_type === 'REVIEW'
  const declared = valuesFromTask(task)
  const { values: final, costInvalid } = mergeDeclaration(declared, body, task.trigger_type)
  const errors = validateDeclaration(final, task.trigger_type, { partial: false, today, costInvalid })
  if (errors.length) throw Err.validation(errors[0].message, errors)

  const changes = diffDeclared(declared, final, task.trigger_type)
  const modified = changes.length > 0
  const correctionNote = String(body.correctionNote ?? body.correction_note ?? '').trim()
  if (modified) {
    if (!correctionNote) {
      throw Err.validation('修改了申报字段，请填写修正说明', [{ path: 'correctionNote', message: '修改了申报字段，请填写修正说明' }])
    }
    if (correctionNote.length > 500) {
      throw Err.validation('修正说明不能超过 500 字符', [{ path: 'correctionNote', message: '修正说明不能超过 500 字符' }])
    }
  }

  const newIsLongTerm = final.newIsLongTerm
  const newExpiryDate = newIsLongTerm ? null : final.newExpiryDate
  const newReviewDate = final.newReviewDate
  const completionNotes = final.completionNotes
  const costCents = final.costActualCents

  const cred = db.prepare('SELECT * FROM credentials WHERE id = ?').get(task.credential_id)
  const now = nowISO()
  const run = db.transaction(() => {
    // 1) 按最终值回写凭证 + 变更历史（来源：续期回写）
    if (isReview) {
      logChange(cred.id, 'review_date', cred.review_date, newReviewDate, user.id)
      db.prepare('UPDATE credentials SET review_date = ?, updated_by = ?, updated_at = ? WHERE id = ?')
        .run(newReviewDate, user.id, now, cred.id)
    } else {
      logChange(cred.id, 'expiry_date', cred.is_long_term ? '长期有效' : cred.expiry_date, newIsLongTerm ? '长期有效' : newExpiryDate, user.id)
      if (!!cred.is_long_term !== !!newIsLongTerm) {
        logChange(cred.id, 'is_long_term', cred.is_long_term ? '是' : '否', newIsLongTerm ? '是' : '否', user.id)
      }
      db.prepare('UPDATE credentials SET expiry_date = ?, is_long_term = ?, updated_by = ?, updated_at = ? WHERE id = ?')
        .run(newIsLongTerm ? null : newExpiryDate, newIsLongTerm ? 1 : 0, user.id, now, cred.id)
      if (cred.category === 'CA') {
        logChange(cred.id, 'renewal_date', cred.renewal_date, today, user.id)
        db.prepare('UPDATE credentials SET renewal_date = ? WHERE id = ?').run(today, cred.id)
      }
      // 下次复核日期通用化：填了才回写 review_date 并留痕；不填保留凭证原有复核日期
      if (newReviewDate) {
        logChange(cred.id, 'review_date', cred.review_date || '', newReviewDate, user.id)
        db.prepare('UPDATE credentials SET review_date = ? WHERE id = ?').run(newReviewDate, cred.id)
      }
    }
    // 2) 验证人修正差异写入变更历史（change_source 复用续期回写）
    if (modified) {
      for (const c of changes) {
        logChange(cred.id, `核验修正-${c.label}`, c.oldValue, c.newValue, user.id)
      }
      const beforeSummary = changes.map((c) => `${c.label}=${c.oldValue}`).join('；')
      logChange(cred.id, '核验修正说明', beforeSummary, correctionNote, user.id)
    }
    // 3) 关闭任务
    db.prepare(`UPDATE renewal_tasks SET status = 'COMPLETED', new_expiry_date = ?, new_is_long_term = ?,
      new_review_date = ?, completion_notes = ?, cost_actual_cents = ?, cost_currency = ?, verified_by = ?, verified_at = ?, updated_at = ? WHERE id = ?`)
      .run(newExpiryDate, newIsLongTerm ? 1 : 0, newReviewDate, completionNotes, costCents, final.costCurrency || 'CNY', user.id, now, now, id)
  })
  run()

  audit({ actorUserId: user.id, actorAccount: user.login_account, action: AUDIT_ACTIONS.COMPLETE, targetType: 'TASK', targetId: id,
    detail: {
      credentialId: cred.id, newExpiryDate, newIsLongTerm, newReviewDate,
      ...(modified ? {
        correctionNote,
        correction: { declared: auditSnapshot(declared, task.trigger_type), final: auditSnapshot(final, task.trigger_type),
          changes: changes.map((c) => ({ field: c.label, from: c.oldValue, to: c.newValue })) }
      } : {})
    } })
  notifyTask([task.created_by, cred.owner_user_id, cred.custodian_user_id, task.assignee_user_id], {
    title: `【续期已完成】${cred.name}`,
    body: `任务编号：${id}\n关联凭证：${cred.name}\n最终结果摘要：${summaryText(final, task.trigger_type)}\n验证人：${user.name || user.login_account}${modified ? `\n修正说明：${correctionNote}` : ''}\n跳转链接：/#/renewals?taskId=${id}`,
    credentialId: cred.id, taskId: id
  })
  return getTask(user, id)
}

export function rejectTask(user, id, reason) {
  const db = getDb()
  const task = getTaskRow(user, id)
  assertStatus(task, 'PENDING_VERIFY', '退回')
  const text = String(reason || '').trim()
  if (!text) throw Err.validation('请填写退回原因')
  if (text.length > 500) throw Err.validation('退回原因不能超过 500 字符')
  db.prepare("UPDATE renewal_tasks SET status = 'IN_PROGRESS', reject_reason = ?, updated_at = ? WHERE id = ?").run(text, nowISO(), id)
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: AUDIT_ACTIONS.REJECT, targetType: 'TASK', targetId: id, detail: { reason: text } })
  notifyTask([task.assignee_user_id, task.created_by], {
    title: `【任务退回】${task.credential_name} 续期任务被退回`,
    body: `任务编号：${id}\n退回原因：${text}\n请补充材料后重新提交。`,
    credentialId: task.credential_id, taskId: id
  })
  return getTask(user, id)
}

export function cancelTask(user, id, reason) {
  const db = getDb()
  const task = getTaskRow(user, id)
  if (!OPEN_STATUSES.includes(task.status)) throw Err.conflict('任务已关闭，不可取消')
  const text = String(reason || '').trim()
  if (!text) throw Err.validation('请填写取消原因')
  if (text.length > 500) throw Err.validation('取消原因不能超过 500 字符')
  db.prepare("UPDATE renewal_tasks SET status = 'CANCELLED', cancel_reason = ?, updated_at = ? WHERE id = ?").run(text, nowISO(), id)
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: AUDIT_ACTIONS.CANCEL, targetType: 'TASK', targetId: id, detail: { reason: text } })
  notifyTask([task.assignee_user_id, task.created_by], {
    title: `【任务取消】${task.credential_name} 续期任务已取消`,
    body: `任务编号：${id}\n取消原因：${text}`,
    credentialId: task.credential_id, taskId: id
  })
  return getTask(user, id)
}

export function reassignTask(user, id, assigneeUserId) {
  const db = getDb()
  const task = getTaskRow(user, id)
  if (!OPEN_STATUSES.includes(task.status)) throw Err.conflict('任务已关闭，不能改派')
  const role = db.prepare('SELECT data_scope FROM roles WHERE id = ?').get(user.role_id)
  if ((role?.data_scope || 'SELF') === 'SELF') throw Err.forbidden('仅管理员可改派经办人')
  const uid = Number(assigneeUserId)
  const target = activeUser(uid)
  if (!target) throw Err.validation('新经办人不存在或不是启用状态')
  const old = db.prepare('SELECT name FROM users WHERE id = ?').get(task.assignee_user_id)
  db.prepare('UPDATE renewal_tasks SET assignee_user_id = ?, updated_at = ? WHERE id = ?').run(uid, nowISO(), id)
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: AUDIT_ACTIONS.REASSIGN, targetType: 'TASK', targetId: id,
    detail: { from: task.assignee_user_id, to: uid, fromName: old?.name, toName: target.name } })
  notifyTask([uid, task.assignee_user_id, task.created_by], {
    title: `【续期任务】${task.credential_name} 已改派给您`,
    body: `任务编号：${id}\n期望完成日期：${task.due_date}\n请接单后开始办理。`,
    credentialId: task.credential_id, taskId: id
  })
  return getTask(user, id)
}

// ---------- 证据附件（复用附件规则，挂接任务，不进入凭证附件列表） ----------

async function detectType(buffer) {
  const { fileTypeFromBuffer } = await import('file-type')
  const ft = await fileTypeFromBuffer(buffer)
  return ft ? ft.mime : null
}

export async function uploadTaskFile(user, taskId, file, ip = '', userAgent = '') {
  const db = getDb()
  const task = getTaskRow(user, taskId)
  if (!OPEN_STATUSES.includes(task.status)) throw Err.conflict('任务已关闭，不能再上传证据')
  assertHandleScope(user, task)
  if (!file || !file.buffer) throw Err.validation('未收到文件')
  const originalName = fixOriginalName(file.originalname || '')
  const ext = path.extname(originalName).slice(1).toLowerCase()
  const configured = String(configValue('allowedFileTypes', 'pdf,jpg,png')).split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)
  const allowed = [...configured, ...(configured.includes('jpg') ? ['jpeg'] : [])]
  if (!allowed.includes(ext)) throw Err.validation(`仅允许上传 ${configured.map((x) => x.toUpperCase()).join(' / ')} 文件`)
  const mime = await detectType(file.buffer)
  if (!mime || !MIME_TO_EXT[mime]) throw Err.validation('文件真实类型不在允许列表中')
  const realExt = MIME_TO_EXT[mime]
  if (!configured.includes(realExt)) throw Err.validation(`文件真实类型不在允许列表中（${configured.join('/')}）`)
  if (realExt !== (ext === 'jpeg' ? 'jpg' : ext)) throw Err.validation('文件扩展名与真实类型不一致，已拒绝')
  const maxMb = configNumber('uploadMaxSizeMb', 20)
  if (file.size > maxMb * 1024 * 1024) throw Err.validation(`文件大小超过上限 ${maxMb}MB`)
  const count = db.prepare('SELECT COUNT(*) AS n FROM renewal_task_files WHERE task_id = ? AND deleted_at IS NULL').get(taskId).n
  if (count >= MAX_FILES) throw Err.validation(`每个任务最多 ${MAX_FILES} 个证据附件`)
  if (realExt === 'pdf') await assertParseablePdf(file.buffer)

  const now = new Date()
  const ym = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}`
  const dir = path.join(config.uploadsDir, 'tasks', ym)
  fs.mkdirSync(dir, { recursive: true })
  const storedName = `${crypto.randomUUID()}.${realExt}`
  const filePath = path.join('tasks', ym, storedName)
  const absPath = path.join(config.uploadsDir, filePath)
  const digest = sha256(file.buffer)
  let written = false
  try {
    fs.writeFileSync(absPath, file.buffer, { flag: 'wx' })
    written = true
    const info = db.prepare(`INSERT INTO renewal_task_files (task_id, file_name, stored_name, file_path, file_type, file_size, sha256, uploaded_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(taskId, path.basename(originalName || 'file'), storedName, filePath, realExt, file.size, digest, user.id, nowISO())
    audit({ actorUserId: user.id, actorAccount: user.login_account, action: AUDIT_ACTIONS.FILE_UPLOAD, targetType: 'TASK', targetId: taskId,
      detail: { file: storedName, size: file.size }, ip, userAgent })
    return { id: Number(info.lastInsertRowid), file_name: originalName, file_type: realExt, file_size: file.size }
  } catch (e) {
    if (written) { try { fs.unlinkSync(absPath) } catch {} }
    throw e
  }
}

export function listTaskFiles(user, taskId) {
  getTaskRow(user, taskId)
  return getDb().prepare(`SELECT f.id, f.task_id, f.file_name, f.file_type, f.file_size, f.uploaded_by,
      u.name AS uploaded_by_name, f.created_at
    FROM renewal_task_files f LEFT JOIN users u ON u.id = f.uploaded_by
    WHERE f.task_id = ? AND f.deleted_at IS NULL ORDER BY f.created_at DESC, f.id DESC`).all(taskId)
}

function getTaskFileRecord(user, fileId) {
  const { clause, params } = taskScope(user)
  const row = getDb().prepare(`SELECT f.* FROM renewal_task_files f JOIN renewal_tasks t ON t.id = f.task_id
    JOIN credentials c ON c.id = t.credential_id
    WHERE f.id = ? AND f.deleted_at IS NULL${clause ? ` AND ${clause}` : ''}`).get(fileId, ...params)
  if (!row) throw Err.notFound('证据附件不存在或不在数据范围内')
  return row
}

export function readTaskFile(user, fileId, mode) {
  const row = getTaskFileRecord(user, fileId)
  const abs = path.join(config.uploadsDir, row.file_path)
  if (!fs.existsSync(abs)) throw Err.notFound('附件文件不存在')
  const mime = { pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png' }[row.file_type] || 'application/octet-stream'
  return { data: fs.readFileSync(abs), mime, fileName: row.file_name, mode }
}

export function deleteTaskFile(user, fileId, ip = '', userAgent = '') {
  const row = getTaskFileRecord(user, fileId)
  const task = getTaskRow(user, row.task_id)
  assertHandleScope(user, task)
  getDb().prepare('UPDATE renewal_task_files SET deleted_at = ?, deleted_by = ? WHERE id = ?').run(nowISO(), user.id, row.id)
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: AUDIT_ACTIONS.FILE_DELETE, targetType: 'TASK', targetId: row.task_id,
    detail: { fileId: row.id }, ip, userAgent })
  return { id: row.id }
}

// ---------- 逾期通知（接入预警定时任务，按用户+任务+日期去重） ----------

export function generateOverdueTaskNotifications(baseDate = todayLocal()) {
  const db = getDb()
  const tasks = db.prepare(`SELECT t.*, c.name AS credential_name FROM renewal_tasks t
    JOIN credentials c ON c.id = t.credential_id
    WHERE t.status IN ('PENDING','IN_PROGRESS','PENDING_VERIFY') AND t.due_date < ?`).all(baseDate)
  let generated = 0
  let skipped = 0
  const certAdmins = usersByRole('CERT_ADMIN')
  for (const t of tasks) {
    const overdueDays = Math.abs(daysLeft(t.due_date, baseDate))
    const recipients = [...new Set([t.assignee_user_id, ...certAdmins])]
    for (const uid of recipients) {
      // 去重：同一用户 + 同一任务 + 同一基准日期只生成一条，避免同一天重复轰炸
      const exists = db.prepare(`SELECT 1 FROM notifications WHERE user_id = ? AND task_id = ? AND type = ? AND body LIKE ? LIMIT 1`)
        .get(uid, t.id, NOTIF_TYPE.RENEWAL, `%逾期提醒日期：${baseDate}%`)
      if (exists) { skipped++; continue }
      notifyTask([uid], {
        title: `【逾期】续期任务 #${t.id} 已逾期 ${overdueDays} 天`,
        body: `任务编号：${t.id}\n关联凭证：${t.credential_name}\n期望完成日期：${t.due_date}\n已逾期 ${overdueDays} 天\n请尽快办理、改派或取消。\n逾期提醒日期：${baseDate}`,
        credentialId: t.credential_id, taskId: t.id
      })
      generated++
    }
  }
  return { tasks: tasks.length, generated, skipped }
}
