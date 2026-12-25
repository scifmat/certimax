// 恢复命令：npm run restore -- <备份文件> [--confirmed-stopped] [--no-record]
// 不提供 Web 一键恢复；必须停止服务后执行。恢复不动主密钥。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import archiver from 'archiver'
import unzipper from 'unzipper'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'
import { config, ensureRuntimeDirs } from '../src/config/index.js'
import { getDb, closeDb, audit, nowISO } from '../src/db/index.js'
import { fileSha256 } from '../src/modules/backup/service.js'
import { isEncrypted, decryptFile } from '../src/modules/backup/crypto.js'
import { assertVaultIntegrity } from '../src/utils/crypto.js'
import { copyFileRobust, copyDirRobust } from '../src/utils/fs-robust.js'

function fail(msg) { console.error('[restore] 失败：' + msg); process.exit(1) }

async function backupCurrentData(tag) {
  const file = path.join(config.backupsDir, `pre-restore-${tag}.zip`)
  await new Promise((resolve, reject) => {
    const output = fs.createWriteStream(file)
    const archive = archiver('zip', { zlib: { level: 6 } })
    output.on('close', resolve); output.on('error', reject); archive.on('error', reject)
    archive.pipe(output)
    if (fs.existsSync(config.dbPath)) archive.file(config.dbPath, { name: 'certimax.db' })
    if (fs.existsSync(config.uploadsDir)) archive.directory(config.uploadsDir, 'uploads')
    if (fs.existsSync(config.brandingDir)) archive.directory(config.brandingDir, 'branding')
    archive.finalize()
  })
  return file
}

