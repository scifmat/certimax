// 凭证服务：归一化、CRUD、列表筛选、数据范围、变更历史、归档恢复、批量操作、并发检测。
import { getDb, nowISO, audit } from '../../db/index.js'
import { AppError, Err } from '../../utils/response.js'
import { credentialScope, deptTreeIds } from '../../middleware/scope.js'
import { ALL_CRED_FIELDS, CHANGE_LOG_FIELDS, FIELD_LABEL, SENSITIVE_FIELDS, CATEGORY_LABEL, SUBCATEGORY_LABEL, EXTENSION_FIELDS } from './constants.js'
import { validateCredential } from './validate.js'
import { credentialState, decorate, maxAlertDays } from './state.js'
import { todayLocal, addDays } from './date.js'
import { openTaskIdsAll, assertNoOpenTasksForArchive } from '../renewals/service.js'

const BOOL_FIELDS = ['is_long_term', 'continuing_education_required', 'auto_renewal', 'mfa_enabled']
// 分类切换清空扩展字段时，NOT NULL 字段用中性默认值（而非 null）以通过约束
const CLEAR_DEFAULT = { cost_currency: 'CNY', continuing_education_required: 0, auto_renewal: 0, mfa_enabled: 0 }

// 前端驼峰 → 数据库下划线字段映射
const FIELD_MAP = {
  name: 'name', category: 'category', subcategory: 'subcategory',
  ownerUserId: 'owner_user_id', ownerDeptId: 'owner_dept_id', custodianUserId: 'custodian_user_id',
  accountOwnerUserId: 'account_owner_user_id', effectiveDate: 'effective_date', isLongTerm: 'is_long_term',
  expiryDate: 'expiry_date', reviewDate: 'review_date', issuingAuthority: 'issuing_authority',
  tags: 'tags', notes: 'notes', certificateNumber: 'certificate_number', scope: 'scope',
  originalLocation: 'original_location', holderName: 'holder_name', majorOrSpecialty: 'major_or_specialty',
  educationLevel: 'education_level', continuingEducationRequired: 'continuing_education_required',
  continuingEducationStatus: 'continuing_education_status', caBrand: 'ca_brand',
  certificateSerial: 'certificate_serial', fingerprintSha256: 'fingerprint_sha256',
  coveredDomains: 'covered_domains', purchasePlatform: 'purchase_platform', cost: 'cost_cents',
  costCurrency: 'cost_currency', purchaseDate: 'purchase_date', renewalDate: 'renewal_date',
  autoRenewal: 'auto_renewal', deploymentLocation: 'deployment_location',
  privateKeyLocation: 'private_key_location', pinPasswordHint: 'pin_password_hint',
  platformName: 'platform_name', accountIdentifier: 'account_identifier', accountType: 'account_type',
  loginUrl: 'login_url', registrationInfo: 'registration_info', associatedPhone: 'associated_phone',
  associatedEmail: 'associated_email', permissionLevel: 'permission_level', mfaEnabled: 'mfa_enabled',
  lastPasswordChange: 'last_password_change', silenceUntil: 'silence_until', silenceReason: 'silence_reason',
  keyCustody: 'key_custody', ipRegistrationNo: 'ip_registration_no', ipType: 'ip_type',
  rightHolder: 'right_holder', jurisdiction: 'jurisdiction', licensorName: 'licensor_name',
  licenseScope: 'license_scope', licenseRegion: 'license_region'
}

// 把请求体（驼峰/下划线均可）归一化为数据库列名对象
export function normalizeCredentialInput(body) {
  const out = {}
  for (const [k, v] of Object.entries(body || {})) {
    const col = FIELD_MAP[k] || (ALL_CRED_FIELDS.includes(k) ? k : null)
    if (!col) continue
    if (BOOL_FIELDS.includes(col)) { out[col] = (v === true || v === 1 || v === '1' || v === '是' || v === 'true') ? 1 : 0; continue }
    if (col === 'tags') { out[col] = Array.isArray(v) ? v.map((s) => String(s).trim()).filter(Boolean) : []; continue }
    // 表单/API 统一按"元"输入，此处归一化为整数分（与详情、导出口径一致）；
    // cost_yuan 仅用于校验小数位数，不落库、不在 ALL_CRED_FIELDS 中
    if (col === 'cost_cents') {
      if (v === '' || v === null || v === undefined) { out[col] = null; continue }
      const yuan = Number(v)
      out.cost_yuan = yuan
      out[col] = Number.isFinite(yuan) ? Math.round(yuan * 100) : NaN
      continue
    }
    out[col] = (v === '' || v === null || v === undefined) ? null : (typeof v === 'string' ? v.trim() || null : v)
  }
  return out
}

