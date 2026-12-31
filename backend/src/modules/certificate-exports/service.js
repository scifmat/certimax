// 证照导出业务：项目/草稿、范围与可见性、同源水印预览、同步串行生成、纯图 PDF、人员中间层打包。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import archiver from 'archiver'
import { getDb, nowISO, audit } from '../../db/index.js'
import { config } from '../../config/index.js'
import { Err } from '../../utils/response.js'
import { sha256 } from '../../utils/crypto.js'
import { credentialScope, deptTreeIds } from '../../middleware/scope.js'
import { credentialState } from '../credentials/state.js'
import { CATEGORY_LABEL, SUBCATEGORY_LABEL } from '../credentials/constants.js'
import { daysLeft, todayLocal } from '../credentials/date.js'
import {
  EXPORT_CATEGORIES, EXPORT_LIMITS, CATEGORY_DIR,
  normalizeWatermarkConfig, normalizeStoredWatermarkConfig, resolveWatermarkText
} from './constants.js'
import {
  ensureChineseFont, watermarkImageBuffer, openPdfDocument, renderPdfPagePng,
  closePdfDocument, composePureImagePdf, toWatermarkBusinessError
} from './watermark.js'

const generatingLocks = new Set()
const CONFIRMED_IDS_KEY = '__expiredConfirmedIds'

function parseConfigJson(s) {
  try { const v = JSON.parse(s || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {} } catch { return {} }
}

function normalizeIdList(ids) {
  return [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter(Number.isInteger))].sort((a, b) => a - b)
}

/** 兼容旧布尔 expired_confirmed=1：视为当时已选过期项均已确认 */
function extractConfirmedIds(row) {
  if (!row) return []
  const raw = parseConfigJson(row.watermark_config_json)
  if (Array.isArray(raw[CONFIRMED_IDS_KEY])) return normalizeIdList(raw[CONFIRMED_IDS_KEY])
  if (row.expired_confirmed === 1 || row.expired_confirmed === true) {
    try {
      const items = getDb().prepare(`SELECT i.credential_id, c.expiry_date, c.is_long_term
        FROM certificate_export_items i JOIN credentials c ON c.id = i.credential_id WHERE i.project_id = ?`).all(row.id)
      return normalizeIdList(items.filter(it => expiredTagOf(it, { enabled: true, appendExpired: true })).map(it => it.credential_id))
    } catch { return [] }
  }
  return []
}

function writeConfigJson(watermark, confirmedIds) {
  return JSON.stringify({ ...watermark, [CONFIRMED_IDS_KEY]: normalizeIdList(confirmedIds) })
}

function mergeConfirmedIds(currentIds, body, selectedItems, renderConfig) {
  if (Array.isArray(body.expiredConfirmedIds)) return normalizeIdList(body.expiredConfirmedIds)
  if (body.expiredConfirmed === true) {
    const expiredIds = (selectedItems || []).filter(it => expiredTagOf(it.row, renderConfig)).map(it => it.credentialId)
    return normalizeIdList([...(currentIds || []), ...expiredIds])
  }
  if (body.expiredConfirmed === false) return []
  return normalizeIdList(currentIds || [])
}

function isSysAdmin(db, user) {
  if (user.is_super_admin === 1 || user.is_super_admin === true) return true
  const role = db.prepare('SELECT code FROM roles WHERE id = ?').get(user.role_id)
  return role?.code === 'SYS_ADMIN'
}

export function sanitizeName(value, max = 80) {
  return String(value || '').replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g, '_')
    .replace(/\s+/g, ' ').trim().slice(0, max) || '未命名'
}

