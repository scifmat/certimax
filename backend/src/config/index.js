// 环境变量解析与默认值。业务运行参数以数据库 system_configs 为准，这里只决定环境差异与初始化默认值。
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const backendRoot = path.resolve(__dirname, '..', '..')

function loadDotEnv() {
  // 极简 .env 解析：KEY=VALUE，忽略注释与空行，不覆盖已有环境变量
  const envPath = path.join(backendRoot, '.env')
  if (!fs.existsSync(envPath)) return
  const text = fs.readFileSync(envPath, 'utf-8')
  for (const line of text.split(/\r?\n/)) {
    const s = line.trim()
    if (!s || s.startsWith('#')) continue
    const eq = s.indexOf('=')
    if (eq < 0) continue
    const key = s.slice(0, eq).trim()
    let value = s.slice(eq + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    if (process.env[key] === undefined) process.env[key] = value
  }
}

loadDotEnv()

const dataDir = path.resolve(backendRoot, process.env.CERTIMAX_DATA_DIR || './data')
const logDir = path.resolve(backendRoot, process.env.CERTIMAX_LOG_DIR || './logs')
// 测试/联调时可用 CERTIMAX_BOOTSTRAP_DIR 显式指定初始密码文件输出目录，避免触碰交付库。
const bootstrapDir = process.env.CERTIMAX_BOOTSTRAP_DIR
  ? path.resolve(backendRoot, process.env.CERTIMAX_BOOTSTRAP_DIR)
  : path.join(dataDir, 'bootstrap')
const backupsDir = process.env.CERTIMAX_BACKUPS_DIR
  ? path.resolve(backendRoot, process.env.CERTIMAX_BACKUPS_DIR)
  : path.join(dataDir, 'backups')

export const config = {
  nodeEnv: process.env.NODE_ENV || 'production',
  isProd: (process.env.NODE_ENV || 'production') === 'production',
  port: Number(process.env.PORT || 3000),
  tz: process.env.TZ || 'Asia/Shanghai',
  backendRoot,
  dataDir,
  dbPath: path.join(dataDir, 'certimax.db'),
  uploadsDir: path.join(dataDir, 'uploads'),
  exportsDir: path.join(dataDir, 'exports'),
  brandingDir: path.join(dataDir, 'branding'),
  backupsDir,
  keysDir: path.join(dataDir, 'keys'),
  bootstrapDir,
  tempDir: path.join(dataDir, 'temp'),
  masterKeyFile: path.join(dataDir, 'keys', 'master.key'),
  bootstrapPasswordFile: path.join(bootstrapDir, 'admin-initial-password.txt'),
  logDir,
  masterKeyB64: process.env.CERTIMAX_MASTER_KEY || '',
  adminAccount: process.env.CERTIMAX_ADMIN_ACCOUNT || 'admin',
  adminPassword: process.env.CERTIMAX_ADMIN_PASSWORD || '',
  backupPassphrase: process.env.CERTIMAX_BACKUP_PASSPHRASE || '',
  trustProxy: Number(process.env.CERTIMAX_TRUST_PROXY || 1),
  logLevel: process.env.CERTIMAX_LOG_LEVEL || 'info',
  // 生产默认 Secure=true；内网纯 HTTP 可显式设为 0 关闭（有安全风险，见部署指南）。
  cookieSecure: process.env.CERTIMAX_COOKIE_SECURE === undefined
    ? (process.env.NODE_ENV || 'production') === 'production'
    : ['1', 'true', 'yes'].includes(String(process.env.CERTIMAX_COOKIE_SECURE).toLowerCase()),
  backupsDirOverride: process.env.CERTIMAX_BACKUPS_DIR || ''
}

export function ensureRuntimeDirs() {
  for (const dir of [config.dataDir, config.uploadsDir, config.exportsDir, config.brandingDir, config.backupsDir, config.keysDir, config.bootstrapDir, config.tempDir, config.logDir]) {
    fs.mkdirSync(dir, { recursive: true })
  }
}