function tagsToArray(row) {
  if (!row) return row
  try { row.tags = JSON.parse(row.tags || '[]') } catch { row.tags = [] }
  return row
}

// 变更历史写入：敏感字段只记"已变更"，并用「敏感信息-」前缀标记，使 changeLogsOf 白名单放行
function logChange(credentialId, field, oldValue, newValue, actorId, source = 'MANUAL') {
  const db = getDb()
  const label = FIELD_LABEL[field] || field
  const sensitive = SENSITIVE_FIELDS.has(field)
  const fieldName = sensitive ? `敏感信息-${label}` : label
  const ov = sensitive ? '（已变更）' : String(oldValue ?? '')
  const nv = sensitive ? '（已变更）' : String(newValue ?? '')
  db.prepare(`INSERT INTO change_logs (credential_id, field_name, old_value, new_value, changed_by, change_source, changed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(credentialId, fieldName, ov, nv, actorId, source, nowISO())
}

function displayOf(row) {
  const c = tagsToArray({ ...row })
  return {
    ...c,
    categoryLabel: CATEGORY_LABEL[c.category] || c.category,
    subcategoryLabel: SUBCATEGORY_LABEL[c.subcategory] || c.subcategory
  }
}

// 列表：分页、搜索、组合筛选、排序，全部叠加数据范围
export function listCredentials(user, query = {}) {
  const db = getDb()
  const { clause: scopeClause, params: scopeParams } = credentialScope(user, 'c')
  const where = []
  const params = []

  // 默认只看未归档；lifecycle='' 显式表示“全部”（含已归档）
  const lifecycle = query.lifecycle === undefined
    ? (query.displayStatus === 'ARCHIVED' ? '' : 'ACTIVE')
    : query.lifecycle
  if (lifecycle) { where.push('c.lifecycle = ?'); params.push(lifecycle) }
  if (query.category) { where.push('c.category = ?'); params.push(query.category) }
  if (query.subcategory) { where.push('c.subcategory = ?'); params.push(query.subcategory) }
  if (query.owner_user_id) { where.push('c.owner_user_id = ?'); params.push(Number(query.owner_user_id)) }
  // 归属部门筛选含下级（与数据范围、证照导出候选、台账导出口径一致）
  if (query.owner_dept_id) {
    const ids = deptTreeIds(Number(query.owner_dept_id))
    where.push(`c.owner_dept_id IN (${ids.map(() => '?').join(',')})`)
    params.push(...ids)
  }
  if (query.custodian_user_id) { where.push('c.custodian_user_id = ?'); params.push(Number(query.custodian_user_id)) }
  if (query.account_owner_user_id) { where.push('c.account_owner_user_id = ?'); params.push(Number(query.account_owner_user_id)) }
  if (query.expiry_from) { where.push('c.expiry_date >= ?'); params.push(query.expiry_from) }
  if (query.expiry_to) { where.push('c.expiry_date <= ?'); params.push(query.expiry_to) }
  if (query.is_long_term !== undefined && query.is_long_term !== '') {
    where.push('c.is_long_term = ?'); params.push(query.is_long_term === 'true' || query.is_long_term === '1' ? 1 : 0)
  }
  if (query.is_silenced === 'true' || query.is_silenced === '1') { where.push('c.silence_until >= ?'); params.push(todayLocal()) }
  else if (query.is_silenced === 'false' || query.is_silenced === '0') { where.push('(c.silence_until IS NULL OR c.silence_until < ?)'); params.push(todayLocal()) }
  if (query.tags) { where.push('c.tags LIKE ?'); params.push(`%${String(query.tags).slice(0, 50)}%`) }
  // 显示状态筛选（计算状态的近似 SQL 条件）
  if (query.displayStatus === 'ARCHIVED') { where.push("c.lifecycle = 'ARCHIVED'") }
  else if (query.displayStatus === 'RENEWING') {
    where.push("EXISTS (SELECT 1 FROM renewal_tasks rt WHERE rt.credential_id = c.id AND rt.status IN ('PENDING','IN_PROGRESS','PENDING_VERIFY'))")
  } else if (query.displayStatus === 'EXPIRED') {
    where.push('c.is_long_term = 0 AND c.expiry_date < ?'); params.push(todayLocal())
  } else if (query.displayStatus === 'EXPIRING') {
    where.push('c.is_long_term = 0 AND c.expiry_date >= ? AND c.expiry_date <= ?')
    params.push(todayLocal(), addDays(todayLocal(), maxAlertDays()))
  } else if (query.displayStatus === 'NORMAL') {
    where.push('c.is_long_term = 0 AND c.expiry_date > ?'); params.push(addDays(todayLocal(), maxAlertDays()))
  } else if (query.displayStatus === 'LONG_TERM') {
    where.push('c.is_long_term = 1')
  }
  if (query.keyword) {
    const kw = `%${String(query.keyword).slice(0, 50)}%`
    // FR-CRED-02：关键字覆盖名称/编号/平台/标签，以及归属人/保管人/账号责任人姓名
    where.push(`(c.name LIKE ? OR c.certificate_number LIKE ? OR c.certificate_serial LIKE ? OR c.platform_name LIKE ? OR c.ca_brand LIKE ? OR c.tags LIKE ?
      OR c.ip_registration_no LIKE ? OR c.right_holder LIKE ? OR c.licensor_name LIKE ?
      OR EXISTS (SELECT 1 FROM users ku WHERE ku.id = c.owner_user_id AND ku.name LIKE ?)
      OR EXISTS (SELECT 1 FROM users ku2 WHERE ku2.id = c.custodian_user_id AND ku2.name LIKE ?)
      OR EXISTS (SELECT 1 FROM users ku3 WHERE ku3.id = c.account_owner_user_id AND ku3.name LIKE ?))`)
    params.push(kw, kw, kw, kw, kw, kw, kw, kw, kw, kw, kw, kw)
  }
  const whereSql = []
  // 数据范围条件放最前，参数也放最前，保持占位符与参数顺序一致
  if (scopeClause) { whereSql.push(`(${scopeClause})`); params.unshift(...scopeParams) }
  whereSql.push(...where)
  const finalWhere = whereSql.length ? `WHERE ${whereSql.join(' AND ')}` : ''

  const page = Math.max(1, Number(query.page) || 1)
  const pageSize = [20, 50, 100].includes(Number(query.pageSize)) ? Number(query.pageSize) : 20
  const sort = query.sort || 'expiry'
  let orderBy
  if (sort === 'expiry_desc') orderBy = 'c.expiry_date DESC'
  else if (sort === 'updated') orderBy = 'c.updated_at DESC'
  else if (sort === 'name') orderBy = 'c.name ASC'
  else orderBy = 'c.is_long_term ASC, c.expiry_date ASC' // 默认到期日升序，长期有效排最后

  const total = db.prepare(`SELECT COUNT(*) AS n FROM credentials c ${finalWhere}`).get(...params).n
  const rows = db.prepare(`SELECT c.*,
      (SELECT name FROM users WHERE id = c.owner_user_id) AS owner_name,
      (SELECT name FROM departments WHERE id = c.owner_dept_id) AS owner_dept_name,
      (SELECT employment_status FROM users WHERE id = c.owner_user_id) AS owner_employment,
      (SELECT status FROM users WHERE id = c.owner_user_id) AS owner_status
    FROM credentials c ${finalWhere} ORDER BY ${orderBy} LIMIT ? OFFSET ?`)
    .all(...params, pageSize, (page - 1) * pageSize)

  const openTasks = openTaskIdsAll()
  const items = rows.map((r) => {
    const d = decorate(displayOf(r), openTasks)
    d.state.ownerInactive = r.owner_status !== 'ENABLED' || r.owner_employment === 'LEFT'
    return d
  })
  return { items, total, page, pageSize }
}

// 详情：主键 + 数据范围，查不到 404
export function getCredential(user, id) {
  const db = getDb()
  const { clause, params } = credentialScope(user)
  const sql = `SELECT c.*,
      (SELECT name FROM users WHERE id = c.owner_user_id) AS owner_name,
      (SELECT name FROM departments WHERE id = c.owner_dept_id) AS owner_dept_name,
      (SELECT name FROM users WHERE id = c.custodian_user_id) AS custodian_name,
      (SELECT name FROM users WHERE id = c.account_owner_user_id) AS account_owner_name,
      (SELECT employment_status FROM users WHERE id = c.owner_user_id) AS owner_employment,
      (SELECT status FROM users WHERE id = c.owner_user_id) AS owner_status,
      (SELECT MAX(created_at) FROM notifications WHERE credential_id = c.id) AS last_notify_at
    FROM credentials c WHERE c.id = ?${clause ? ` AND ${clause.replace(/\b(owner_user_id|custodian_user_id|account_owner_user_id|owner_dept_id)\b/g, 'c.$1')}` : ''}`
  const row = db.prepare(sql).get(id, ...params)
  if (!row) throw Err.notFound('凭证不存在或不在数据范围内')
  const decorated = decorate(displayOf(row), openTaskIdsAll())
  // FR-USER-05：详情与列表口径一致，补归属人离职/停用标记
  decorated.state.ownerInactive = row.owner_status !== 'ENABLED' || row.owner_employment === 'LEFT'
  // 详情 Tab 计数：仅返回安全整数，不含敏感信息明文/类型/可推断信息；
  // 基于已通过 credentialScope 校验的 row.id，仅读查询，不放宽权限、不新增接口。
  decorated.attachmentCount = db.prepare('SELECT COUNT(*) AS n FROM credential_files WHERE credential_id = ? AND deleted_at IS NULL').get(row.id).n
  decorated.secretCount = db.prepare('SELECT COUNT(*) AS n FROM credential_secrets WHERE credential_id = ?').get(row.id).n
  return decorated
}

// 变更历史查询（受数据范围约束）
export function changeLogsOf(user, credentialId) {
  const db = getDb()
  const cred = getCredential(user, credentialId) // 先做范围校验
  // FR-LOG-03 / FR-VAULT-08：敏感信息（含保险库与凭证敏感字段）变更的 field_name 统一带「敏感信息-」前缀、
  // old/new 均为"（已变更）"；按前缀白名单放行，不能因等值被过滤掉，记录不存储明文。
  return db.prepare(`SELECT l.*, u.name AS changed_by_name FROM change_logs l
    LEFT JOIN users u ON u.id = l.changed_by
    WHERE l.credential_id = ? AND (l.old_value <> l.new_value OR l.field_name = '_create' OR l.field_name LIKE '敏感信息%')
    ORDER BY l.changed_at DESC, l.id DESC`).all(cred.id)
    .map((l) => ({ ...l, fieldLabel: FIELD_LABEL[l.field_name] || l.field_name }))
}

// 新建凭证
export function createCredential(user, body) {
  const db = getDb()
  const data = normalizeCredentialInput(body)
  const errors = validateCredential(data, { mode: 'create' })
  if (Object.keys(errors).length) throw Err.validation('字段校验失败', errors)
  // 新建时归属部门须在用户数据范围内（DEPT_TREE/SELF）
  assertDeptInScope(user, data.owner_dept_id)

  const now = nowISO()
  const cols = [...ALL_CRED_FIELDS, 'lifecycle', 'tags', 'cost_currency', 'created_by', 'created_at', 'updated_by', 'updated_at']
  const vals = {}
  for (const c of cols) vals[c] = data[c] ?? null
  // NOT NULL 布尔字段缺省 0
  for (const b of BOOL_FIELDS) if (vals[b] === null) vals[b] = 0
  vals.tags = JSON.stringify(data.tags || [])
  vals.cost_currency = data.cost_currency || 'CNY'
  vals.lifecycle = 'ACTIVE'
  vals.created_by = user.id; vals.created_at = now; vals.updated_by = user.id; vals.updated_at = now

  const keys = Object.keys(vals)
  const placeholders = keys.map(() => '?').join(',')
  const info = db.prepare(`INSERT INTO credentials (${keys.join(',')}) VALUES (${placeholders})`).run(...keys.map((k) => vals[k]))
  const id = Number(info.lastInsertRowid)
  logChange(id, '_create', '', '新建凭证', user.id)
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'CRED_CREATE', targetType: 'CREDENTIAL', targetId: id, detail: { name: data.name } })
  return getCredential(user, id)
}

// 编辑凭证：并发检测 + 关键字段变更历史
export function updateCredential(user, id, body) {
  const db = getDb()
  const existing = getCredential(user, id) // 范围校验
  if (existing.lifecycle !== 'ACTIVE') throw Err.conflict('已归档凭证不可编辑，请先恢复')
  // 并发检测：客户端携带 updated_at，与库不一致则 409
  if (body.updated_at && body.updated_at !== existing.updated_at) {
    throw Err.conflict('数据已变更，请刷新后重试')
  }

  const data = normalizeCredentialInput(body)
  const merged = { ...existing, ...data }
  // 单条编辑换分类：按新分类预览清空不适用扩展字段后再校验新分类必填
  const clearValues = extensionClearValues(existing, data.category)
  const errors = validateCredential({ ...merged, ...clearValues }, { mode: 'edit', excludeId: id })
  if (Object.keys(errors).length) throw Err.validation('字段校验失败', errors)
  if (data.owner_dept_id) assertDeptInScope(user, data.owner_dept_id)

  const now = nowISO()
  const updatable = [...ALL_CRED_FIELDS, 'tags']
  const sets = []
  const params = []
  for (const k of updatable) {
    if (!(k in data)) continue
    sets.push(`${k} = ?`)
    params.push(k === 'tags' ? JSON.stringify(data[k] || []) : data[k])
  }
  clearExtensionFieldsOnCategoryChange(existing, data.category, user.id, sets, params)
  sets.push('updated_by = ?', 'updated_at = ?')
  params.push(user.id, now, id)
  db.prepare(`UPDATE credentials SET ${sets.join(',')} WHERE id = ?`).run(...params)

  // 变更历史：关键字段
  for (const field of CHANGE_LOG_FIELDS) {
    if (!(field in data)) continue
    const oldV = existing[field]
    const newV = data[field]
    if (JSON.stringify(oldV ?? null) !== JSON.stringify(newV ?? null)) {
      logChange(id, field, displayValue(field, oldV), displayValue(field, newV), user.id)
    }
  }
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'CRED_UPDATE', targetType: 'CREDENTIAL', targetId: id, detail: { name: merged.name } })
  return getCredential(user, id)
}

function displayValue(field, value) {
  if (BOOL_FIELDS.includes(field)) return value ? '是' : '否'
  if (field === 'category') return CATEGORY_LABEL[value] || value
  if (field === 'subcategory') return SUBCATEGORY_LABEL[value] || value
  if (value === null || value === undefined || value === '') return '（空）'
  return String(value)
}

// 归属部门数据范围校验
function assertDeptInScope(user, deptId) {
  const role = getDb().prepare('SELECT data_scope FROM roles WHERE id = ?').get(user.role_id)
  const scope = role ? role.data_scope : 'SELF'
  if (scope === 'ALL') return
  // 内联展开部门树（与 scope.js 的 deptTreeIds 一致）
  const allowed = new Set()
  const walk = (id) => { allowed.add(id); for (const r of getDb().prepare('SELECT id FROM departments WHERE parent_id = ?').all(id)) walk(r.id) }
  walk(user.dept_id)
  if (scope === 'DEPT_TREE' && !allowed.has(deptId)) throw Err.validation('归属部门不在您的数据范围内')
  if (scope === 'SELF' && deptId !== user.dept_id) throw Err.validation('归属部门不在您的数据范围内')
}

// 归档：填原因 + 未关闭任务真实校验（BR-30，阶段 5 替换占位）
export function archiveCredential(user, id, reason) {
  const db = getDb()
  const c = getCredential(user, id)
  if (c.lifecycle !== 'ACTIVE') throw Err.conflict('该凭证已归档')
  if (!String(reason || '').trim()) throw Err.validation('请填写归档原因')
  assertNoOpenTasksForArchive(id)
  const now = nowISO()
  db.prepare(`UPDATE credentials SET lifecycle='ARCHIVED', archived_at=?, archived_by=?, archive_reason=?, updated_by=?, updated_at=? WHERE id=?`)
    .run(now, user.id, String(reason).trim(), user.id, now, id)
  logChange(id, 'lifecycle', '在用', '已归档', user.id)
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'CRED_ARCHIVE', targetType: 'CREDENTIAL', targetId: id, detail: { reason } })
  return getCredential(user, id)
}

// 恢复
export function restoreCredential(user, id) {
  const db = getDb()
  const c = getCredential(user, id)
  if (c.lifecycle !== 'ARCHIVED') throw Err.conflict('该凭证未归档')
  const now = nowISO()
  db.prepare(`UPDATE credentials SET lifecycle='ACTIVE', archived_at=NULL, archived_by=NULL, archive_reason=NULL, updated_by=?, updated_at=? WHERE id=?`)
    .run(user.id, now, id)
  logChange(id, 'lifecycle', '已归档', '在用', user.id)
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'CRED_RESTORE', targetType: 'CREDENTIAL', targetId: id })
  return getCredential(user, id)
}

// ---------- 批量操作 ----------
const BATCH_MAX = 500

// 整批范围校验：所有 id 必须都在数据范围内且存在，否则列出不满足项整批拒绝
function assertBatchInScope(user, ids) {
  const db = getDb()
  if (!Array.isArray(ids) || ids.length === 0) throw Err.validation('请选择要操作的凭证')
  if (ids.length > BATCH_MAX) throw Err.validation(`单次批量操作不得超过 ${BATCH_MAX} 条`)
  const unique = [...new Set(ids.map(Number))]
  const { clause, params } = credentialScope(user)
  // 批量查询需带上分类/扩展字段/lifecycle：批量归档校验 lifecycle、批量改分类需清理不适用扩展字段
  const sql = `SELECT c.* FROM credentials c WHERE c.id IN (${unique.map(() => '?').join(',')})${clause ? ` AND ${clause.replace(/\b(owner_user_id|custodian_user_id|account_owner_user_id|owner_dept_id)\b/g, 'c.$1')}` : ''}`
  const found = db.prepare(sql).all(...unique, ...params)
  const foundIds = new Set(found.map((r) => r.id))
  const missing = unique.filter((id) => !foundIds.has(id))
  if (missing.length) {
    throw Err.conflict(`以下凭证不在您的数据范围内或不存在，整批操作已拒绝：${missing.join('、')}`)
  }
  return found
}

// 预览分类切换后需要清空的扩展字段值（用于校验与写库共用，保证同源）
function extensionClearValues(target, newCategory) {
  const out = {}
  if (!newCategory || !EXTENSION_FIELDS[newCategory] || newCategory === target.category) return out
  const keep = new Set(EXTENSION_FIELDS[newCategory])
  const cleared = new Set()
  for (const [cat, fields] of Object.entries(EXTENSION_FIELDS)) {
    if (cat === newCategory) continue
    for (const field of fields) {
      if (keep.has(field) || cleared.has(field)) continue
      const oldV = target[field]
      if (oldV === null || oldV === undefined || oldV === '') continue
      const clearV = field in CLEAR_DEFAULT ? CLEAR_DEFAULT[field] : null
      if (oldV === clearV) continue
      out[field] = clearV
      cleared.add(field)
    }
  }
  return out
}

// 分类切换时清空不适用于新分类的扩展字段（与单条编辑/前端同源），返回要清空并写入变更历史的字段
function clearExtensionFieldsOnCategoryChange(target, newCategory, actorId, sets, params) {
  const values = extensionClearValues(target, newCategory)
  for (const [field, clearV] of Object.entries(values)) {
    sets.push(`${field} = ?`)
    params.push(clearV)
    logChange(target.id, field, displayValue(field, target[field]), '（空）', actorId)
  }
  return Object.keys(values)
}

// 批量修改分类/部门/标签
export function batchEdit(user, ids, patch) {
  const db = getDb()
  const targets = assertBatchInScope(user, ids)
  const data = normalizeCredentialInput(patch)
  if (!('category' in data) && !('owner_dept_id' in data) && !('tags' in data)) {
    throw Err.validation('至少提供分类、归属部门或标签中的一项')
  }
  if (data.owner_dept_id) assertDeptInScope(user, data.owner_dept_id)
  if (data.category && !data.subcategory) throw Err.validation('改分类须同时选择二级分类')
  const now = nowISO()
  const run = db.transaction(() => {
    for (const t of targets) {
      const clearValues = extensionClearValues(t, data.category)
      // 批量改分类后按新分类校验必填项与唯一性；任一条失败整批回滚
      const errors = validateCredential({ ...t, ...data, ...clearValues }, { mode: 'edit', excludeId: t.id })
      if (Object.keys(errors).length) {
        throw Err.validation(`凭证 #${t.id}（${t.name}）校验失败：${Object.values(errors)[0]}`, errors)
      }
      const sets = []
      const params = []
      for (const field of ['category', 'subcategory', 'owner_dept_id', 'tags']) {
        if (!(field in data)) continue
        sets.push(`${field} = ?`)
        params.push(field === 'tags' ? JSON.stringify(data.tags || []) : data[field])
        const oldV = t[field]
        const newV = data[field]
        if (JSON.stringify(oldV ?? null) !== JSON.stringify(newV ?? null)) {
          logChange(t.id, field, displayValue(field, oldV), displayValue(field, newV), user.id)
        }
      }
      // 需求 5.4.5：改分类时清空不适用于新分类的扩展字段并写变更历史
      clearExtensionFieldsOnCategoryChange(t, data.category, user.id, sets, params)
      if (!sets.length) continue
      sets.push('updated_by = ?', 'updated_at = ?')
      params.push(user.id, now, t.id)
      db.prepare(`UPDATE credentials SET ${sets.join(',')} WHERE id = ?`).run(...params)
    }
  })
  run()
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'CRED_BATCH', targetType: 'CREDENTIAL', detail: { operation: '批量修改', count: targets.length } })
  return { success: targets.length, failed: [] }
}