function csvCell(v) {
  const s = String(v ?? '')
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function outputAbsPath(rel) {
  if (!rel) return null
  const abs = path.resolve(config.exportsDir, rel)
  const root = path.resolve(config.exportsDir) + path.sep
  if (!abs.startsWith(root)) throw Err.forbidden('输出路径非法')
  return abs
}

function uploadAbsPath(rel) {
  const abs = path.resolve(config.uploadsDir, rel)
  const root = path.resolve(config.uploadsDir) + path.sep
  if (!abs.startsWith(root)) throw Err.forbidden('附件路径非法')
  return abs
}

export function projectView(row) {
  if (!row) return null
  const abs = outputAbsPath(row.output_path)
  const outputExists = !!abs && fs.existsSync(abs)
  let watermark = {}
  try { watermark = normalizeStoredWatermarkConfig(parseConfigJson(row.watermark_config_json)) } catch { watermark = normalizeStoredWatermarkConfig() }
  let warnings = []
  try { warnings = JSON.parse(row.warning_json || '[]') } catch { warnings = [] }
  const expiredConfirmedIds = extractConfirmedIds(row)
  return {
    id: row.id, name: row.name, purpose: row.purpose, status: row.status,
    watermarkConfig: watermark, expiredConfirmed: expiredConfirmedIds.length > 0, expiredConfirmedIds,
    outputName: row.output_name, fileSize: row.file_size, itemCount: row.item_count,
    warnings, errorMessage: row.error_message,
    createdBy: row.created_by, createdByName: row.created_by_name || '',
    createdAt: row.created_at, updatedAt: row.updated_at,
    generatedAt: row.generated_at, expiresAt: row.expires_at,
    outputExists,
    needsRegenerate: row.status === 'COMPLETED' && (!row.output_path || !outputExists)
  }
}

function assertProjectAccess(user, id) {
  const db = getDb()
  const row = db.prepare(`SELECT p.*, u.name AS created_by_name FROM certificate_export_projects p
    LEFT JOIN users u ON u.id = p.created_by WHERE p.id = ?`).get(id)
  if (!row) throw Err.notFound('导出项目不存在或不在可见范围内')
  if (row.created_by !== user.id && !isSysAdmin(db, user)) {
    throw Err.notFound('导出项目不存在或不在可见范围内')
  }
  return row
}

export function listProjects(user) {
  const db = getDb()
  const rows = isSysAdmin(db, user)
    ? db.prepare(`SELECT p.*, u.name AS created_by_name FROM certificate_export_projects p
        LEFT JOIN users u ON u.id = p.created_by ORDER BY p.id DESC`).all()
    : db.prepare(`SELECT p.*, u.name AS created_by_name FROM certificate_export_projects p
        LEFT JOIN users u ON u.id = p.created_by WHERE p.created_by = ? ORDER BY p.id DESC`).all(user.id)
  return rows.map(projectView)
}

export function getProject(user, id) {
  const row = assertProjectAccess(user, id)
  const items = getDb().prepare(`SELECT i.*, c.name AS credential_name, c.category, c.subcategory,
      c.expiry_date, c.is_long_term, c.holder_name, c.owner_user_id,
      f.file_name, f.file_type, f.file_size
    FROM certificate_export_items i
    JOIN credentials c ON c.id = i.credential_id
    JOIN credential_files f ON f.id = i.file_id
    WHERE i.project_id = ? ORDER BY i.sort_order, i.id`).all(id)
  return { ...projectView(row), items }
}

function personGroupOf(cred) {
  const name = String(cred.holder_name || cred.owner_name || cred.owner_account || '').trim()
  const groupName = sanitizeName(name || `人员${cred.owner_user_id || cred.id}`, 40)
  let uniqueId
  if (cred.owner_user_id) uniqueId = `U${cred.owner_user_id}`
  else if (cred.owner_employee_no) uniqueId = `E${sanitizeName(cred.owner_employee_no, 30)}`
  else {
    const digest = crypto.createHash('sha256')
      .update(`${groupName}|${cred.id}|${cred.owner_dept_id}|${cred.certificate_number || ''}`).digest('hex').slice(0, 10)
    uniqueId = `${groupName}-${digest}`
  }
  return { personGroupName: groupName, personUniqueId: sanitizeName(uniqueId, 60) }
}

export function getCandidates(user, query = {}) {
  const db = getDb()
  const { clause, params } = credentialScope(user, 'c')
  const where = ["c.lifecycle = 'ACTIVE'", "c.category IN ('QUALIFICATION','PERSONAL')"]
  const args = []
  if (clause) { where.push(`(${clause})`); args.push(...params) }
  if (query.category && EXPORT_CATEGORIES.includes(query.category)) { where.push('c.category = ?'); args.push(query.category) }
  if (query.deptId) {
    const ids = deptTreeIds(Number(query.deptId))
    where.push(`c.owner_dept_id IN (${ids.map(() => '?').join(',')})`)
    args.push(...ids)
  }
  if (query.personId) { where.push('c.owner_user_id = ?'); args.push(Number(query.personId)) }
  if (query.keyword) {
    const kw = `%${String(query.keyword).slice(0, 50)}%`
    where.push('(c.name LIKE ? OR c.holder_name LIKE ? OR c.certificate_number LIKE ? OR EXISTS (SELECT 1 FROM users ku WHERE ku.id = c.owner_user_id AND ku.name LIKE ?))')
    args.push(kw, kw, kw, kw)
  }
  const rows = db.prepare(`SELECT c.*, u.name AS owner_name, u.login_account AS owner_account,
      u.employee_no AS owner_employee_no
    FROM credentials c LEFT JOIN users u ON u.id = c.owner_user_id
    WHERE ${where.join(' AND ')}`).all(...args)
  const items = rows.map((c) => {
    const state = credentialState(c)
    const files = db.prepare(`SELECT id, file_name, file_type, file_size FROM credential_files
      WHERE credential_id = ? AND deleted_at IS NULL ORDER BY created_at ASC, id ASC`).all(c.id)
    const group = c.category === 'PERSONAL' ? personGroupOf(c) : { personGroupName: '', personUniqueId: '' }
    return {
      id: c.id, name: c.name, category: c.category, subcategory: c.subcategory,
      ownerUserId: c.owner_user_id, ownerName: c.owner_name || '',
      holderName: c.holder_name || '', ...group,
      expiryState: state.expiryState, expiryDate: c.expiry_date, isLongTerm: !!c.is_long_term,
      expired: state.expiryState === 'EXPIRED', expiring: state.expiryState === 'EXPIRING',
      noAttachment: files.length === 0, attachments: files
    }
  })
  // 过期/即将到期置顶；同类按到期日升序
  const rank = (x) => x.expired ? 0 : x.expiring ? 1 : 2
  items.sort((a, b) => rank(a) - rank(b) || String(a.expiryDate || '9999').localeCompare(String(b.expiryDate || '9999')) || a.id - b.id)
  return { items, total: items.length }
}

function validateSelection(user, rawItems) {
  if (!Array.isArray(rawItems)) throw Err.validation('已选证照格式错误')
  const db = getDb()
  const { clause, params } = credentialScope(user, 'c')
  const out = []
  const seen = new Set()
  for (let i = 0; i < rawItems.length; i++) {
    const it = rawItems[i] || {}
    const credentialId = Number(it.credentialId)
    const fileId = Number(it.fileId)
    if (!credentialId || !fileId) throw Err.validation('已选证照缺少凭证或附件标识')
    const key = `${credentialId}:${fileId}`
    if (seen.has(key)) continue
    seen.add(key)
    const row = db.prepare(`SELECT c.*, u.name AS owner_name, u.login_account AS owner_account, u.employee_no AS owner_employee_no,
        f.id AS fid, f.file_name, f.file_type, f.file_size, f.file_path
      FROM credential_files f JOIN credentials c ON c.id = f.credential_id
      LEFT JOIN users u ON u.id = c.owner_user_id
      WHERE f.id = ? AND f.credential_id = ? AND f.deleted_at IS NULL AND c.lifecycle = 'ACTIVE'
        AND c.category IN ('QUALIFICATION','PERSONAL')${clause ? ` AND ${clause}` : ''}`)
      .get(fileId, credentialId, ...params)
    if (!row) throw Err.notFound('选中的凭证或附件不存在、已删除或不在数据范围内')
    const group = row.category === 'PERSONAL' ? personGroupOf(row) : { personGroupName: '', personUniqueId: '' }
    out.push({
      credentialId, fileId, sortOrder: Number.isInteger(it.sortOrder) ? it.sortOrder : i,
      personGroupName: group.personGroupName, personUniqueId: group.personUniqueId,
      row
    })
  }
  return out
}

function saveItems(db, projectId, items) {
  db.prepare('DELETE FROM certificate_export_items WHERE project_id = ?').run(projectId)
  const ins = db.prepare(`INSERT INTO certificate_export_items
    (project_id, credential_id, file_id, sort_order, person_group_name, person_unique_id, output_name, status, error_message, created_at)
    VALUES (?, ?, ?, ?, ?, ?, NULL, 'PENDING', '', ?)`)
  const now = nowISO()
  for (const it of items) {
    ins.run(projectId, it.credentialId, it.fileId, it.sortOrder, it.personGroupName, it.personUniqueId, now)
  }
}

export function createProject(user, body = {}) {
  const db = getDb()
  const name = String(body.name || '').trim().slice(0, 100)
  const purpose = String(body.purpose || '').trim().slice(0, 500)
  const watermark = normalizeWatermarkConfig(body.watermarkConfig)
  const items = validateSelection(user, body.items || [])
  const renderConfig = { ...watermark, text: resolveWatermarkText(watermark, watermarkContext(user, { name, purpose })) }
  const confirmedIds = mergeConfirmedIds([], body, items, renderConfig)
  const expiredConfirmed = confirmedIds.length ? 1 : 0
  const now = nowISO()
  const info = db.prepare(`INSERT INTO certificate_export_projects
    (name, purpose, status, watermark_config_json, expired_confirmed, item_count, created_by, created_at, updated_by, updated_at)
    VALUES (?, ?, 'DRAFT', ?, ?, ?, ?, ?, ?, ?)`)
    .run(name, purpose, writeConfigJson(watermark, confirmedIds), expiredConfirmed, items.length, user.id, now, user.id, now)
  const projectId = Number(info.lastInsertRowid)
  saveItems(db, projectId, items)
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'CERT_EXPORT_CREATE',
    targetType: 'CERTIFICATE_EXPORT', targetId: projectId,
    detail: { name, purpose, itemCount: items.length }, ip: body.ip || '', userAgent: body.userAgent || '' })
  return getProject(user, projectId)
}

