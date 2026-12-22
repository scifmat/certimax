// 管理员初始化与超管保护。首次启动无超管时自动创建；init-admin 命令可补建或显式重置。
import fs from 'node:fs'
import { getDb, nowISO, audit } from '../../db/index.js'
import { config } from '../../config/index.js'
import { hashPassword, validatePassword, generateStrongPassword } from '../../utils/password.js'
import { countEnabledSuperAdmins } from '../../utils/guards.js'
import { AppError } from '../../utils/response.js'

function sysAdminRoleId() {
  const row = getDb().prepare("SELECT id FROM roles WHERE code = 'SYS_ADMIN'").get()
  if (!row) throw new Error('未找到系统管理员角色，请先执行数据库迁移与种子初始化')
  return row.id
}

function rootDeptId() {
  const row = getDb().prepare('SELECT id FROM departments WHERE parent_id IS NULL ORDER BY id LIMIT 1').get()
  if (!row) throw new Error('未找到根部门，请先执行种子初始化')
  return row.id
}

/**
 * 确保存在超级管理员。
 * @param {object} opts { account, password, reset } —— 来自 init-admin 命令参数，优先级最高
 * @returns {{created:boolean, account:string, password:string|null, fromEnvOrArg:boolean}}
 */
export async function ensureSuperAdmin(opts = {}) {
  const db = getDb()
  if (countEnabledSuperAdmins() >= 1) {
    if (opts.reset) return resetSuperAdminPassword(opts)
    // 已存在超管，环境变量/参数与现有账号不一致时忽略并提示（不重复创建）
    return { created: false, account: null, password: null, skipped: true }
  }

  const account = String(opts.account || config.adminAccount || 'admin').trim().toLowerCase()
  const envPassword = String(opts.password || config.adminPassword || '')
  const generated = !envPassword
  const password = generated ? generateStrongPassword(account) : envPassword

  const err = validatePassword(password, account)
  if (err) throw new AppError(400, 'WEAK_ADMIN_PASSWORD', `初始管理员密码不满足策略：${err}`)

  const now = nowISO()
  const passwordHash = await hashPassword(password)
  db.prepare(`
    INSERT INTO users (login_account, name, password_hash, password_algo, role_id, dept_id,
      is_super_admin, status, employment_status, must_change_password, password_changed_at,
      created_by, created_at, updated_at)
    VALUES (?, ?, ?, 'argon2id', ?, ?, 1, 'ENABLED', 'ACTIVE', 1, ?, NULL, ?, ?)
  `).run(account, '系统管理员', passwordHash, sysAdminRoleId(), rootDeptId(), now, now, now)

  if (generated) {
    fs.writeFileSync(config.bootstrapPasswordFile, `账号：${account}\n初始密码：${password}\n生成时间：${now}\n`, { encoding: 'utf-8', mode: 0o600 })
    try { fs.chmodSync(config.bootstrapPasswordFile, 0o600) } catch { /* Windows 忽略 */ }
  }
  audit({ actorAccount: 'system', action: 'INIT_ADMIN', targetType: 'USER', detail: { account, generated } })
  return { created: true, account, password: generated ? password : null, fromEnvOrArg: !generated }
}

// 显式重置某个超级管理员密码（仅本机 init-admin 命令）
async function resetSuperAdminPassword(opts) {
  const db = getDb()
  const account = String(opts.account || config.adminAccount || 'admin').trim().toLowerCase()
  const user = db.prepare('SELECT * FROM users WHERE login_account = ?').get(account)
  if (!user) throw new AppError(404, 'NOT_FOUND', `未找到账号 ${account}`)
  if (user.is_super_admin !== 1) throw new AppError(400, 'NOT_SUPER_ADMIN', '只能重置超级管理员密码')
  const password = String(opts.password || config.adminPassword || '')
  if (!password) throw new AppError(400, 'PASSWORD_REQUIRED', '重置密码时必须提供 --password')
  const err = validatePassword(password, account)
  if (err) throw new AppError(400, 'WEAK_ADMIN_PASSWORD', `密码不满足策略：${err}`)

  const now = nowISO()
  const passwordHash = await hashPassword(password)
  db.prepare(`UPDATE users SET password_hash = ?, password_algo = 'argon2id', must_change_password = 1,
    failed_login_count = 0, locked_until = NULL, password_changed_at = ?, updated_at = ? WHERE id = ?`)
    .run(passwordHash, now, now, user.id)
  db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(now, user.id)
  fs.writeFileSync(config.bootstrapPasswordFile, `账号：${account}\n重置后密码：${password}\n时间：${now}\n`, { encoding: 'utf-8', mode: 0o600 })
  audit({ actorAccount: 'system', action: 'USER_RESET_PWD', targetType: 'USER', targetId: user.id, detail: { account, byInitCommand: true } })
  return { created: false, account, password, reset: true }
}

// 首次改密成功后删除初始密码文件
export function removeBootstrapPasswordFile() {
  try { if (fs.existsSync(config.bootstrapPasswordFile)) fs.unlinkSync(config.bootstrapPasswordFile) } catch { /* 忽略 */ }
}