// 批量转移归属人/保管人/账号责任人
export function batchTransfer(user, ids, patch) {
  const db = getDb()
  const targets = assertBatchInScope(user, ids)
  const data = normalizeCredentialInput(patch)
  const refs = ['owner_user_id', 'custodian_user_id', 'account_owner_user_id']
  if (!refs.some((r) => r in data)) throw Err.validation('至少提供一项要转移的责任人')
  for (const r of refs) {
    if (r in data && data[r] && !db.prepare('SELECT 1 FROM users WHERE id = ?').get(data[r])) {
      throw Err.validation(`${r} 对应用户不存在`)
    }
  }
  // 新归属人必须为启用状态（BR-27）
  if ('owner_user_id' in data && data.owner_user_id) {
    const u = db.prepare('SELECT status FROM users WHERE id = ?').get(data.owner_user_id)
    if (u.status !== 'ENABLED') throw Err.validation('新归属人必须为启用状态')
    assertDeptInScope(user, db.prepare('SELECT dept_id FROM users WHERE id = ?').get(data.owner_user_id).dept_id)
  }
  const now = nowISO()
  const run = db.transaction(() => {
    for (const t of targets) {
      const sets = []
      const params = []
      for (const r of refs) {
        if (!(r in data)) continue
        sets.push(`${r} = ?`); params.push(data[r])
        if (JSON.stringify(t[r] ?? null) !== JSON.stringify(data[r] ?? null)) {
          logChange(t.id, r, displayValue(r, t[r]), displayValue(r, data[r]), user.id)
        }
      }
      // 归属人变化时同步归属部门（FR-09：由操作方显式指定，默认取新归属人部门）
      if ('owner_user_id' in data && data.owner_user_id && !('owner_dept_id' in data)) {
        const newDept = db.prepare('SELECT dept_id FROM users WHERE id = ?').get(data.owner_user_id).dept_id
        sets.push('owner_dept_id = ?'); params.push(newDept)
        if (t.owner_dept_id !== newDept) logChange(t.id, 'owner_dept_id', displayValue('owner_dept_id', t.owner_dept_id), displayValue('owner_dept_id', newDept), user.id)
      }
      sets.push('updated_by = ?', 'updated_at = ?')
      params.push(user.id, now, t.id)
      db.prepare(`UPDATE credentials SET ${sets.join(',')} WHERE id = ?`).run(...params)
    }
  })
  run()
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'CRED_BATCH', targetType: 'CREDENTIAL', detail: { operation: '批量转移', count: targets.length } })
  return { success: targets.length, failed: [] }
}

