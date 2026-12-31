// 导入导出业务（需求 5.10 / 技术 3.11）：ExcelJS 模板、解析校验、暂存30分钟、原子导入、脱敏流式导出。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import ExcelJS from 'exceljs'
import { getDb, nowISO, audit } from '../../db/index.js'
import { config } from '../../config/index.js'
import { Err } from '../../utils/response.js'
import { credentialScope, deptTreeIds } from '../../middleware/scope.js'
import { validateCredential } from '../credentials/validate.js'
import {
  CATEGORY_LABEL, SUBCATEGORY_LABEL, SUBCATEGORIES, ACTIVE_SUBCATEGORIES,
  LEGACY_CATEGORY_LABEL, LEGACY_SUBCATEGORY_LABEL, SUBCATEGORY_MERGE, DEPRECATED_FIELDS,
  EDUCATION_LEVELS, CE_STATUS, ACCOUNT_TYPES, PERMISSION_LEVELS, CURRENCIES,
  KEY_CUSTODY, IP_TYPES, ALL_CRED_FIELDS
} from '../credentials/constants.js'
import { isValidDate, todayLocal, daysLeft } from '../credentials/date.js'
import { credentialState } from '../credentials/state.js'
import { openTaskIdsAll } from '../renewals/service.js'
import { MASKED, maskByField } from '../../utils/mask.js'
import {
  TEMPLATE_COLUMNS, LABEL_TO_KEY, REQUIRED_LABELS, IMPORT_FIELD_MAP, BOOL_KEYS, DATE_KEYS,
  EXPORT_COLUMNS, MAX_IMPORT_ROWS, MAX_EXPORT_ROWS, STAGING_TTL_MINUTES
} from './constants.js'
import { buildDuplicateIndex, rowDedupeKey, findExistingCredential } from './duplicate.js'
// EXPORT_COLUMNS 使用前端展示键（camelCase），数据库为 snake_case；显式映射，避免关键列为空。
const EXPORT_DB_KEY = (key) => IMPORT_FIELD_MAP[key] || key

const BOOL_FIELDS = ['is_long_term', 'continuing_education_required', 'auto_renewal', 'mfa_enabled']