export function updateDraft(user, id, body = {}) {
  const db = getDb()
  const row = assertProjectAccess(user, id)
  if (row.status !== 'DRAFT' && row.status !== 'FAILED') throw Err.conflict('仅草稿或失败项目可编辑')
  const name = body.name === undefined ? row.name : String(body.name || '').trim().slice(0, 100)
  const purpose = body.purpose === undefined ? row.purpose : String(body.purpose || '').trim().slice(0, 500)
  const existingWm = parseConfigJson(row.watermark_config_json)
  const watermark = body.watermarkConfig ? normalizeWatermarkConfig(body.watermarkConfig) : normalizeStoredWatermarkConfig(existingWm)
  const items = body.items === undefined ? null : validateSelection(user, body.items)
  const renderConfig = { ...watermark, text: resolveWatermarkText(watermark, watermarkContext(user, { name, purpose })) }
  // 旧布尔 expiredConfirmed=true 未传 items 时，按项目现有过期项兼容确认
  const effectiveItems = items || db.prepare(`SELECT i.credential_id, c.expiry_date, c.is_long_term
    FROM certificate_export_items i JOIN credentials c ON c.id = i.credential_id WHERE i.project_id = ?`).all(id)
    .map((x) => ({ credentialId: x.credential_id, row: x }))
  const confirmedIds = mergeConfirmedIds(extractConfirmedIds(row), body, effectiveItems, renderConfig)
  const expiredConfirmed = confirmedIds.length ? 1 : 0
  db.prepare(`UPDATE certificate_export_projects SET name=?, purpose=?, watermark_config_json=?, expired_confirmed=?,
    item_count=?, updated_by=?, updated_at=? WHERE id=?`)
    .run(name, purpose, writeConfigJson(watermark, confirmedIds), expiredConfirmed, items ? items.length : row.item_count, user.id, nowISO(), id)
  if (items) saveItems(db, id, items)
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'CERT_EXPORT_DRAFT_SAVE',
    targetType: 'CERTIFICATE_EXPORT', targetId: id, detail: { name, itemCount: items ? items.length : row.item_count },
    ip: body.ip || '', userAgent: body.userAgent || '' })
  return getProject(user, id)
}

