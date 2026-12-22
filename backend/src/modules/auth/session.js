// 服务端会话：令牌哈希入库、Cookie、有效期与空闲超时、撤销。
import { getDb, nowISO, configNumber } from '../../db/index.js'
import { sha256, randomToken } from '../../utils/crypto.js'
import { config } from '../../config/index.js'

const COOKIE_NAME = 'certimax_session'

export function createSession(userId, ip = '', userAgent = '') {
  const db = getDb()
  const token = randomToken(32)
  const tokenHash = sha256(token)
  const now = Date.now()
  const ttlHours = configNumber('sessionTtlHours', 8)
  const expiresAt = new Date(now + ttlHours * 3600000).toISOString()
  const nowIso = new Date(now).toISOString()
  db.prepare(`INSERT INTO sessions (token_hash, user_id, ip_address, user_agent, created_at, last_active_at, expires_at, revoked_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`).run(tokenHash, userId, ip, userAgent, nowIso, nowIso, expiresAt)
  return { token, cookieName: COOKIE_NAME, expiresAt }
}

// 校验会话，返回用户行或 null；通过后按分钟粒度节流更新 last_active_at
export function resolveSession(token) {
  if (!token) return null
  const db = getDb()
  const tokenHash = sha256(token)
  const row = db.prepare(`
    SELECT s.id AS session_id, s.expires_at, s.last_active_at, s.user_id,
           u.*
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.revoked_at IS NULL
  `).get(tokenHash)
  if (!row) return null
  const now = Date.now()
  if (new Date(row.expires_at).getTime() <= now) return null
  const idleMinutes = configNumber('sessionIdleMinutes', 30)
  if (new Date(row.last_active_at).getTime() + idleMinutes * 60000 <= now) return null
  if (row.status !== 'ENABLED') return null
  // 节流：超过 1 分钟才更新
  if (now - new Date(row.last_active_at).getTime() > 60000) {
    db.prepare('UPDATE sessions SET last_active_at = ? WHERE id = ?').run(new Date(now).toISOString(), row.session_id)
  }
  return row
}

export function revokeSession(token) {
  if (!token) return
  getDb().prepare('UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL')
    .run(nowISO(), sha256(token))
}

export function revokeAllSessions(userId) {
  getDb().prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(nowISO(), userId)
}

export function getTokenFromReq(req) {
  const raw = req.headers.cookie || ''
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k === COOKIE_NAME) return v.join('=')
  }
  return null
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: config.cookieSecure,
    maxAge: undefined // 会话 Cookie：关闭浏览器即失效
  }
}

export const SESSION_COOKIE_NAME = COOKIE_NAME