// 批量归档（需求 5.4.5/5.4.6、AC-CRED-06）
// 整批预校验：已归档 / 存在未关闭续期任务 / 无权限或不存在 → 列出全部不满足项整批拒绝；
// 全部满足后在单事务内逐条真实归档 + 写变更历史，审计按真实成功条数记录。
export function batchArchive(user, ids, reason) {
  const db = getDb()
  const targets = assertBatchInScope(user, ids) // 无权限/不存在已在其中整批拒绝
  if (!String(reason || '').trim()) throw Err.validation('请填写统一的归档原因')

  const problems = []
  for (const t of targets) {
    if (t.lifecycle !== 'ACTIVE') {
      problems.push(`凭证 #${t.id}（${t.name}）：已归档`)
      continue
    }
    const tasks = db.prepare(`SELECT id, status, due_date FROM renewal_tasks
      WHERE credential_id = ? AND status IN ('PENDING','IN_PROGRESS','PENDING_VERIFY') ORDER BY id`).all(t.id)
    if (tasks.length) {
      const list = tasks.map((x) => `#${x.id}（${x.status}，期望完成 ${x.due_date}）`).join('、')
      problems.push(`凭证 #${t.id}（${t.name}）：存在未关闭的续期任务 ${list}`)
    }
  }
  if (problems.length) {
    throw Err.conflict(`以下凭证不满足归档条件，整批操作已拒绝：${problems.join('；')}`)
  }

  const now = nowISO()
  const run = db.transaction(() => {
    for (const t of targets) {
      const info = db.prepare(`UPDATE credentials SET lifecycle='ARCHIVED', archived_at=?, archived_by=?, archive_reason=?, updated_by=?, updated_at=? WHERE id=? AND lifecycle='ACTIVE'`)
        .run(now, user.id, String(reason).trim(), user.id, now, t.id)
      if (info.changes !== 1) throw Err.conflict(`凭证 #${t.id} 状态已变更，整批操作已回滚`)
      logChange(t.id, 'lifecycle', '在用', '已归档', user.id)
    }
  })
  run()
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'CRED_BATCH', targetType: 'CREDENTIAL', detail: { operation: '批量归档', count: targets.length, reason } })
  return {
    success: targets.length,
    failed: [],
    items: targets.map((t) => ({ id: t.id, name: t.name, lifecycle: 'ARCHIVED' }))
  }
}