function getAttachmentForPreview(user, fileId) {
  const db = getDb()
  const { clause, params } = credentialScope(user, 'c')
  const row = db.prepare(`SELECT f.*, c.category, c.expiry_date, c.is_long_term, c.lifecycle
    FROM credential_files f JOIN credentials c ON c.id = f.credential_id
    WHERE f.id = ? AND f.deleted_at IS NULL AND c.lifecycle = 'ACTIVE'
      AND c.category IN ('QUALIFICATION','PERSONAL')${clause ? ` AND ${clause}` : ''}`)
    .get(fileId, ...params)
  if (!row) throw Err.notFound('附件不存在、已删除或不在数据范围内')
  return row
}

export function expiredTagOf(credRow, config) {
  if (config.enabled === false || !config.appendExpired) return ''
  // 与 credentialState / daysLeft 同源：按 Asia/Shanghai 自然日判断，到期当天为 0 天不算过期
  const days = credRow.expiry_date ? daysLeft(credRow.expiry_date, todayLocal()) : null
  if (credRow.is_long_term || days === null || days >= 0) return ''
  return '【已过期】'
}

function watermarkContext(user, project = {}) {
  return {
    projectName: project.name || '',
    purpose: project.purpose || '',
    operatorName: user.name || user.login_account || '',
    date: nowISO().slice(0, 10)
  }
}

function effectiveWatermark(config, context) {
  return { ...config, text: resolveWatermarkText(config, context) }
}

async function renderPreviewBuffer(abs, fileType, page, config, expiredText) {
  let buf
  try { buf = fs.readFileSync(abs) } catch { throw Err.notFound('附件文件不存在或无法读取') }
  try {
    if (fileType === 'pdf') {
      const handle = await openPdfDocument(buf)
      try {
        if (page > handle.doc.numPages) throw Err.validation(`页码超出范围（共 ${handle.doc.numPages} 页）`)
        const { png } = await renderPdfPagePng(handle.doc, page, config, expiredText)
        return { png, numPages: handle.doc.numPages }
      } finally { await closePdfDocument(handle) }
    }
    if (page !== 1) throw Err.validation('图片仅支持第 1 页预览')
    const { png } = await watermarkImageBuffer(buf, config, expiredText)
    return { png, numPages: 1 }
  } catch (e) {
    throw toWatermarkBusinessError(e, '水印预览')
  }
}

