// 备份业务：数据库在线快照 + 附件目录流式打包 + 可选加密 + 校验值 + 保留策略 + 审计/通知。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import archiver from 'archiver'
import { getDb, nowISO, audit, configNumber } from '../../db/index.js'
import { config } from '../../config/index.js'
import { Err } from '../../utils/response.js'
import { encryptFile, isEncrypted } from './crypto.js'

function notifySysAdmins(title, body) {
  const db = getDb()
  const admins = db.prepare(`SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
    WHERE r.code = 'SYS_ADMIN' AND u.status = 'ENABLED' AND u.employment_status <> 'LEFT'`).all()
  const ins = db.prepare(`INSERT INTO notifications (user_id, type, level, title, body, credential_id, task_id, link_type, is_read, created_at)
    VALUES (?, 'SYSTEM', 'INFO', ?, ?, NULL, NULL, 'NONE', 0, ?)`)
  for (const a of admins) ins.run(a.id, title, body, nowISO())
}

export function fileSha256(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256')
    const stream = fs.createReadStream(file)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

function dbSnapshot(dest) {
  const db = getDb()
  // VACUUM INTO 使用 SQL 字符串字面量，先转义单引号；目标路径来自服务端配置，不接受用户输入。
  const escaped = dest.replace(/'/g, "''")
  db.exec(`VACUUM INTO '${escaped}'`)
}

function zipSnapshot(snapshot, zipPath, manifest) {
  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(zipPath)
    const archive = archiver('zip', { zlib: { level: 6 } })
    output.on('close', resolve)
    output.on('error', reject)
    archive.on('error', reject)
    archive.pipe(output)
    archive.append(fs.createReadStream(snapshot), { name: 'certimax.db' })
    if (fs.existsSync(config.uploadsDir)) archive.directory(config.uploadsDir, 'uploads')
    if (fs.existsSync(config.brandingDir)) archive.directory(config.brandingDir, 'branding')
    archive.append(JSON.stringify(manifest, null, 2), { name: 'manifest.json' })
    archive.finalize()
  })
}

/** 创建备份（同步执行，简单可靠）；返回 backups 记录。 */
export async function createBackup({ triggerType = 'manual', user = null } = {}) {
  const db = getDb()
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const uuid = crypto.randomUUID().slice(0, 8)
  const baseName = `certimax-${stamp}-${uuid}`
  const encrypted = !!config.backupPassphrase
  const finalName = `${baseName}.zip${encrypted ? '.enc' : ''}`
  const finalPath = path.join(config.backupsDir, finalName)
  const tmpZip = path.join(config.tempDir, `${baseName}.tmp.zip`)
  const snapshot = path.join(config.tempDir, `${baseName}.snapshot.db`)

  // FR-BAK-07：先落一条 RUNNING 记录，目录准备与后续所有步骤都纳入 try；
  // 任何失败统一走 FAILED 记录 + 审计 + 系统通知 + 可理解业务错误。
  const info = db.prepare(`INSERT INTO backups (file_name, file_size, sha256, trigger_type, status, error_message, created_by, created_at, deleted_at)
    VALUES (?, 0, '', ?, 'RUNNING', '', ?, ?, NULL)`)
    .run(finalName, triggerType, user ? user.id : null, nowISO())
  const backupId = Number(info.lastInsertRowid)

  try {
    fs.mkdirSync(config.backupsDir, { recursive: true })
    fs.mkdirSync(config.tempDir, { recursive: true })
    dbSnapshot(snapshot)
    const maxMigration = db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get().v
    const manifest = {
      product: 'CertiMax', createdAt: nowISO(), includesMasterKey: false,
      items: ['certimax.db', 'uploads/', 'branding/'], nodeVersion: process.version,
      schemaVersion: maxMigration || '000'
    }
    await zipSnapshot(snapshot, tmpZip, manifest)
    if (encrypted) {
      encryptFile(tmpZip, finalPath, config.backupPassphrase)
      fs.unlinkSync(tmpZip)
    } else {
      fs.renameSync(tmpZip, finalPath)
    }
    const sha256 = await fileSha256(finalPath)
    const size = fs.statSync(finalPath).size
    db.prepare("UPDATE backups SET file_size = ?, sha256 = ?, status = 'SUCCESS' WHERE id = ?").run(size, sha256, backupId)
    audit({ actorUserId: user?.id || null, actorAccount: user?.login_account || 'system', action: 'BACKUP_CREATE', targetType: 'SYSTEM', targetId: backupId,
      detail: { fileName: finalName, size, sha256, triggerType, encrypted }, ip: '', userAgent: '' })
    await applyRetention(user)
    return getBackup(backupId)
  } catch (e) {
    for (const f of [tmpZip, finalPath, snapshot]) { try { if (fs.existsSync(f)) fs.unlinkSync(f) } catch {} }
    db.prepare("UPDATE backups SET status = 'FAILED', error_message = ? WHERE id = ?").run(String(e.message || e).slice(0, 500), backupId)
    audit({ actorUserId: user?.id || null, actorAccount: user?.login_account || 'system', action: 'BACKUP_CREATE', targetType: 'SYSTEM', targetId: backupId,
      result: 'FAIL', detail: { fileName: finalName, error: String(e.message || e).slice(0, 300) }, ip: '', userAgent: '' })
    notifySysAdmins('备份失败', `备份 ${finalName} 创建失败：${String(e.message || e).slice(0, 200)}。请检查磁盘空间与目录权限。`)
    // 转换为可理解的业务错误，避免裸 500「服务内部错误」；保留 FAILED 记录供追溯
    throw Err.internal(`备份失败：${String(e.message || e).slice(0, 200)}`)
  } finally {
    try { if (fs.existsSync(snapshot)) fs.unlinkSync(snapshot) } catch {}
  }
}

