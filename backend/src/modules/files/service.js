// 附件业务：上传(类型/大小/数量/文件头双校验)、先落盘后写库、列表、预览、下载、软删除。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { getDb, nowISO, audit, configNumber, configValue } from '../../db/index.js'
import { config } from '../../config/index.js'
import { Err } from '../../utils/response.js'
import { credentialScope } from '../../middleware/scope.js'
import { sha256 } from '../../utils/crypto.js'
import { fixOriginalName } from '../../utils/filename.js'
import { assertParseablePdf } from './validate.js'

const MAX_FILES = 20

// 文件头检测（file-type 19.x 为 ESM，动态 import）
async function detectType(buffer) {
  const { fileTypeFromBuffer } = await import('file-type')
  const ft = await fileTypeFromBuffer(buffer)
  return ft ? ft.mime : null
}

const MIME_TO_EXT = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }
const EXT_TO_MIME = { pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png' }

// 校验目标凭证存在且在数据范围内
function assertCredential(user, id) {
  const { clause, params } = credentialScope(user)
  const row = getDb().prepare(`SELECT id, lifecycle FROM credentials WHERE id = ?${clause ? ` AND ${clause}` : ''}`).get(id, ...params)
  if (!row) throw Err.notFound('凭证不存在或不在数据范围内')
  return row
}

// 上传：file 为 { originalname, buffer, size }（multer memoryStorage）
export async function uploadFile(user, credentialId, file, ip = '', userAgent = '') {
  const db = getDb()
  assertCredential(user, credentialId)
  if (!file || !file.buffer) throw Err.validation('未收到文件')

  const originalName = fixOriginalName(file.originalname || '')
  const ext = path.extname(originalName).slice(1).toLowerCase()
  // 允许类型以数据库配置为准，即时生效（jpg/jpeg 视为同一类型）
  const configured = String(configValue('allowedFileTypes', 'pdf,jpg,png')).split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)
  const allowed = [...configured, ...(configured.includes('jpg') ? ['jpeg'] : [])]
  if (!allowed.includes(ext)) throw Err.validation(`仅允许上传 ${configured.map((x) => x.toUpperCase()).join(' / ')} 文件`)

  const mime = await detectType(file.buffer)
  if (!mime || !MIME_TO_EXT[mime]) throw Err.validation('文件真实类型不是 PDF / JPG / PNG，已拒绝')
  const realExt = MIME_TO_EXT[mime]
  if (!configured.includes(realExt)) throw Err.validation(`文件真实类型不在允许列表中（${configured.join('/')}）`)
  if (realExt !== (ext === 'jpeg' ? 'jpg' : ext)) throw Err.validation('文件扩展名与真实类型不一致，已拒绝')

  const maxMb = configNumber('uploadMaxSizeMb', 20)
  if (file.size > maxMb * 1024 * 1024) throw Err.validation(`文件大小超过上限 ${maxMb}MB`)

  const count = db.prepare('SELECT COUNT(*) AS n FROM credential_files WHERE credential_id = ? AND deleted_at IS NULL').get(credentialId).n
  if (count >= MAX_FILES) throw Err.validation(`每条凭证最多 ${MAX_FILES} 个附件`)

  // 上传阶段拒绝明显伪造/损坏的 PDF（放在大小与数量校验之后，保持超限提示口径）
  if (realExt === 'pdf') await assertParseablePdf(file.buffer)

  // 先落盘后写库；任一步失败清理已落盘文件
  const now = new Date()
  const ym = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}`
  const dir = path.join(config.uploadsDir, ym)
  fs.mkdirSync(dir, { recursive: true })
  const storedName = `${crypto.randomUUID()}.${realExt}`
  const filePath = path.join(ym, storedName)
  const absPath = path.join(config.uploadsDir, filePath)
  const digest = sha256(file.buffer)

  let written = false
  try {
    fs.writeFileSync(absPath, file.buffer, { flag: 'wx' })
    written = true
    const info = db.prepare(`INSERT INTO credential_files (credential_id, file_name, stored_name, file_path, file_type, file_size, sha256, uploaded_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(credentialId, path.basename(originalName || 'file'), storedName, filePath, realExt, file.size, digest, user.id, nowISO())
    audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'FILE_UPLOAD', targetType: 'CREDENTIAL', targetId: credentialId, detail: { file: storedName, size: file.size }, ip, userAgent })
    return { id: Number(info.lastInsertRowid), file_name: originalName, file_type: realExt, file_size: file.size }
  } catch (e) {
    if (written) { try { fs.unlinkSync(absPath) } catch {} }
    throw e
  }
}

// 列表（数据范围内）
export function listFiles(user, credentialId) {
  assertCredential(user, credentialId)
  return getDb().prepare(`SELECT f.id, f.credential_id, f.file_name, f.file_type, f.file_size, f.uploaded_by,
      u.name AS uploaded_by_name, f.created_at
    FROM credential_files f LEFT JOIN users u ON u.id = f.uploaded_by
    WHERE f.credential_id = ? AND f.deleted_at IS NULL ORDER BY f.created_at DESC, f.id DESC`).all(credentialId)
}

// 取附件记录（含范围校验），已删除不可访问
function getFileRecord(user, fileId) {
  const db = getDb()
  const { clause, params } = credentialScope(user, 'c')
  const row = db.prepare(`SELECT f.* FROM credential_files f JOIN credentials c ON c.id = f.credential_id
    WHERE f.id = ? AND f.deleted_at IS NULL${clause ? ` AND ${clause}` : ''}`).get(fileId, ...params)
  if (!row) throw Err.notFound('附件不存在或不在数据范围内')
  return row
}

// 读取文件内容（预览/下载共用）
export function readFile(user, fileId, mode) {
  const row = getFileRecord(user, fileId)
  const abs = path.join(config.uploadsDir, row.file_path)
  if (!fs.existsSync(abs)) throw Err.notFound('附件文件不存在')
  const mime = EXT_TO_MIME[row.file_type] || 'application/octet-stream'
  const data = fs.readFileSync(abs)
  return { data, mime, fileName: row.file_name, mode }
}

// 软删除
export function deleteFile(user, fileId, ip = '', userAgent = '') {
  const row = getFileRecord(user, fileId)
  getDb().prepare('UPDATE credential_files SET deleted_at = ?, deleted_by = ? WHERE id = ?').run(nowISO(), user.id, row.id)
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'FILE_DELETE', targetType: 'CREDENTIAL', targetId: row.credential_id, detail: { fileId: row.id }, ip, userAgent })
  return { id: row.id }
}