export async function previewTemporary(user, body = {}) {
  const fileId = Number(body.fileId)
  if (!Number.isInteger(fileId) || fileId <= 0) throw Err.validation('附件标识无效')
  const file = getAttachmentForPreview(user, fileId)
  const watermark = normalizeWatermarkConfig(body.watermarkConfig)
  const config = effectiveWatermark(watermark, watermarkContext(user, { name: body.projectName, purpose: body.purpose }))
  const expired = expiredTagOf(file, config)
  const abs = uploadAbsPath(file.file_path)
  if (!fs.existsSync(abs)) throw Err.notFound('附件文件不存在')
  const page = Math.max(1, Number(body.page) || 1)
  return renderPreviewBuffer(abs, file.file_type, page, config, expired)
}

export async function previewSaved(user, projectId, itemId, page = 1, overrideWatermarkConfig = null) {
  assertProjectAccess(user, projectId)
  const db = getDb()
  const item = db.prepare(`SELECT i.*, f.file_path, f.file_type FROM certificate_export_items i
    JOIN credential_files f ON f.id = i.file_id
    WHERE i.id = ? AND i.project_id = ? AND f.deleted_at IS NULL`).get(itemId, projectId)
  if (!item) throw Err.notFound('预览项不存在')
  const file = getAttachmentForPreview(user, item.file_id)
  const project = db.prepare('SELECT name, purpose, watermark_config_json, expired_confirmed FROM certificate_export_projects WHERE id=?').get(projectId)
  const raw = (() => { try { return JSON.parse(project.watermark_config_json || '{}') } catch { return {} } })()
  const watermark = overrideWatermarkConfig ? normalizeWatermarkConfig(overrideWatermarkConfig) : normalizeStoredWatermarkConfig(raw)
  const config = effectiveWatermark(watermark, watermarkContext(user, project))
  const expired = expiredTagOf(file, config)
  const abs = uploadAbsPath(file.file_path || item.file_path)
  if (!fs.existsSync(abs)) throw Err.notFound('附件文件不存在')
  const p = Math.max(1, Number(page) || 1)
  return renderPreviewBuffer(abs, file.file_type, p, config, expired)
}

function zipDirectory(srcDir, outFile) {
  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(outFile)
    const archive = archiver('zip', { zlib: { level: 6 } })
    output.on('close', () => resolve(archive.pointer()))
    archive.on('error', reject)
    archive.pipe(output)
    archive.directory(srcDir, false)
    archive.finalize()
  })
}

/** 单份 PDF 的页缓冲完全局部化；异常时 finally 清空，绝不污染下一份 PDF */
export async function renderPdfPages(doc, config, expiredText = '', renderPage = renderPdfPagePng) {
  const pages = []
  try {
    for (let p = 1; p <= doc.numPages; p++) pages.push(await renderPage(doc, p, config, expiredText))
    return [...pages]
  } finally {
    pages.length = 0
  }
}

