// 备份命令：npm run backup [-- --scheduled]
// 生成数据库在线快照 + 附件目录的 zip（可选 AES-256-GCM 加密），写 backups 表与审计。
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { config, ensureRuntimeDirs } from '../src/config/index.js'
import { getDb, closeDb } from '../src/db/index.js'
import { createBackup } from '../src/modules/backup/service.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    ensureRuntimeDirs()
    const triggerType = process.argv.includes('--scheduled') ? 'scheduled' : 'manual'
    const record = await createBackup({ triggerType, user: null })
    console.log(`[backup] 成功：${record.file_name}（${record.file_size} 字节，sha256=${record.sha256.slice(0, 16)}…）`)
    console.log(`[backup] 目录：${config.backupsDir}`)
    closeDb()
  } catch (e) {
    console.error('[backup] 失败：', e.message)
    closeDb()
    process.exit(1)
  }
}
