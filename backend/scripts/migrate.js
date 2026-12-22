// 迁移执行器：按版本执行 db/migrations 下未应用的 SQL，事务内执行，迁移前强制备份。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { getDb, closeDb, nowISO } from '../src/db/index.js'
import { config, ensureRuntimeDirs } from '../src/config/index.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const migrationsDir = path.resolve(__dirname, '..', 'src', 'db', 'migrations')

import { copyFileRobust } from '../src/utils/fs-robust.js'

// 迁移前备份数据库文件（简单复制，迁移场景服务未启动、无并发写）
function backupBeforeMigrate() {
  const db = getDb()
  db.pragma('wal_checkpoint(TRUNCATE)')
  const stamp = nowISO().replace(/[:.]/g, '-')
  const backupPath = path.join(config.backupsDir, `pre-migrate-${stamp}.db`)
  copyFileRobust(config.dbPath, backupPath)
  return backupPath
}

export async function runMigrations({ backup = true } = {}) {
  ensureRuntimeDirs()
  const db = getDb()
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)`)
  const applied = new Set(db.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version))
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()
  const pending = files.filter((f) => !applied.has(path.basename(f, '.sql')))
  if (!pending.length) return { applied: [], backup: null }

  const backupPath = backup ? backupBeforeMigrate() : null
  const done = []
  const apply = db.transaction((file, companion) => {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf-8')
    db.exec(sql)
    const version = path.basename(file, '.sql')
    // 同版本 companion 迁移（.mjs）可执行 SQL 无法表达的转码修复；在事务内、幂等。
    if (companion && typeof companion.run === 'function') companion.run(db)
    db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(version, file, nowISO())
  })
  try {
    for (const file of pending) {
      const companionPath = path.join(migrationsDir, `${path.basename(file, '.sql')}.mjs`)
      const companion = fs.existsSync(companionPath) ? await import(pathToFileURL(companionPath).href) : null
      apply(file, companion)
      done.push(file)
      console.log(`  ✓ 已应用迁移 ${file}`)
    }
  } catch (e) {
    console.error(`  ✗ 迁移失败：${e.message}`)
    throw e
  }
  return { applied: done, backup: backupPath }
}

// 作为脚本直接执行时
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await runMigrations()
    console.log(`迁移完成：应用 ${result.applied.length} 个${result.backup ? `，迁移前备份 ${result.backup}` : ''}`)
    closeDb()
  } catch (e) {
    console.error('迁移失败：', e.message)
    closeDb()
    process.exit(1)
  }
}
