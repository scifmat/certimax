// 测试模板库生成器：预迁移 + 种子 + 独立随机 master.key，两种变体：
//   changed（默认）：四角色预置账号已改密，must_change_password=0，供非认证类 E2E 复用；
//   initial：仅初始超管且 must_change_password=1，与 init-admin 等价，供依赖首次强制改密的 API 集成复用。
// 仅用于自动化测试，绝不触碰交付库（backend/data）。
// 用法：node scripts/test-template.mjs --out <dir> [--variant=changed|initial] [--force]
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'
import { copyFileRobust } from '../src/utils/fs-robust.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const backendRoot = path.resolve(__dirname, '..')
export const deliveryDataDir = path.join(backendRoot, 'data')
export const INIT_PWD = 'Init@Pass2026!X'
export const TEMPLATE_PRESET_ACCOUNTS = [
  { account: 'admin', name: '系统管理员', role: 'SYS_ADMIN', password: INIT_PWD, superAdmin: true },
  { account: 'tpl_cert', name: '模板证书管理员', role: 'CERT_ADMIN', password: 'TplCert@2026!X', superAdmin: false },
  { account: 'tpl_mgr', name: '模板部门负责人', role: 'DEPT_MANAGER', password: 'TplMgr@2026!X', superAdmin: false },
  { account: 'tpl_emp', name: '模板普通员工', role: 'EMPLOYEE', password: 'TplEmp@2026!X', superAdmin: false }
]

const MIGRATIONS_DIR = path.join(backendRoot, 'src', 'db', 'migrations')
const META_FILE = '.template-meta.json'

function migrationFingerprint() {
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort()
  const hash = crypto.createHash('sha256')
  for (const f of files) {
    hash.update(f)
    hash.update(fs.readFileSync(path.join(MIGRATIONS_DIR, f)))
    const companion = path.join(MIGRATIONS_DIR, `${path.basename(f, '.sql')}.mjs`)
    if (fs.existsSync(companion)) {
      hash.update(companion)
      hash.update(fs.readFileSync(companion))
    }
  }
  return { migrations: files, fingerprint: hash.digest('hex') }
}

export function assertOutsideDelivery(targetDir) {
  const resolved = path.resolve(targetDir)
  const delivery = path.resolve(deliveryDataDir)
  if (resolved === delivery || resolved.startsWith(delivery + path.sep)) {
    throw new Error(`拒绝操作交付库目录：${resolved}`)
  }
  return resolved
}

export function defaultTemplateDir() {
  return path.join(os.tmpdir(), 'certimax-test-template')
}

const passwordHashCache = new Map()
async function cachedHash(hashFn, password) {
  if (!passwordHashCache.has(password)) passwordHashCache.set(password, await hashFn(password))
  return passwordHashCache.get(password)
}

/** 检查现成模板是否与当前迁移/种子及变体匹配；不匹配返回 false */
export function templateMatches(outDir, variant = 'changed') {
  const metaPath = path.join(outDir, META_FILE)
  const dbPath = path.join(outDir, 'certimax.db')
  const keyPath = path.join(outDir, 'keys', 'master.key')
  if (!fs.existsSync(metaPath) || !fs.existsSync(dbPath) || !fs.existsSync(keyPath)) return false
  try {
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'))
    if (meta.variant !== variant) return false
    const current = migrationFingerprint()
    if (meta.fingerprint !== current.fingerprint) return false
    const db = new Database(dbPath, { readonly: true })
    try {
      const versions = db.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map((r) => r.version)
      if (JSON.stringify(versions) !== JSON.stringify(current.migrations.map((f) => path.basename(f, '.sql')))) return false
      if (variant === 'initial') {
        const row = db.prepare("SELECT must_change_password FROM users WHERE login_account = 'admin'").get()
        return !!row && row.must_change_password === 1
      }
      const accounts = TEMPLATE_PRESET_ACCOUNTS.map((a) => a.account)
      const rows = db.prepare(`SELECT login_account, must_change_password FROM users WHERE login_account IN (${accounts.map(() => '?').join(',')})`).all(...accounts)
      return rows.length === accounts.length && rows.every((r) => r.must_change_password === 0)
    } finally { db.close() }
  } catch { return false }
}