// ---------- 手动静默（阶段 4）----------
import { isValidDate } from './date.js'

// 设置静默：截止日期 + 原因成对，不得无限期（截止日不得早于今天），写审计
export function setSilence(user, id, until, reason, ip = '', userAgent = '') {
  const db = getDb()
  const c = getCredential(user, id)
  if (c.lifecycle !== 'ACTIVE') throw Err.conflict('已归档凭证不可设置静默')
  if (!isValidDate(until)) throw Err.validation('静默截止日期格式应为 YYYY-MM-DD')
  if (until < todayLocal()) throw Err.validation('静默截止日期不得早于今天')
  if (!String(reason || '').trim()) throw Err.validation('请填写静默原因')
  db.prepare('UPDATE credentials SET silence_until = ?, silence_reason = ?, updated_by = ?, updated_at = ? WHERE id = ?')
    .run(until, String(reason).trim(), user.id, nowISO(), id)
  logChange(id, 'silence_until', c.silence_until || '（空）', until, user.id)
  logChange(id, 'silence_reason', c.silence_reason || '（空）', String(reason).trim(), user.id)
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'CRED_SILENCE_SET',
    targetType: 'CREDENTIAL', targetId: id, detail: { until }, ip, userAgent })
  return getCredential(user, id)
}

// 取消静默：写审计
export function clearSilence(user, id, ip = '', userAgent = '') {
  const db = getDb()
  const c = getCredential(user, id)
  if (!c.silence_until) throw Err.conflict('该凭证未设置静默')
  db.prepare('UPDATE credentials SET silence_until = NULL, silence_reason = NULL, updated_by = ?, updated_at = ? WHERE id = ?')
    .run(user.id, nowISO(), id)
  logChange(id, 'silence_until', c.silence_until, '（空）', user.id)
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'CRED_SILENCE_CLEAR',
    targetType: 'CREDENTIAL', targetId: id, ip, userAgent })
  return getCredential(user, id)
}
