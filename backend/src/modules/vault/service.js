// 凭证保险库：加密存储、脱敏列表、授权+二次确认查看、失败计数锁定、审计、变更留痕。
import { getDb, nowISO, audit, configNumber } from '../../db/index.js'
import { config } from '../../config/index.js'
import { Err, AppError } from '../../utils/response.js'
import { credentialScope } from '../../middleware/scope.js'
import { canViewSecret } from '../../middleware/permission.js'
import { encryptSecret, decryptSecret } from '../../utils/crypto.js'
import { verifyPassword } from '../../utils/password.js'

const SECRET_TYPES = ['platform_password', 'ca_pin', 'other']
const SECRET_LABEL = { platform_password: '平台账号密码', ca_pin: 'CA PIN / 口令', other: '其他' }
const MAX_FAIL = 5
const LOCK_MIN = 30

function assertCredential(user, id) {
  const { clause, params } = credentialScope(user)
  const row = getDb().prepare(`SELECT id FROM credentials WHERE id = ?${clause ? ` AND ${clause}` : ''}`).get(id, ...params)
  if (!row) throw Err.notFound('凭证不存在或不在数据范围内')
  return row
}

function writeVaultChangeLog(credentialId, secretType, user) {
  // 敏感字段变更只记"已变更"，不记值
  const label = SECRET_LABEL[secretType] || secretType
  getDb().prepare(`INSERT INTO change_logs (credential_id, field_name, old_value, new_value, changed_by, change_source, changed_at)
    VALUES (?, ?, ?, ?, ?, 'MANUAL', ?)`).run(credentialId, `敏感信息-${label}`, '（已变更）', '（已变更）', user.id, nowISO())
}

// 列表：始终掩码，不显示长度或可推断信息
export function listSecrets(user, credentialId) {
  assertCredential(user, credentialId)
  return getDb().prepare(`SELECT id, secret_type, key_version, created_at, updated_at FROM credential_secrets
    WHERE credential_id = ? ORDER BY secret_type`).all(credentialId).map((s) => ({
    ...s,
    secretTypeLabel: SECRET_LABEL[s.secret_type] || s.secret_type,
    masked: '••••••••',
    hasValue: true
  }))
}

// 录入/更新：需 secret:manage + 数据范围（权限由路由校验）
export function upsertSecret(user, credentialId, secretType, plainValue, ip = '', userAgent = '') {
  const db = getDb()
  assertCredential(user, credentialId)
  if (!SECRET_TYPES.includes(secretType)) throw Err.validation('敏感信息类型无效')
  if (typeof plainValue !== 'string' || !plainValue.trim()) throw Err.validation('敏感值不能为空')

  const { encrypted, iv, authTag } = encryptSecret(plainValue, credentialId, secretType)
  const existing = db.prepare('SELECT id FROM credential_secrets WHERE credential_id = ? AND secret_type = ?').get(credentialId, secretType)
  const now = nowISO()
  if (existing) {
    db.prepare(`UPDATE credential_secrets SET encrypted_value=?, iv=?, auth_tag=?, key_version=1, updated_by=?, updated_at=? WHERE id=?`)
      .run(encrypted, iv, authTag, user.id, now, existing.id)
  } else {
    db.prepare(`INSERT INTO credential_secrets (credential_id, secret_type, encrypted_value, iv, auth_tag, key_version, created_by, created_at, updated_by, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`).run(credentialId, secretType, encrypted, iv, authTag, user.id, now, user.id, now)
  }
  writeVaultChangeLog(credentialId, secretType, user)
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: existing ? 'SECRET_UPDATE' : 'SECRET_CREATE',
    targetType: 'CREDENTIAL', targetId: credentialId, detail: { secretType }, ip, userAgent })
  return { credentialId, secretType, secretTypeLabel: SECRET_LABEL[secretType] }
}

// 删除：需 secret:manage + 数据范围
export function deleteSecret(user, credentialId, secretType, ip = '', userAgent = '') {
  const db = getDb()
  assertCredential(user, credentialId)
  if (!SECRET_TYPES.includes(secretType)) throw Err.validation('敏感信息类型无效')
  const info = db.prepare('DELETE FROM credential_secrets WHERE credential_id = ? AND secret_type = ?').run(credentialId, secretType)
  if (!info.changes) throw Err.notFound('敏感信息不存在')
  writeVaultChangeLog(credentialId, secretType, user)
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'SECRET_DELETE', targetType: 'CREDENTIAL', targetId: credentialId, detail: { secretType }, ip, userAgent })
  return { credentialId, secretType }
}