/** 按 system_configs.backupKeepCount 删除最旧备份；删除写审计。 */
export async function applyRetention(user = null) {
  const db = getDb()
  const keep = configNumber('backupKeepCount', 30)
  const rows = db.prepare("SELECT id, file_name FROM backups WHERE deleted_at IS NULL AND status = 'SUCCESS' ORDER BY created_at DESC, id DESC").all()
  const removed = []
  for (const row of rows.slice(keep)) {
    const file = safeBackupPath(row.file_name)
    try { if (fs.existsSync(file)) fs.unlinkSync(file) } catch (e) { console.error('[backup] 删除旧备份失败:', e.message) }
    db.prepare('UPDATE backups SET deleted_at = ? WHERE id = ?').run(nowISO(), row.id)
    audit({ actorUserId: user?.id || null, actorAccount: user?.login_account || 'system', action: 'BACKUP_CLEANUP', targetType: 'SYSTEM', targetId: row.id,
      detail: { fileName: row.file_name, reason: `保留策略 ${keep} 份` }, ip: '', userAgent: '' })
    removed.push(row.file_name)
  }
  return { kept: keep, removed }
}

/**
 * R2-17：单进程启动时不可能有正在执行的备份，把残留的 RUNNING 记录标记为 FAILED。
 * 返回被清理的条数（供启动日志/测试断言）。
 */
export function recoverInterruptedBackups() {
  return getDb().prepare(`UPDATE backups SET status = 'FAILED',
    error_message = ? WHERE status = 'RUNNING' AND deleted_at IS NULL`)
    .run('服务重启，未完成的备份被中断').changes
}

export function safeBackupPath(fileName) {
  const base = path.basename(String(fileName || ''))
  if (!base || base !== fileName || !/^[A-Za-z0-9._-]+$/.test(base)) throw Err.badRequest('备份文件名非法')
  return path.join(config.backupsDir, base)
}

export function getBackup(id) {
  const row = getDb().prepare('SELECT * FROM backups WHERE id = ? AND deleted_at IS NULL').get(id)
  if (!row) throw Err.notFound('备份记录不存在')
  return row
}

export function listBackups(query = {}) {
  const db = getDb()
  const where = ['deleted_at IS NULL']
  const params = []
  if (query.status) { where.push('status = ?'); params.push(query.status) }
  if (query.triggerType) { where.push('trigger_type = ?'); params.push(query.triggerType) }
  if (query.dateFrom) { where.push('created_at >= ?'); params.push(query.dateFrom) }
  if (query.dateTo) { where.push('created_at <= ?'); params.push(query.dateTo + 'T23:59:59.999Z') }
  const sql = where.join(' AND ')
  const page = Math.max(1, Number(query.page) || 1)
  const pageSize = [10, 20, 50, 100].includes(Number(query.pageSize)) ? Number(query.pageSize) : 20
  const total = db.prepare(`SELECT COUNT(*) AS n FROM backups WHERE ${sql}`).get(...params).n
  const items = db.prepare(`SELECT b.*, u.name AS created_by_name FROM backups b LEFT JOIN users u ON u.id = b.created_by
    WHERE ${sql.replace(/\b(created_at|status|trigger_type|deleted_at)\b/g, 'b.$1')}
    ORDER BY b.created_at DESC, b.id DESC LIMIT ? OFFSET ?`).all(...params, pageSize, (page - 1) * pageSize)
  return { items, total, page, pageSize }
}

export async function verifyBackup(id, user) {
  const row = getBackup(id)
  const file = safeBackupPath(row.file_name)
  if (!fs.existsSync(file)) throw Err.notFound('备份文件不存在')
  const actual = await fileSha256(file)
  const ok = actual === row.sha256
  audit({ actorUserId: user?.id || null, actorAccount: user?.login_account || 'system', action: 'BACKUP_VERIFY', targetType: 'SYSTEM', targetId: id,
    result: ok ? 'SUCCESS' : 'FAIL', detail: { fileName: row.file_name, expected: row.sha256, actual }, ip: user?.ip || '', userAgent: user?.userAgent || '' })
  return { id, ok, expected: row.sha256, actual }
}

export function deleteBackup(id, user) {
  const row = getBackup(id)
  const file = safeBackupPath(row.file_name)
  try { if (fs.existsSync(file)) fs.unlinkSync(file) } catch {}
  getDb().prepare('UPDATE backups SET deleted_at = ? WHERE id = ?').run(nowISO(), id)
  audit({ actorUserId: user?.id || null, actorAccount: user?.login_account || 'system', action: 'BACKUP_DELETE', targetType: 'SYSTEM', targetId: id,
    detail: { fileName: row.file_name }, ip: user?.ip || '', userAgent: user?.userAgent || '' })
  return { id }
}

export { isEncrypted }