/** 生成模板库（幂等：已匹配则复用，--force 或不匹配则重建） */
export async function buildTemplate(outDir, { force = false, variant = 'changed' } = {}) {
  const target = assertOutsideDelivery(outDir)
  if (!force && templateMatches(target, variant)) return { reused: true, dir: target }

  // 清空旧模板目录（仅限我们拥有的临时模板目录）
  if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true })
  assertOutsideDelivery(target)
  fs.mkdirSync(target, { recursive: true })

  // 关键：必须在动态导入 config/db/migrate 之前设置环境变量；
  // config 在模块加载时即固化 dataDir，静态导入会误写交付库。
  process.env.CERTIMAX_DATA_DIR = target
  process.env.CERTIMAX_BOOTSTRAP_DIR = path.join(target, 'bootstrap')
  process.env.CERTIMAX_LOG_DIR = path.join(target, 'logs')
  process.env.CERTIMAX_DISABLE_JOBS = '1'
  process.env.CERTIMAX_LOG_LEVEL = 'warn'
  process.env.CERTIMAX_ADMIN_PASSWORD = INIT_PWD
  process.env.CERTIMAX_COOKIE_SECURE = '0'
  delete process.env.CERTIMAX_MASTER_KEY

  const { config, ensureRuntimeDirs } = await import('../src/config/index.js')
  if (path.resolve(config.dataDir) !== target || path.resolve(config.bootstrapDir) !== path.join(target, 'bootstrap')) {
    throw new Error(`模板目录隔离失败：config.dataDir=${config.dataDir}`)
  }
  const { getDb, closeDb, nowISO } = await import('../src/db/index.js')
  const { runMigrations } = await import('./migrate.js')
  const { seedBaseData } = await import('../src/db/seeds.js')
  const { ensureSuperAdmin } = await import('../src/modules/auth/bootstrap.js')
  const { hashPassword } = await import('../src/utils/password.js')

  ensureRuntimeDirs()
  const { loadMasterKey } = await import('../src/utils/crypto.js')
  loadMasterKey()
  await runMigrations()
  seedBaseData()
  await ensureSuperAdmin()

  const db = getDb()
  const now = nowISO()
  const rootDept = db.prepare('SELECT id FROM departments WHERE parent_id IS NULL ORDER BY id LIMIT 1').get().id
  const accounts = variant === 'initial' ? [TEMPLATE_PRESET_ACCOUNTS[0]] : TEMPLATE_PRESET_ACCOUNTS
  const hashes = new Map()
  for (const acc of accounts) hashes.set(acc.account, await cachedHash(hashPassword, acc.password))

  for (const acc of accounts) {
    const role = db.prepare('SELECT id FROM roles WHERE code = ?').get(acc.role)
    if (!role) throw new Error(`模板缺少内置角色 ${acc.role}`)
    const hashStr = hashes.get(acc.account)
    const existing = db.prepare('SELECT id FROM users WHERE login_account = ?').get(acc.account)
    const mustChange = variant === 'initial' ? 1 : 0
    if (existing) {
      db.prepare(`UPDATE users SET role_id = ?, dept_id = ?, is_super_admin = ?, password_hash = ?,
        password_algo = 'argon2id', must_change_password = ?, status = 'ENABLED',
        failed_login_count = 0, locked_until = NULL, password_changed_at = ?, updated_at = ? WHERE id = ?`)
        .run(role.id, rootDept, acc.superAdmin ? 1 : 0, hashStr, mustChange, now, now, existing.id)
    } else {
      db.prepare(`INSERT INTO users (login_account, name, password_hash, password_algo, role_id, dept_id,
        is_super_admin, status, employment_status, must_change_password, password_changed_at,
        created_by, created_at, updated_at)
        VALUES (?, ?, ?, 'argon2id', ?, ?, ?, 'ENABLED', 'ACTIVE', ?, ?, NULL, ?, ?)`)
        .run(acc.account, acc.name, hashStr, role.id, rootDept, acc.superAdmin ? 1 : 0, mustChange, now, now, now)
    }
  }

  // 收敛 WAL 并切回 DELETE 模式，保证单文件 db 可直接安全复制
  db.pragma('wal_checkpoint(TRUNCATE)')
  db.pragma('journal_mode = DELETE')
  closeDb()
  for (const suffix of ['-wal', '-shm']) {
    try { fs.unlinkSync(path.join(target, `certimax.db${suffix}`)) } catch { /* 不存在 */ }
  }

  const current = migrationFingerprint()
  fs.writeFileSync(path.join(target, META_FILE), JSON.stringify({
    createdAt: nowISO(),
    fingerprint: current.fingerprint,
    migrations: current.migrations.map((f) => path.basename(f, '.sql')),
    variant,
    presetAccounts: accounts.map((a) => a.account),
    seedMarker: 'test-template-v1'
  }, null, 2))
  return { reused: false, dir: target }
}

/** 从模板复制出独立场景数据目录；可选将管理员密码预设为 adminPassword（免 HTTP 预改密） */
export async function prepareDataDirFromTemplate(templateDir, targetDataDir, adminPassword = null, variant = 'changed') {
  const src = assertOutsideDelivery(templateDir)
  const dest = assertOutsideDelivery(targetDataDir)
  if (!templateMatches(src, variant)) throw new Error(`测试模板不匹配或不存在，请先生成：${src} (${variant})`)
  fs.mkdirSync(dest, { recursive: true })
  for (const dir of ['uploads', 'exports', 'branding', 'backups', 'keys', 'bootstrap', 'temp', 'logs']) {
    fs.mkdirSync(path.join(dest, dir), { recursive: true })
  }
  copyFileRobust(path.join(src, 'certimax.db'), path.join(dest, 'certimax.db'))
  copyFileRobust(path.join(src, 'keys', 'master.key'), path.join(dest, 'keys', 'master.key'))
  if (adminPassword && adminPassword !== INIT_PWD) {
    const { hashPassword } = await import('../src/utils/password.js')
    const db = new Database(path.join(dest, 'certimax.db'))
    try {
      db.prepare(`UPDATE users SET password_hash = ?, password_algo = 'argon2id', must_change_password = 0,
        failed_login_count = 0, locked_until = NULL, updated_at = ? WHERE login_account = 'admin'`)
        .run(await cachedHash(hashPassword, adminPassword), new Date().toISOString())
    } finally {
      db.pragma('wal_checkpoint(TRUNCATE)')
      db.pragma('journal_mode = DELETE')
      db.close()
    }
  }
  return dest
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const outIdx = args.indexOf('--out')
  const out = outIdx >= 0 ? args[outIdx + 1] : defaultTemplateDir()
  const variantIdx = args.findIndex((a) => a.startsWith('--variant='))
  const variant = variantIdx >= 0 ? args[variantIdx].split('=')[1] : 'changed'
  const force = args.includes('--force')
  buildTemplate(out, { force, variant })
    .then((r) => console.log(`测试模板(${variant})${r.reused ? '已复用' : '已生成'}：${r.dir}`))
    .catch((e) => { console.error('模板生成失败：', e.message); process.exit(1) })
}