// 二次确认失败计数：独立表，不混用登录锁定
function getAttempt(userId) {
  return getDb().prepare('SELECT failed_count, locked_until FROM secret_view_attempts WHERE user_id = ?').get(userId)
}
function bumpFail(userId) {
  const db = getDb()
  const now = nowISO()
  const cur = getAttempt(userId)
  const count = (cur?.failed_count || 0) + 1
  const lockedUntil = count >= MAX_FAIL ? new Date(Date.now() + LOCK_MIN * 60000).toISOString() : (cur?.locked_until || null)
  db.prepare(`INSERT INTO secret_view_attempts (user_id, failed_count, locked_until, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET failed_count=excluded.failed_count, locked_until=excluded.locked_until, updated_at=excluded.updated_at`)
    .run(userId, count >= MAX_FAIL ? 0 : count, lockedUntil, now)
  return { count, lockedUntil }
}
function clearFails(userId) {
  getDb().prepare('UPDATE secret_view_attempts SET failed_count=0, locked_until=NULL, updated_at=? WHERE user_id=?').run(nowISO(), userId)
}

// 查看明文：secret:view + 数据范围 + 二次确认本人登录密码 + 失败计数锁定
export async function viewSecret(user, credentialId, secretType, confirmPassword, ip = '', userAgent = '') {
  const db = getDb()
  assertCredential(user, credentialId)
  if (!SECRET_TYPES.includes(secretType)) throw Err.validation('敏感信息类型无效')

  // 权限检查（角色授权或用户补充授权，超管不自动）
  if (!canViewSecret(user)) {
    audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'SECRET_VIEW', result: 'FAIL', targetType: 'CREDENTIAL', targetId: credentialId, detail: { secretType, reason: '无查看授权' }, ip, userAgent })
    throw Err.forbidden('无权限：未获得敏感信息查看授权')
  }

  // 二次确认失败锁定检查（独立计数）
  const attempt = getAttempt(user.id)
  if (attempt?.locked_until && new Date(attempt.locked_until).getTime() > Date.now()) {
    const left = Math.max(1, Math.ceil((new Date(attempt.locked_until).getTime() - Date.now()) / 60000))
    throw new AppError(429, 'SECRET_VIEW_LOCKED', `二次确认失败次数过多，请 ${left} 分钟后重试`)
  }

  const row = db.prepare('SELECT * FROM credential_secrets WHERE credential_id = ? AND secret_type = ?').get(credentialId, secretType)
  if (!row) throw Err.notFound('敏感信息不存在')

  // 二次确认：核对本人登录密码
  const matched = await verifyPassword(user.password_hash, String(confirmPassword || ''))
  if (!matched) {
    const st = bumpFail(user.id)
    audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'SECRET_VIEW', result: 'FAIL', targetType: 'CREDENTIAL', targetId: credentialId, detail: { secretType, reason: '二次确认密码错误' }, ip, userAgent })
    if (st.lockedUntil && new Date(st.lockedUntil).getTime() > Date.now()) {
      throw new AppError(429, 'SECRET_VIEW_LOCKED', '二次确认连续失败 5 次，30 分钟内禁止查看')
    }
    // 非 401 专用错误码
    throw new AppError(403, 'SECRET_CONFIRM_FAILED', '二次确认失败：登录密码不正确')
  }

  // 成功：清零失败计数、解密、审计（不含明文）、no-store 由路由设置
  clearFails(user.id)
  let plain
  try {
    plain = decryptSecret(row.encrypted_value, row.iv, row.auth_tag, credentialId, secretType)
  } catch {
    audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'SECRET_VIEW', result: 'FAIL', targetType: 'CREDENTIAL', targetId: credentialId, detail: { secretType, reason: '解密失败' }, ip, userAgent })
    throw Err.internal('敏感信息无法读取')
  }
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'SECRET_VIEW', targetType: 'CREDENTIAL', targetId: credentialId, detail: { secretType }, ip, userAgent })
  return { plain, expiresIn: 30, secretTypeLabel: SECRET_LABEL[secretType] }
}

// 最近 30 天敏感查看记录摘要（授权页用）
export function recentViews(days = 30) {
  const since = new Date(Date.now() - days * 86400000).toISOString()
  return getDb().prepare(`SELECT a.actor_user_id, a.actor_account, a.target_id AS credential_id, a.detail_json, a.result, a.created_at,
      c.name AS credential_name, c.certificate_number
    FROM audit_logs a LEFT JOIN credentials c ON c.id = a.target_id
    WHERE a.action = 'SECRET_VIEW' AND a.created_at >= ? ORDER BY a.created_at DESC LIMIT 20`).all(since)
    .map((r) => {
      let detail = {}
      try { detail = JSON.parse(r.detail_json || '{}') } catch {}
      return {
        ...r,
        secretType: detail.secretType,
        secretTypeLabel: SECRET_LABEL[detail.secretType] || detail.secretType || '—',
        credentialLabel: r.credential_name
          ? `${r.credential_name}${r.certificate_number ? `（${r.certificate_number}）` : ''}`
          : `凭证 #${r.credential_id}`,
        resultLabel: r.result === 'SUCCESS' ? '查看成功' : r.result === 'FAIL' ? '查看失败' : r.result
      }
    })
}