export async function generateProject(user, id, { regenerate = false } = {}) {
  const db = getDb()
  const row = assertProjectAccess(user, id)
  if (generatingLocks.size >= 1 || db.prepare("SELECT 1 FROM certificate_export_projects WHERE status='GENERATING' LIMIT 1").get()) {
    throw Err.conflict('已有证照导出任务正在生成中，请稍后重试')
  }
  const lockKey = `generate:${id}`
  generatingLocks.add(lockKey)
  const tempDir = path.join(config.tempDir, `export-${crypto.randomUUID()}`)
  const outDir = path.join(config.exportsDir, String(id))
  let outFile = null
  try {
    db.prepare("UPDATE certificate_export_projects SET status='GENERATING', error_message=NULL, updated_by=?, updated_at=? WHERE id=?")
      .run(user.id, nowISO(), id)
    const project = assertProjectAccess(user, id)
    const name = String(project.name || '').trim()
    const purpose = String(project.purpose || '').trim()
    if (!name) throw Err.validation('生成前请填写项目名称')
    if (!purpose) throw Err.validation('生成前请填写项目用途')
    const configWatermark = normalizeStoredWatermarkConfig(parseConfigJson(project.watermark_config_json))
    const resolvedWatermarkText = resolveWatermarkText(configWatermark, watermarkContext(user, project))
    const renderConfig = { ...configWatermark, text: resolvedWatermarkText }
    ensureChineseFont()

    const items = db.prepare(`SELECT i.*, c.name AS credential_name, c.category, c.subcategory, c.expiry_date, c.is_long_term,
        c.holder_name, f.file_name, f.file_type, f.file_size, f.file_path, f.sha256 AS source_sha256
      FROM certificate_export_items i
      JOIN credentials c ON c.id = i.credential_id
      JOIN credential_files f ON f.id = i.file_id
      WHERE i.project_id = ? AND f.deleted_at IS NULL ORDER BY i.sort_order, i.id`).all(id)
    if (!items.length) throw Err.validation('请至少选择一个有效附件')

    // 严格数据范围校验 + 上限校验
    const { clause, params } = credentialScope(user, 'c')
    const credentialIds = new Set()
    let totalBytes = 0, totalPdfPages = 0
    const expanded = []
    for (const it of items) {
      const scopeClause = clause ? ` AND ${clause}` : ''
      const ok = db.prepare(`SELECT 1 FROM credentials c JOIN credential_files f ON f.credential_id=c.id
        WHERE c.id=? AND f.id=? AND f.deleted_at IS NULL AND c.lifecycle='ACTIVE'
          AND c.category IN ('QUALIFICATION','PERSONAL')${scopeClause}`).get(it.credential_id, it.file_id, ...params)
      if (!ok) throw Err.notFound('选中的凭证或附件不在数据范围内或已删除')
      credentialIds.add(it.credential_id)
      totalBytes += Number(it.file_size || 0)
      const srcAbs = uploadAbsPath(it.file_path)
      if (!fs.existsSync(srcAbs)) throw Err.validation(`附件文件缺失：${it.file_name}`)
      const pageCount = it.file_type === 'pdf'
        ? (() => { /* 延迟在打开 PDF 时精确计数 */ return 0 })()
        : 1
      expanded.push({ ...it, srcAbs, pageCount })
    }
    if (credentialIds.size > EXPORT_LIMITS.MAX_CREDENTIALS) throw Err.validation(`单次最多导出 ${EXPORT_LIMITS.MAX_CREDENTIALS} 个凭证，请拆分项目`)
    if (items.length > EXPORT_LIMITS.MAX_FILES) throw Err.validation(`单次最多导出 ${EXPORT_LIMITS.MAX_FILES} 个附件，请拆分项目`)
    if (totalBytes > EXPORT_LIMITS.MAX_TOTAL_BYTES) throw Err.validation('源文件总大小超过 200MB 上限，请拆分项目')

    const expiringItems = items.filter((it) => expiredTagOf(it, renderConfig))
    const confirmedIds = extractConfirmedIds(project)
    const unconfirmed = expiringItems.filter((it) => !confirmedIds.includes(it.credential_id))
    if (unconfirmed.length) {
      throw Err.validation('已选凭证包含尚未确认的已过期证照，请先逐张确认已知悉并标注「已过期」后再生成')
    }

    fs.mkdirSync(tempDir, { recursive: true })
    const warnings = []
    if (expiringItems.length) warnings.push({ type: 'EXPIRED', count: expiringItems.length, message: `${expiringItems.length} 个已过期证照已追加【已过期】标注` })
    const manifestRows = []
    const usedPaths = new Set()
    const usedStems = new Set()

    for (let i = 0; i < expanded.length; i++) {
      const it = expanded[i]
      const expiredTag = expiredTagOf(it, renderConfig)
      const baseDir = CATEGORY_DIR[it.category] || CATEGORY_DIR.QUALIFICATION
      const dirs = [baseDir]
      if (it.category === 'PERSONAL') {
        dirs.push(`${sanitizeName(it.person_group_name || personGroupOf(it).personGroupName, 40)}_${sanitizeName(it.person_unique_id || personGroupOf(it).personUniqueId, 60)}`)
      }
      dirs.push(`${it.credential_id}_${sanitizeName(it.credential_name, 60)}`)
      const dirKey = dirs.join('/')
      const baseStem = sanitizeName(it.file_name.replace(/\.[^.]+$/, ''), 60)
      const stem = `${String(i + 1).padStart(2, '0')}_${baseStem}`
      const ext = it.file_type === 'pdf' ? 'pdf' : 'png'
      // 同一目录内按清洗后的原始文件名判重（忽略序号前缀），避免 01_同名.png / 02_同名.png 覆盖歧义
      const nameKey = `${dirKey}/${baseStem}.${ext}`
      let finalStem = stem
      let seq = 2
      if (usedStems.has(nameKey)) {
        finalStem = `${stem}_2`
        seq = 3
      }
      while (usedPaths.has(`${dirKey}/${finalStem}.${ext}`)) {
        finalStem = `${stem}_${seq}`
        seq++
      }
      usedStems.add(nameKey)
      const rel = `${dirKey}/${finalStem}.${ext}`
      usedPaths.add(rel)
      const dest = path.join(tempDir, rel)
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      const srcBuf = fs.readFileSync(it.srcAbs)
      let outputSha = ''
      let pageCount = 1
      let status = 'DONE'
      let error = ''
      try {
        if (it.file_type === 'pdf') {
          const handle = await openPdfDocument(srcBuf)
          try {
            pageCount = handle.doc.numPages
            if (totalPdfPages + pageCount > EXPORT_LIMITS.MAX_PDF_PAGES) {
              throw Err.validation(`PDF 总页数超过 ${EXPORT_LIMITS.MAX_PDF_PAGES} 页上限，请拆分项目`)
            }
            const itemPages = await renderPdfPages(handle.doc, renderConfig, expiredTag)
            totalPdfPages += itemPages.length
            const pdfBytes = await composePureImagePdf(itemPages)
            fs.writeFileSync(dest, pdfBytes)
            outputSha = sha256(pdfBytes)
          } finally { await closePdfDocument(handle) }
        } else {
          const { png } = await watermarkImageBuffer(srcBuf, renderConfig, expiredTag)
          fs.writeFileSync(dest, png)
          outputSha = sha256(png)
        }
      } catch (e) {
        const business = toWatermarkBusinessError(e, `${it.file_name} 水印生成`)
        status = 'FAILED'
        error = business.message || '水印渲染失败'
        warnings.push({ type: 'ITEM_FAILED', credentialId: it.credential_id, fileName: it.file_name, message: error })
        if (fs.existsSync(dest)) { try { fs.unlinkSync(dest) } catch {} }
      }
      db.prepare(`UPDATE certificate_export_items SET output_name=?, status=?, error_message=?,
        person_group_name=?, person_unique_id=? WHERE id=?`)
        .run(status === 'DONE' ? rel : null, status, error, it.person_group_name, it.person_unique_id, it.id)
      manifestRows.push({
        credentialId: it.credential_id, credentialName: it.credential_name,
        category: it.category, subcategory: it.subcategory,
        personGroup: it.person_group_name || '', personUniqueId: it.person_unique_id || '',
        status: expiredTag ? '已过期' : (it.is_long_term ? '长期有效' : '正常'),
        expiryDate: it.expiry_date || '', expiredMark: expiredTag ? '已过期' : '',
        fileId: it.file_id, fileName: it.file_name, outputPath: status === 'DONE' ? rel : '',
        sha256: outputSha, watermarkText: resolvedWatermarkText + (expiredTag ? ' ' + expiredTag : ''),
        result: error || 'SUCCESS', pageCount
      })
    }
    const successCount = manifestRows.filter((r) => r.result === 'SUCCESS').length
    if (!successCount) throw Err.validation(warnings[0]?.message || '所有附件均渲染失败')

    // 分类列输出中文标签（与界面一致），末尾追加「分类码」保留机器可读值；前 15 列与既有列序保持兼容
    const csvHeader = ['凭证ID', '凭证名称', '一级分类', '二级分类', '人员分组', '人员唯一标识',
      '状态', '到期日', '过期标记', '附件ID', '原附件名', '输出相对路径', 'sha256', '水印摘要', '生成结果', '分类码']
    const csvLines = [csvHeader.join(',')].concat(manifestRows.map((r) => [
      r.credentialId, r.credentialName,
      CATEGORY_LABEL[r.category] || r.category, SUBCATEGORY_LABEL[r.subcategory] || r.subcategory,
      r.personGroup, r.personUniqueId,
      r.status, r.expiryDate, r.expiredMark, r.fileId, r.fileName, r.outputPath, r.sha256, r.watermarkText, r.result,
      `${r.category}/${r.subcategory}`
    ].map(csvCell).join(',')))
    fs.writeFileSync(path.join(tempDir, '00_导出清单.csv'), '\uFEFF' + csvLines.join('\r\n') + '\r\n')
    const readme = [
      `项目名称：${name}`, `项目用途：${purpose}`,
      `生成时间：${nowISO().slice(0, 19).replace('T', ' ')}`, `操作人：${user.name || user.login_account}`,
      `水印文案：${resolvedWatermarkText || '无水印'}`,
      `水印参数：透明度 ${configWatermark.alpha} / 角度 ${configWatermark.angle}° / 密度 ${configWatermark.spacing}px / 字号 ${configWatermark.fontSize}px / 整体缩放 ${configWatermark.scale} / 颜色 ${configWatermark.color}`,
      '',
      '【防篡改说明】图片为带水印 PNG，PDF 为每页水印后位图合成的多页纯图 PDF，无矢量文本层，可提高水印移除与替换成本；但纯图水印不替代加密签名或数字证书，不作为具备法律抗抵赖能力的证明。',
      '',
      '【目录规则】01_资质证照/<凭证ID>_<清洗后凭证名>/<输出文件>；员工个人证书增加人员中间层：',
      '02_员工个人证书/<人员分组名>_<人员唯一标识>/<凭证ID>_<清洗后凭证名>/<输出文件>；',
      '人员分组优先持证人姓名，回退归属人姓名/登录账号；唯一标识优先用户 ID 或工号，无关联用户使用姓名+外部标识/hash，禁止仅按姓名合并。',
      '',
      `过期证照数：${expiringItems.length}（已追加【已过期】水印与清单标注）`,
      ...warnings.filter((w) => w.type === 'ITEM_FAILED').map((w) => `失败明细：凭证 #${w.credentialId} ${w.fileName} — ${w.message}`)
    ].join('\r\n')
    fs.writeFileSync(path.join(tempDir, 'README.txt'), readme)

    fs.mkdirSync(outDir, { recursive: true })
    const stamp = nowISO().replace(/[:.]/g, '-')
    const outName = `${sanitizeName(name, 40)}_${stamp}.zip`
    outFile = path.join(outDir, outName)
    const size = await zipDirectory(tempDir, outFile)
    const relOut = `${id}/${outName}`
    const expiresAt = new Date(Date.now() + EXPORT_LIMITS.RETENTION_DAYS * 86400000).toISOString()
    db.prepare(`UPDATE certificate_export_projects SET status='COMPLETED', output_path=?, output_name=?,
      file_size=?, item_count=?, warning_json=?, error_message=NULL, generated_at=?, expires_at=?,
      updated_by=?, updated_at=? WHERE id=?`)
      .run(relOut, outName, size, successCount, JSON.stringify(warnings), nowISO(), expiresAt, user.id, nowISO(), id)
    audit({ actorUserId: user.id, actorAccount: user.login_account,
      action: regenerate ? 'CERT_EXPORT_REGENERATE' : 'CERT_EXPORT_GENERATE',
      targetType: 'CERTIFICATE_EXPORT', targetId: id,
      detail: { name, outputName: outName, size, itemCount: successCount, expiredCount: expiringItems.length },
      ip: user.ip || '', userAgent: user.userAgent || '' })
    return getProject(user, id)
  } catch (e) {
    try {
      db.prepare("UPDATE certificate_export_projects SET status='FAILED', error_message=?, updated_by=?, updated_at=? WHERE id=?")
        .run(String(e.message || e).slice(0, 500), user.id, nowISO(), id)
    } catch { /* 忽略状态写入失败 */ }
    if (outFile && fs.existsSync(outFile)) { try { fs.unlinkSync(outFile) } catch {} }
    throw e && typeof e.status === 'number' ? e : toWatermarkBusinessError(e, '证照导出生成')
  } finally {
    generatingLocks.delete(lockKey)
    try { fs.rmSync(tempDir, { recursive: true, force: true }) } catch {}
  }
}