async function main() {
  const args = process.argv.slice(2)
  const fileArg = args.find((a) => !a.startsWith('--'))
  if (!fileArg) fail('用法：npm run restore -- <备份文件> [--confirmed-stopped] [--no-record]')
  if (!args.includes('--confirmed-stopped')) fail('请先停止服务，确认后追加 --confirmed-stopped 再执行')
  ensureRuntimeDirs()
  const backupFile = path.isAbsolute(fileArg) ? fileArg : path.join(config.backupsDir, path.basename(fileArg))
  if (!fs.existsSync(backupFile)) fail(`备份文件不存在：${backupFile}`)

  const db = getDb()
  const record = db.prepare('SELECT * FROM backups WHERE file_name = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1').get(path.basename(backupFile))
  if (!record && !args.includes('--no-record')) fail('backups 表未找到该备份记录，无法校验；如确需恢复外部备份请加 --no-record')
  if (record) {
    const expected = record.sha256
    const actual = await fileSha256(backupFile)
    if (expected && expected !== actual) fail(`校验值不一致：记录 ${expected}，实际 ${actual}`)
    console.log(`[restore] 校验通过：${actual.slice(0, 16)}…`)
  }

  const tag = new Date().toISOString().replace(/[:.]/g, '-')
  const safety = await backupCurrentData(tag)
  console.log(`[restore] 当前数据已备份：${safety}`)

  const tmpRoot = path.join(config.tempDir, `restore-${tag}`)
  fs.mkdirSync(tmpRoot, { recursive: true })
  let zipFile = backupFile
  if (isEncrypted(backupFile)) {
    zipFile = path.join(tmpRoot, 'backup.zip')
    decryptFile(backupFile, zipFile, config.backupPassphrase)
    console.log('[restore] 已解密备份文件')
  }

  // R2-02：必须等待所有条目落盘完成后再复制 uploads。
  // Open.file().extract() 返回的 Promise 在每个文件 writer 的 close 后才 resolve，
  // 避免原先监听读流 close 导致解压未完就开始复制、附件丢失的竞态。
  const archive = await unzipper.Open.file(zipFile)
  await archive.extract({ path: tmpRoot })
  const snapshot = path.join(tmpRoot, 'certimax.db')
  if (!fs.existsSync(snapshot)) fail('备份包缺少 certimax.db')
  let manifest = {}
  try { manifest = JSON.parse(fs.readFileSync(path.join(tmpRoot, 'manifest.json'), 'utf-8')) } catch {}
  if (manifest.includesMasterKey === true) fail('备份包包含主密钥标记，拒绝恢复')

  // 关闭数据库连接后替换文件（避免 WAL 句柄残留）
  closeDb()
  // 先把快照复制成"待替换"临时文件并校验可读，成功后才 rename 原库、原子替换：
  // 避免"原库已移走、新库复制失败"导致数据库缺失的数据丢失窗口。
  const stagedDb = path.join(config.dataDir, 'restore-staged-' + Date.now() + '.db')
  try {
    copyFileRobust(snapshot, stagedDb)
    // 校验 staged 文件可读且非空
    const st = fs.statSync(stagedDb)
    if (!st.size) throw new Error('恢复暂存数据库文件为空')
    const probe = new Database(stagedDb, { readonly: true })
    probe.prepare('SELECT COUNT(*) FROM sqlite_master').get()
    probe.close()
  } catch (e) {
    try { fs.unlinkSync(stagedDb) } catch {}
    fail(`恢复暂存数据库失败，原库未被修改：${e.message}`)
  }
  for (const suffix of ['', '-wal', '-shm']) {
    const f = config.dbPath + suffix
    if (fs.existsSync(f)) fs.renameSync(f, path.join(tmpRoot, `previous${suffix || '.db'}`))
  }
  try {
    fs.renameSync(stagedDb, config.dbPath)
  } catch (e) {
    // rename 失败则回滚：把原库移回
    for (const suffix of ['', '-wal', '-shm']) {
      const prev = path.join(tmpRoot, `previous${suffix || '.db'}`)
      if (fs.existsSync(prev)) fs.renameSync(prev, config.dbPath + suffix)
    }
    try { fs.unlinkSync(stagedDb) } catch {}
    fail(`恢复替换数据库失败，已回滚原库：${e.message}`)
  }
  if (fs.existsSync(path.join(tmpRoot, 'uploads'))) {
    const oldUploads = path.join(tmpRoot, 'previous-uploads')
    if (fs.existsSync(config.uploadsDir)) fs.renameSync(config.uploadsDir, oldUploads)
    try {
      copyDirRobust(path.join(tmpRoot, 'uploads'), config.uploadsDir)
    } catch (e) {
      // 附件复制失败：回滚 uploads
      if (fs.existsSync(oldUploads) && !fs.existsSync(config.uploadsDir)) fs.renameSync(oldUploads, config.uploadsDir)
      fail(`恢复附件失败：${e.message}`)
    }
  }
  // 品牌 Logo 与数据库同属 data/，随备份一致恢复
  if (fs.existsSync(path.join(tmpRoot, 'branding'))) {
    const oldBranding = path.join(tmpRoot, 'previous-branding')
    if (fs.existsSync(config.brandingDir)) fs.renameSync(config.brandingDir, oldBranding)
    try {
      copyDirRobust(path.join(tmpRoot, 'branding'), config.brandingDir)
    } catch (e) {
      if (fs.existsSync(oldBranding) && !fs.existsSync(config.brandingDir)) fs.renameSync(oldBranding, config.brandingDir)
      fail(`恢复品牌 Logo 目录失败：${e.message}`)
    }
  }
  console.log('[restore] 数据库与附件已替换，主密钥未改动')

  // 完整性检查 + 审计
  const restored = getDb()
  const fk = restored.pragma('foreign_key_check', { simple: false })
  const missing = []
  const files = restored.prepare('SELECT file_path FROM credential_files WHERE deleted_at IS NULL').all()
    .concat(restored.prepare('SELECT file_path FROM renewal_task_files WHERE deleted_at IS NULL').all())
  for (const f of files) if (!fs.existsSync(path.join(config.uploadsDir, f.file_path))) missing.push(f.file_path)
  try { assertVaultIntegrity(restored) } catch (e) { console.error('[restore] 密钥/密文校验失败：' + e.message) }
  audit({ actorUserId: null, actorAccount: 'system', action: 'BACKUP_RESTORE', targetType: 'SYSTEM',
    detail: { source: path.basename(backupFile), fkIssues: Array.isArray(fk) ? fk.length : 0, missingFiles: missing.slice(0, 20), missingCount: missing.length, restoredAt: nowISO() } })
  console.log(`[restore] 完成：外键问题 ${Array.isArray(fk) ? fk.length : 0} 项，缺失附件 ${missing.length} 项`)
  if (missing.length) {
    console.error('[restore] 缺失附件清单（全部）：\n  - ' + missing.join('\n  - '))
    closeDb()
    process.exit(2) // 附件缺失属数据不完整，必须以非 0 退出码结束
  }
  closeDb()
}

main().catch((e) => { console.error('[restore] 异常：', e.message); try { closeDb() } catch {}; process.exit(1) })