function cellText(v) {
  if (v === null || v === undefined) return ''
  if (v instanceof Date) {
    const p = (n) => String(n).padStart(2, '0')
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`
  }
  if (typeof v === 'object') {
    if (v.text !== undefined) return String(v.text).trim()
    if (v.result !== undefined) return String(v.result).trim()
    if (v.richText) return v.richText.map((r) => r.text).join('')
    return ''
  }
  return String(v).trim()
}

function boolValue(v) {
  if (typeof v === 'boolean') return v
  return ['是', 'true', '1', 'Y', 'TRUE'].includes(String(v || '').trim())
}

// ---------- 模板 ----------

export function buildTemplateWorkbook() {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('凭证导入')
  ws.columns = TEMPLATE_COLUMNS.map((c) => ({ header: c.label, key: c.key, width: 18 }))
  ws.getRow(1).font = { bold: true }

  const help = wb.addWorksheet('填写说明')
  help.addRow(['列名', '是否必填', '填写说明', '示例'])
  for (const c of TEMPLATE_COLUMNS) {
    let tip = ''
    if (c.key === 'isLongTerm') tip = '填“是”时到期日期必须为空'
    else if (c.key === 'tags') tip = '多个标签用分号分隔，最多 10 个'
    else if (c.key === 'cost') tip = '单位：元（最多两位小数），系统自动换算为分存储'
    else if (DEPRECATED_FIELDS.has(c.key)) tip = '已停用（仅兼容旧模板），不建议填写'
    else if (c.key === 'keyCustody') tip = 'CA 数字证书适用；选“自管”时私钥/Key存放位置必填'
    else if (c.key === 'privateKeyLocation') tip = '只填写存放位置，禁止填写私钥内容；私钥保管方式为“自管”时必填'
    else if (c.key === 'pinPasswordHint') tip = '只填写存放位置，不得填写口令明文'
    else if (c.key === 'ipType') tip = '知识产权与授权许可适用：权利证书填商标/专利/软件著作权/作品著作权/其他；授权许可填品牌授权/技术授权/渠道授权/特许经营/软件许可/其他'
    else if (c.key === 'ipRegistrationNo') tip = '权利证书（注册号/申请号）必填；授权许可可填授权编号'
    else if (c.key === 'licensorName' || c.key === 'licenseScope') tip = '授权许可（LICENSE_GRANT）必填'
    else if (c.key === 'id') tip = '导出文件自带的凭证编号（仅接受无前导零的正整数）；编号未命中或格式非法时继续按业务键判重，默认跳过重复、绝不重复追加'
    help.addRow([c.label, c.required ? '必填' : '选填', tip, c.example])
  }
  help.addRow([])
  help.addRow(['说明', '模板不包含密码、PIN 等敏感字段，导入后由授权人员单独录入。', '', ''])
  help.addRow(['说明', '日期格式 YYYY-MM-DD；归属人/保管人/账号责任人填写系统中的姓名。', '', ''])
  help.addRow(['说明', '归属部门留空时默认取归属人所在部门。', '', ''])
  help.addRow(['说明', '旧版带 A./B./C./D. 前缀的一级分类名称与旧二级分类名称仍兼容导入。', '', ''])
  help.addRow(['说明', '原“第三方服务账号”（THIRD_PARTY）已合并到“业务 / 云平台”，导入时自动映射；历史记录保留原显示。', '', ''])
  help.addRow(['说明', '默认仅新增：库内已存在或文件内重复的凭证行自动跳过并在校验报告与错误明细中标注「重复：…」，不覆盖已有数据。', '', ''])

  const enums = wb.addWorksheet('枚举取值')
  enums.addRow(['枚举项', '可选值'])
  enums.addRow(['一级分类', Object.values(CATEGORY_LABEL).join(' / ')])
  for (const [code, subs] of Object.entries(ACTIVE_SUBCATEGORIES)) {
    enums.addRow([`二级分类（${CATEGORY_LABEL[code]}）`, subs.map((s) => SUBCATEGORY_LABEL[s]).join(' / ')])
  }
  enums.addRow(['二级分类兼容', '第三方服务账号（已合并到业务 / 云平台，导入自动映射）'])
  enums.addRow(['账号类型', ACCOUNT_TYPES.join(' / ')])
  enums.addRow(['权限级别', PERMISSION_LEVELS.join(' / ')])
  enums.addRow(['学历层次', EDUCATION_LEVELS.join(' / ')])
  enums.addRow(['继续教育状态', CE_STATUS.join(' / ')])
  enums.addRow(['币种', CURRENCIES.join(' / ')])
  enums.addRow(['私钥保管方式', KEY_CUSTODY.join(' / ')])
  enums.addRow(['知识产权/许可类型', IP_TYPES.join(' / ')])
  enums.addRow(['是 / 否', '是 / 否'])
  return wb
}

// ---------- 暂存过期清理 ----------

export function cleanupStaging() {
  const db = getDb()
  const now = nowISO()
  const expired = db.prepare('SELECT batch_id, error_file_path FROM import_staging_batches WHERE expires_at < ?').all(now)
  const run = db.transaction(() => {
    for (const b of expired) {
      db.prepare('DELETE FROM import_staging_rows WHERE batch_id = ?').run(b.batch_id)
      db.prepare('DELETE FROM import_staging_batches WHERE batch_id = ?').run(b.batch_id)
    }
  })
  run()
  for (const b of expired) {
    if (b.error_file_path) { try { fs.unlinkSync(b.error_file_path) } catch {} }
  }
  return expired.length
}

// ---------- 解析校验 ----------

function resolveUserByName(name, label, reasons) {
  if (!name) return null
  const rows = getDb().prepare(`SELECT id, name, dept_id, status, employment_status FROM users WHERE name = ?`).all(name)
  if (!rows.length) { reasons.push(`${label}“${name}”在系统中不存在`); return null }
  if (rows.length > 1) { reasons.push(`${label}“${name}”存在重名，无法确定`); return null }
  const u = rows[0]
  if (u.status !== 'ENABLED' || u.employment_status === 'LEFT') { reasons.push(`${label}“${name}”已停用或离职`); return null }
  return u
}

function resolveDeptByName(name, label, reasons) {
  if (!name) return null
  const rows = getDb().prepare('SELECT id, name FROM departments WHERE name = ?').all(name)
  if (!rows.length) { reasons.push(`${label}“${name}”在系统中不存在`); return null }
  if (rows.length > 1) { reasons.push(`${label}“${name}”存在重名，无法确定`); return null }
  return rows[0]
}

function assertDeptInScope(user, deptId, reasons) {
  const role = getDb().prepare('SELECT data_scope FROM roles WHERE id = ?').get(user.role_id)
  const scope = role ? role.data_scope : 'SELF'
  if (scope === 'ALL') return
  if (scope === 'DEPT_TREE') {
    if (!deptTreeIds(user.dept_id).includes(deptId)) reasons.push('归属部门不在您的数据范围内')
    return
  }
  if (deptId !== user.dept_id) reasons.push('归属部门不在您的数据范围内')
}

export async function validateImport(buffer, fileName, user) {
  cleanupStaging()
  const db = getDb()
  const wb = new ExcelJS.Workbook()
  try {
    await wb.xlsx.load(buffer)
  } catch {
    throw Err.validation('上传的文件不是有效的 Excel，请使用系统模板')
  }
  const ws = wb.worksheets[0]
  if (!ws) throw Err.validation('文件中没有工作表')
  const headers = (ws.getRow(1).values || []).slice(1).map((v) => cellText(v))
  if (!headers.length) throw Err.validation('空文件，请使用系统模板填写后再上传')
  const missing = REQUIRED_LABELS.filter((l) => !headers.includes(l))
  if (missing.length) throw Err.validation(`表头与模板不符，缺少「${missing.join('、')}」列，请使用系统模板`)

  const rawRows = []
  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return
    const obj = {}
    for (let i = 1; i <= headers.length; i++) obj[headers[i - 1]] = cellText(row.getCell(i).value)
    if (Object.values(obj).some((v) => v !== '')) rawRows.push({ rowNo: rowNumber, cells: obj })
  })
  if (!rawRows.length) throw Err.validation('文件中没有可导入的数据行')
  if (rawRows.length > MAX_IMPORT_ROWS) throw Err.validation(`单次导入不得超过 ${MAX_IMPORT_ROWS} 行，请拆分文件`)

  const okRows = []
  const errorRows = []
  const duplicateRows = []
  const idWarnings = []
  const seenKeys = new Map()
  const dupIndex = buildDuplicateIndex()
  let invalidCount = 0
  let skipCount = 0

  for (const { rowNo, cells } of rawRows) {
    const raw = {}
    for (const [label, value] of Object.entries(cells)) {
      const key = LABEL_TO_KEY[String(label).trim()]
      if (key) raw[key] = value
    }
    const reasons = []

    // 分类：中文标签、枚举编码、旧版带 A./B./C./D. 前缀名称均可；已合并二级自动映射
    const rawCat = String(raw.category || '').trim()
    const category = LEGACY_CATEGORY_LABEL[rawCat]
      || Object.entries(CATEGORY_LABEL).find(([, label]) => label === rawCat)?.[0]
      || rawCat
    const rawSub = String(raw.subcategory || '').trim()
    let subcategory = LEGACY_SUBCATEGORY_LABEL[rawSub]
      || Object.entries(SUBCATEGORY_LABEL).find(([, label]) => label === rawSub)?.[0]
      || rawSub
    if (SUBCATEGORY_MERGE[subcategory]) subcategory = SUBCATEGORY_MERGE[subcategory]
    if (!CATEGORY_LABEL[category]) reasons.push(`一级分类“${raw.category || ''}”不在可选范围内`)
    else if (!SUBCATEGORIES[category]?.includes(subcategory)) reasons.push(`二级分类“${raw.subcategory || ''}”不属于${CATEGORY_LABEL[category]}`)

    const owner = resolveUserByName(raw.ownerUserName, '归属人', reasons)
    let dept = raw.ownerDeptName ? resolveDeptByName(raw.ownerDeptName, '归属部门', reasons) : null
    if (!raw.ownerDeptName && owner) dept = getDb().prepare('SELECT id, name FROM departments WHERE id = ?').get(owner.dept_id)
    if (!dept && !raw.ownerDeptName) reasons.push('归属部门不能为空（或归属人无所属部门）')
    if (dept) assertDeptInScope(user, dept.id, reasons)
    const custodian = resolveUserByName(raw.custodianUserName, '保管人', reasons)
    const accountOwner = resolveUserByName(raw.accountOwnerUserName, '账号责任人', reasons)

    const form = {}
    for (const [key, value] of Object.entries(raw)) {
      const col = IMPORT_FIELD_MAP[key]
      if (!col) continue
      let v = value
      if (BOOL_KEYS.includes(key)) v = boolValue(v) ? 1 : 0
      else if (DATE_KEYS.includes(key)) v = v === '' ? null : v
      else if (key === 'cost') v = v === '' ? null : Number(v)
      else if (key === 'tags') v = v ? v.split(/[;,，；]/).map((s) => s.trim()).filter(Boolean) : []
      else v = v === '' ? null : v
      form[col] = v
    }
    form.category = category || null
    form.subcategory = subcategory || null
    form.owner_user_id = owner ? owner.id : null
    form.owner_dept_id = dept ? dept.id : null
    form.custodian_user_id = custodian ? custodian.id : null
    form.account_owner_user_id = accountOwner ? accountOwner.id : null
    for (const b of BOOL_FIELDS) if (form[b] === undefined) form[b] = 0

    // 日期格式（validateCredential 也校验，这里给出更明确的错误行原因）
    for (const key of DATE_KEYS) {
      const col = IMPORT_FIELD_MAP[key]
      if (form[col] && !isValidDate(form[col])) reasons.push(`${TEMPLATE_COLUMNS.find((c) => c.key === key)?.label || key}格式应为 YYYY-MM-DD`)
    }
    if (form.cost_cents !== null && form.cost_cents !== undefined) {
      const n = Number(form.cost_cents)
      if (!Number.isFinite(n) || n < 0 || Math.abs(Math.round(n * 100) - n * 100) > 1e-6) {
        reasons.push('费用必须为不小于 0 的金额（元，最多两位小数）')
      } else {
        form.cost_cents = Math.round(n * 100)
      }
    }
    const baseErrors = validateCredential(form, { mode: 'create' })
    for (const msg of Object.values(baseErrors)) reasons.push(msg)
    const unique = [...new Set(reasons)]
    const rowName = raw.name || '（未填名称）'
    if (unique.length) {
      invalidCount++
      errorRows.push({ rowNo, name: rowName, reasons: unique, type: 'error' })
      continue
    }

    // 默认策略：跳过重复（库内已存在 / 文件内重复），绝不静默追加或覆盖
    const dedupe = rowDedupeKey(form, raw.id)
    if (dedupe && seenKeys.has(dedupe.key)) {
      const firstRow = seenKeys.get(dedupe.key)
      const label = dedupe.type === 'id' ? '编号' : '业务键'
      const entry = { rowNo, name: rowName, reasons: [`重复：文件内第 ${firstRow} 行相同${label}`], type: 'duplicate', matchType: dedupe.matchType }
      skipCount++
      duplicateRows.push(entry)
      errorRows.push(entry)
      continue
    }
    if (dedupe) seenKeys.set(dedupe.key, rowNo)
    const found = findExistingCredential(form, raw.id, dupIndex)
    if (found.invalidId) {
      idWarnings.push(`编号格式非法，已按业务键判重（原值：“${String(raw.id).trim()}”）`)
    }
    if (found.row) {
      const entry = { rowNo, name: rowName, reasons: [`重复：已存在凭证 #${found.row.id}`], type: 'duplicate', matchType: found.matchType }
      skipCount++
      duplicateRows.push(entry)
      errorRows.push(entry)
      continue
    }
    okRows.push({ rowNo, form, ownerName: owner ? owner.name : '' })
  }

  // 暂存校验通过行 + 生成错误明细文件（文件操作在写库事务之外）
  const batchId = crypto.randomUUID()
  const now = new Date()
  const expiresAt = new Date(now.getTime() + STAGING_TTL_MINUTES * 60000).toISOString()
  let errorFilePath = null
  if (errorRows.length) {
    const ew = new ExcelJS.Workbook()
    const es = ew.addWorksheet('错误明细')
    es.columns = [
      { header: '行号', key: 'rowNo', width: 10 },
      { header: '凭证名称', key: 'name', width: 30 },
      { header: '类型', key: 'type', width: 14 },
      { header: '错误原因', key: 'reason', width: 80 }
    ]
    for (const e of errorRows) es.addRow({ rowNo: e.rowNo, name: e.name, type: e.type === 'duplicate' ? '跳过重复' : '错误', reason: e.reasons.join('；') })
    // 先去掉原扩展名再 sanitize，避免生成 `____.xlsx.xlsx` 双扩展名
    const stem = path.basename(String(fileName || 'import')).replace(/\.(xlsx|xls)$/i, '')
    const safeName = stem.replace(/[^\w.\-\u4e00-\u9fa5]/g, '_').slice(0, 80) || 'import'
    errorFilePath = path.join(config.tempDir, `import-errors-${batchId}-${safeName}.xlsx`)
    fs.mkdirSync(config.tempDir, { recursive: true })
    await ew.xlsx.writeFile(errorFilePath)
  }

  const run = db.transaction(() => {
    db.prepare(`INSERT INTO import_staging_batches (batch_id, file_name, total_rows, ok_rows, fail_rows, error_file_path, imported_by, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(batchId, String(fileName || ''), rawRows.length, okRows.length, errorRows.length, errorFilePath, user.id, nowISO(), expiresAt)
    const ins = db.prepare('INSERT INTO import_staging_rows (batch_id, row_no, payload_json) VALUES (?, ?, ?)')
    for (const r of okRows) ins.run(batchId, r.rowNo, JSON.stringify(r.form))
  })
  run()

  return {
    batchId, fileName: String(fileName || ''), expiresAt,
    total: rawRows.length, okCount: okRows.length,
    skipCount, invalidCount, errorCount: errorRows.length,
    duplicateRows, errorRows,
    warnings: [...new Set(idWarnings)],
    preview: okRows.slice(0, 5).map((r) => ({
      name: r.form.name,
      category: CATEGORY_LABEL[r.form.category] || r.form.category,
      owner: r.ownerName || '—',
      expiry: r.form.is_long_term ? '长期有效' : (r.form.expiry_date || '—')
    }))
  }
}

// 从错误明细文件统计「跳过重复 / 格式错误」，无需新增数据库迁移即可区分批次统计口径
async function errorFileStats(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return { skipped: 0, invalid: 0 }
  try {
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.readFile(filePath)
    const ws = wb.worksheets[0]
    if (!ws) return { skipped: 0, invalid: 0 }
    const headers = (ws.getRow(1).values || []).slice(1).map((v) => cellText(v))
    const reasonIdx = headers.findIndex((h) => h === '错误原因') + 1
    let skipped = 0, invalid = 0
    ws.eachRow((row, n) => {
      if (n === 1) return
      const reason = cellText(row.getCell(reasonIdx || 4).value)
      if (!reason) return
      if (reason.startsWith('重复：')) skipped++
      else invalid++
    })
    return { skipped, invalid }
  } catch { return { skipped: 0, invalid: 0 } }
}

// ---------- 确认导入（原子写入） ----------

export async function confirmImport(batchId, user) {
  cleanupStaging()
  const db = getDb()
  const batch = db.prepare('SELECT * FROM import_staging_batches WHERE batch_id = ?').get(batchId)
  if (!batch) throw Err.validation('导入批次不存在或已失效，请重新上传校验')
  if (batch.imported_by !== user.id) throw Err.forbidden('该导入批次不属于当前用户')
  if (batch.expires_at < nowISO()) {
    db.prepare('DELETE FROM import_staging_rows WHERE batch_id = ?').run(batchId)
    db.prepare('DELETE FROM import_staging_batches WHERE batch_id = ?').run(batchId)
    throw Err.validation('校验结果已超过 30 分钟有效期，请重新上传')
  }
  const rows = db.prepare('SELECT row_no, payload_json FROM import_staging_rows WHERE batch_id = ? ORDER BY row_no').all(batchId)
  if (!rows.length) throw Err.validation('没有可导入的行')

  const now = nowISO()
  let inserted = 0
  let batchRecordId = null
  const run = db.transaction(() => {
    const cols = [...ALL_CRED_FIELDS, 'lifecycle', 'tags', 'cost_currency', 'created_by', 'created_at', 'updated_by', 'updated_at']
    const ins = db.prepare(`INSERT INTO credentials (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`)
    const logIns = db.prepare(`INSERT INTO change_logs (credential_id, field_name, old_value, new_value, changed_by, change_source, changed_at)
      VALUES (?, '_create', '', '导入创建', ?, 'IMPORT', ?)`)
    for (const r of rows) {
      const form = JSON.parse(r.payload_json)
      const vals = {}
      for (const c of cols) vals[c] = null
      for (const c of ALL_CRED_FIELDS) if (form[c] !== undefined) vals[c] = form[c]
      for (const b of BOOL_FIELDS) if (vals[b] === null) vals[b] = 0
      vals.tags = JSON.stringify(Array.isArray(form.tags) ? form.tags : [])
      vals.cost_currency = form.cost_currency || 'CNY'
      vals.lifecycle = 'ACTIVE'
      vals.created_by = user.id; vals.created_at = now; vals.updated_by = user.id; vals.updated_at = now
      const info = ins.run(...cols.map((c) => vals[c]))
      const id = Number(info.lastInsertRowid)
      logIns.run(id, user.id, now)
      inserted++
    }
    const batchInfo = db.prepare(`INSERT INTO import_batches (file_name, total_rows, success_rows, fail_rows, error_file_path, imported_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(batch.file_name, batch.total_rows, inserted, batch.fail_rows, batch.error_file_path, user.id, now)
    batchRecordId = Number(batchInfo.lastInsertRowid)
    db.prepare('DELETE FROM import_staging_rows WHERE batch_id = ?').run(batchId)
    db.prepare('DELETE FROM import_staging_batches WHERE batch_id = ?').run(batchId)
  })
  try {
    run()
  } catch (e) {
    // 事务内任一步失败整批回滚；唯一索引兜底冲突转为可读业务错误，不裸露 500
    if (e && String(e.code || '').startsWith('SQLITE_CONSTRAINT_UNIQUE')) {
      throw Err.conflict('平台账号“平台名称 + 账号/登录名”在未归档凭证中已存在，导入已整批回滚')
    }
    throw Err.conflict(`导入失败，整批已回滚：${e.message}`)
  }
  const stats = await errorFileStats(batch.error_file_path)
  // FR-IMP-04：确认导入后保留错误明细文件（随临时目录清理策略清理），
  // 使批次历史中的"下载错误明细"入口仍可下载；暂存清理只处理 staging 批次，不会误删此文件。
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'IMPORT', targetType: 'CREDENTIAL',
    detail: { fileName: batch.file_name, success: inserted, skipped: stats.skipped, fail: stats.invalid, batchId } })
  // id 为批次历史自增 ID（可用于 /api/import-export/errors/:id）；batchId 保留暂存 UUID 以兼容既有调用方
  return { success: inserted, skipped: stats.skipped, errors: stats.invalid,
    id: batchRecordId, batchId, stagingBatchId: batchId, fileName: batch.file_name }
}