export function getDownloadFile(user, id) {
  const row = assertProjectAccess(user, id)
  if (row.status !== 'COMPLETED' || !row.output_path) {
    throw Err.notFound('输出包不存在或需重新生成')
  }
  const abs = outputAbsPath(row.output_path)
  if (!abs || !fs.existsSync(abs)) {
    throw Err.notFound('输出包文件缺失，请点击「重新生成」')
  }
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'CERT_EXPORT_DOWNLOAD',
    targetType: 'CERTIFICATE_EXPORT', targetId: id, detail: { outputName: row.output_name } })
  return { abs, fileName: row.output_name || `export-${id}.zip` }
}

export function deleteProject(user, id) {
  const row = assertProjectAccess(user, id)
  const abs = outputAbsPath(row.output_path)
  if (abs && fs.existsSync(abs)) { try { fs.unlinkSync(abs) } catch {} }
  const db = getDb()
  db.prepare('DELETE FROM certificate_export_items WHERE project_id = ?').run(id)
  db.prepare('DELETE FROM certificate_export_projects WHERE id = ?').run(id)
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'CERT_EXPORT_DELETE',
    targetType: 'CERTIFICATE_EXPORT', targetId: id, detail: { name: row.name } })
  return { id }
}

/** 每日清理：仅清理过期 COMPLETED 输出包与项目记录，不误删 DRAFT/FAILED，不删审计 */
export function cleanupExpiredExports() {
  const db = getDb()
  const rows = db.prepare("SELECT id, output_path FROM certificate_export_projects WHERE status='COMPLETED' AND expires_at IS NOT NULL AND expires_at < ?").all(nowISO())
  let deletedFiles = 0
  for (const r of rows) {
    const abs = outputAbsPath(r.output_path)
    if (abs && fs.existsSync(abs)) {
      try { fs.unlinkSync(abs); deletedFiles++ } catch { /* 忽略单文件删除失败 */ }
    }
    db.prepare('DELETE FROM certificate_export_items WHERE project_id = ?').run(r.id)
    db.prepare('DELETE FROM certificate_export_projects WHERE id = ?').run(r.id)
  }
  return { deletedProjects: rows.length, deletedFiles }
}
