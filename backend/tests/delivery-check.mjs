// 交付库校验：对比迁移版本、业务表行数、主密钥哈希、初始密码文件哈希与基线。
// 任一变化即失败并输出差异。可用环境变量覆盖基线（如 BASELINE_MASTER_KEY_HASH）。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dataDir = process.env.CERTIMAX_DATA_DIR
  ? path.resolve(backendRoot, process.env.CERTIMAX_DATA_DIR)
  : path.join(backendRoot, 'data')
const dbPath = path.join(dataDir, 'certimax.db')

const BASELINE = {
  migrations: (process.env.BASELINE_MIGRATIONS || '001_init,002_credentials,003_files_vault,004_notifications_jobs,005_renewals_import,006_qa_repair,007_backups_config,008_r2_repair,009_branding,010_category_extension,011_branding_copy,012_certificate_exports').split(','),
  businessTables: (process.env.BASELINE_BUSINESS_TABLES || 'credentials,credential_files,credential_secrets,renewal_tasks,renewal_task_files,change_logs,notifications,import_batches,import_staging_batches,import_staging_rows').split(','),
  masterKeyHash: process.env.BASELINE_MASTER_KEY_HASH || '706dfe3d21d68d950c2256e82e0115dadb702950e9dc43eb522fbc60ab31f8c7',
  bootstrapHash: process.env.BASELINE_BOOTSTRAP_HASH || 'b8a57dc2d0fc959de8ec685b8dfbe794a1550f5a327ebc2ce340643ed4aca113'
}

function sha256(file) {
  if (!fs.existsSync(file)) return null
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

export function checkDelivery(label = '交付库校验') {
  const diffs = []
  if (!fs.existsSync(dbPath)) return { ok: false, diffs: [`数据库不存在：${dbPath}`] }

  const db = new Database(dbPath, { readonly: true })
  try {
    const versions = db.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map((r) => r.version)
    if (JSON.stringify(versions) !== JSON.stringify(BASELINE.migrations)) {
      diffs.push(`迁移版本：期望 ${BASELINE.migrations.join(',')}，实际 ${versions.join(',')}`)
    }
    for (const table of BASELINE.businessTables) {
      let n
      try { n = db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n } catch { diffs.push(`业务表缺失：${table}`); continue }
      if (n !== 0) diffs.push(`业务表 ${table} 期望 0 行，实际 ${n} 行`)
    }
  } finally { db.close() }

  const keyPath = path.join(dataDir, 'keys', 'master.key')
  const bootstrapDir = process.env.CERTIMAX_BOOTSTRAP_DIR ? path.resolve(backendRoot, process.env.CERTIMAX_BOOTSTRAP_DIR) : path.join(dataDir, 'bootstrap')
  const passwordPath = path.join(bootstrapDir, 'admin-initial-password.txt')
  const keyHash = sha256(keyPath)
  const passwordHash = sha256(passwordPath)
  if (keyHash !== BASELINE.masterKeyHash) diffs.push(`主密钥哈希：期望 ${BASELINE.masterKeyHash}，实际 ${keyHash}`)
  if (passwordHash !== BASELINE.bootstrapHash) diffs.push(`初始密码文件哈希：期望 ${BASELINE.bootstrapHash}，实际 ${passwordHash}`)

  const ok = diffs.length === 0
  console.log(`\n[${label}] ${ok ? '通过' : '失败'}`)
  console.log(`  迁移：${BASELINE.migrations.join(' → ')}（${BASELINE.migrations.length} 个）`)
  console.log(`  业务表：${BASELINE.businessTables.length} 张全部 0 行`)
  console.log(`  主密钥哈希：${keyHash}`)
  console.log(`  初始密码文件哈希：${passwordHash}`)
  if (!ok) { console.error('  差异：\n   - ' + diffs.join('\n   - ')) }
  return { ok, diffs }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = checkDelivery()
  process.exit(result.ok ? 0 : 1)
}