export async function listBatches() {
  const rows = getDb().prepare(`SELECT b.*, u.name AS imported_by_name FROM import_batches b
    LEFT JOIN users u ON u.id = b.imported_by ORDER BY b.created_at DESC, b.id DESC LIMIT 100`).all()
  for (const r of rows) {
    const stats = await errorFileStats(r.error_file_path)
    r.skipped_rows = stats.skipped
    r.invalid_rows = stats.invalid
  }
  return rows
}

export function errorFilePath(batchId, user) {
  const row = getDb().prepare('SELECT error_file_path, imported_by FROM import_batches WHERE id = ?').get(batchId)
  if (!row || !row.error_file_path) throw Err.notFound('错误明细文件不存在')
  if (row.imported_by !== user.id) throw Err.notFound('错误明细文件不存在')
  const abs = path.resolve(row.error_file_path)
  if (!fs.existsSync(abs)) throw Err.notFound('错误明细文件不存在或已过期')
  return abs
}

// 校验阶段的错误明细（暂存批次，UUID，仅本人）
export function stagingErrorFilePath(batchId, user) {
  const row = getDb().prepare('SELECT error_file_path, imported_by FROM import_staging_batches WHERE batch_id = ?').get(batchId)
  if (!row || !row.error_file_path) throw Err.notFound('错误明细文件不存在')
  if (row.imported_by !== user.id) throw Err.notFound('错误明细文件不存在')
  const abs = path.resolve(row.error_file_path)
  if (!fs.existsSync(abs)) throw Err.notFound('错误明细文件不存在或已过期')
  return abs
}

// ---------- 导出（脱敏 + 数据范围 + 审计） ----------

export function prepareExportRows(user, query = {}) {
  const db = getDb()
  const { clause, params: scopeParams } = credentialScope(user, 'c')
  const params = []
  const where = ["c.lifecycle = 'ACTIVE'"]
  if (clause) { where.push(`(${clause})`); params.push(...scopeParams) }
  if (query.keyword) {
    const kw = `%${String(query.keyword).slice(0, 50)}%`
    where.push('(c.name LIKE ? OR c.certificate_number LIKE ? OR c.platform_name LIKE ? OR c.account_identifier LIKE ?)')
    params.push(kw, kw, kw, kw)
  }
  if (query.category) { where.push('c.category = ?'); params.push(query.category) }
  const today = todayLocal()
  if (query.status === 'EXPIRED') { where.push('c.is_long_term = 0 AND c.expiry_date < ?'); params.push(today) }
  else if (query.status === 'EXPIRING') {
    const maxDays = Math.max(...getDb().prepare("SELECT days_before FROM alert_rules WHERE enabled = 1 AND level <> 'EXPIRED'").all().map((r) => r.days_before), 0)
    where.push('c.is_long_term = 0 AND c.expiry_date >= ? AND c.expiry_date <= ?')
    params.push(today, new Date(Date.parse(today + 'T00:00:00Z') + maxDays * 86400000).toISOString().slice(0, 10))
  } else if (query.status === 'NORMAL') {
    where.push('c.is_long_term = 0 AND (c.expiry_date IS NULL OR c.expiry_date > ?)')
    params.push(today)
  } else if (query.status === 'LONG_TERM') { where.push('c.is_long_term = 1') }
  if (query.ids) {
    const ids = String(query.ids).split(',').map(Number).filter(Boolean).slice(0, MAX_EXPORT_ROWS)
    if (!ids.length) throw Err.validation('请选择要导出的凭证')
    where.push(`c.id IN (${ids.map(() => '?').join(',')})`)
    params.push(...ids)
  }
  if (query.deptId) {
    const ids = deptTreeIds(Number(query.deptId))
    where.push(`c.owner_dept_id IN (${ids.map(() => '?').join(',')})`)
    params.push(...ids)
  }
  const whereSql = `WHERE ${where.join(' AND ')}`
  const count = db.prepare(`SELECT COUNT(*) AS n FROM credentials c ${whereSql}`).get(...params).n
  if (count > MAX_EXPORT_ROWS) throw Err.validation(`筛选结果 ${count} 条，超过单次导出上限 ${MAX_EXPORT_ROWS} 行，请缩小筛选范围`)
  const creds = db.prepare(`SELECT c.*,
      (SELECT name FROM users WHERE id = c.owner_user_id) AS owner_name,
      (SELECT name FROM departments WHERE id = c.owner_dept_id) AS owner_dept_name,
      (SELECT name FROM users WHERE id = c.custodian_user_id) AS custodian_name,
      (SELECT name FROM users WHERE id = c.account_owner_user_id) AS account_owner_name
    FROM credentials c ${whereSql} ORDER BY c.id`).all(...params)
  const openTaskIds = openTaskIdsAll()
  const rows = creds.map((c) => {
    const state = credentialState(c, openTaskIds)
    const files = db.prepare('SELECT file_name FROM credential_files WHERE credential_id = ? AND deleted_at IS NULL ORDER BY id').all(c.id)
    const out = {}
    for (const col of EXPORT_COLUMNS) {
      let v = ''
      switch (col.key) {
        case 'id': v = c.id; break
        case 'categoryLabel': v = CATEGORY_LABEL[c.category] || c.category; break
        case 'subcategoryLabel': v = SUBCATEGORY_LABEL[c.subcategory] || c.subcategory; break
        case 'displayStatus': v = ({ NORMAL: '正常', EXPIRING: '即将到期', EXPIRED: '已过期', RENEWING: '续期中', ARCHIVED: '已归档', LONG_TERM: '长期有效' })[state.display] || state.display; break
        case 'ownerUserName': v = c.owner_name || ''; break
        case 'ownerDeptName': v = c.owner_dept_name || ''; break
        case 'custodianUserName': v = c.custodian_name || ''; break
        case 'accountOwnerUserName': v = c.account_owner_name || ''; break
        case 'daysLeftText': {
          const d = daysLeft(c.expiry_date, today)
          v = d === null ? '' : (d < 0 ? `已过期 ${Math.abs(d)} 天` : `${d} 天`)
          break
        }
        case 'isLongTermText': v = c.is_long_term ? '是' : '否'; break
        case 'cost': v = c.cost_cents === null || c.cost_cents === undefined ? '' : (Number(c.cost_cents) / 100).toFixed(2); break
        case 'tagsText': { try { v = (JSON.parse(c.tags || '[]') || []).join('；') } catch { v = '' } break }
        case 'secretText': v = MASKED; break
        case 'filesText': v = files.map((f) => f.file_name).join('；'); break
        case 'continuingEducationRequired': case 'autoRenewal': case 'mfaEnabled':
          v = c[EXPORT_DB_KEY(col.key)] ? '是' : '否'; break
        default: v = c[EXPORT_DB_KEY(col.key)] ?? ''
      }
      // 统一脱敏：L2 字段与密码/PIN 永不导出明文
      if (col.key === 'secretText' || col.key === 'pinPasswordHint' || col.key === 'privateKeyLocation') v = MASKED
      else v = maskByField(col.key, v)
      out[col.label] = v
    }
    return out
  })
  if (!query.preview) {
    audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'EXPORT', targetType: 'CREDENTIAL',
      detail: { count: rows.length, filter: query.filterDesc || '当前数据范围', ids: query.ids || null } })
  }
  return { rows: query.preview ? rows.slice(0, 50) : rows, count: rows.length }
}

export function buildExportWorkbook(rows) {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('凭证')
  if (rows.length) ws.columns = Object.keys(rows[0]).map((k) => ({ header: k, key: k, width: 18 }))
  for (const r of rows) ws.addRow(r)
  return wb
}
