// 系统配置服务：读取、区间校验、变更写审计、变更后通知即时生效的消费者。
import { getDb, nowISO, audit } from '../../db/index.js'
import { Err } from '../../utils/response.js'
import { CONFIG_SPECS, configSpec } from './constants.js'

const listeners = new Set()

/** 注册配置变更监听（如定时任务重新排程）；返回取消注册函数 */
export function onConfigChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function notifyChange(key, value) {
  for (const fn of listeners) {
    try { fn(key, value) } catch (e) { console.error('[config] 变更监听失败:', e.message) }
  }
}

export function listConfigs() {
  const db = getDb()
  const rows = db.prepare('SELECT config_key, config_value, value_type, description, updated_by, updated_at FROM system_configs').all()
  const byKey = Object.fromEntries(rows.map((r) => [r.config_key, r]))
  const items = CONFIG_SPECS.map((spec) => {
    const row = byKey[spec.key] || {}
    let value = row.config_value ?? ''
    if (spec.type === 'number') value = Number(value)
    else if (spec.type === 'array') { try { value = JSON.parse(value || '[]') } catch { value = String(value || '').split(',').filter(Boolean) } }
    return {
      key: spec.key, label: spec.label, group: spec.group, type: spec.type,
      value, min: spec.min, max: spec.max, minLength: spec.minLength, maxLength: spec.maxLength,
      allowed: spec.allowed, minItems: spec.minItems,
      // 配置说明以代码元数据为准（随版本同步），旧库 description 仅作兜底
      description: spec.description || row.description || spec.label,
      updatedAt: row.updated_at || null
    }
  })
  return { items }
}

function normalizeAndValidate(spec, raw) {
  if (spec.type === 'number') {
    const n = Number(raw)
    if (!Number.isInteger(n) || n < spec.min || n > spec.max) {
      throw Err.validation(`${spec.label} 必须为 ${spec.min}–${spec.max} 之间的整数`)
    }
    return { value: String(n), display: n }
  }
  if (spec.type === 'array') {
    const list = Array.isArray(raw) ? raw : String(raw || '').split(',')
    const clean = list.map((x) => String(x).trim()).filter(Boolean)
    if (clean.length < (spec.minItems || 1)) throw Err.validation(`${spec.label} 至少选择一项`)
    const bad = clean.find((x) => !spec.allowed.includes(x))
    if (bad) throw Err.validation(`${spec.label} 含非法取值：${bad}`)
    return { value: JSON.stringify(clean), display: clean }
  }
  if (spec.type === 'time') {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(raw))) throw Err.validation(`${spec.label} 格式应为 HH:mm`)
    return { value: String(raw), display: String(raw) }
  }
  const s = String(raw ?? '').trim()
  if (spec.type === 'brandLogo') {
    // Logo 相对标识可为空（恢复默认）；长度与字符白名单防止路径穿越
    if (s.length > 200 || (s && !/^branding\/[A-Za-z0-9._-]+$/.test(s))) {
      throw Err.validation(`${spec.label} 标识非法`)
    }
    return { value: s, display: s || '默认 Logo' }
  }
  if (!s || s.length > (spec.maxLength || 200)) throw Err.validation(`${spec.label} 长度应在 1–${spec.maxLength || 200} 之间`)
  return { value: s, display: s }
}

export function updateConfigs(changes, user, ip = '', userAgent = '') {
  if (!Array.isArray(changes) || !changes.length) throw Err.validation('没有需要保存的配置')
  const db = getDb()
  const before = {}
  const applied = []
  const run = db.transaction(() => {
    const stmt = db.prepare('UPDATE system_configs SET config_value = ?, updated_by = ?, updated_at = ? WHERE config_key = ?')
    for (const change of changes) {
      const spec = configSpec(change.key)
      if (!spec) throw Err.validation(`未知配置项：${change.key}`)
      const current = db.prepare('SELECT config_value FROM system_configs WHERE config_key = ?').get(change.key)
      if (!current) throw Err.validation(`配置项不存在：${change.key}`)
      const { value, display } = normalizeAndValidate(spec, change.value)
      if (value === current.config_value) continue
      before[change.key] = current.config_value
      stmt.run(value, user.id, nowISO(), change.key)
      applied.push({ key: change.key, before: current.config_value, after: display })
    }
  })
  run()
  audit({ actorUserId: user.id, actorAccount: user.login_account, action: 'CONFIG_UPDATE', targetType: 'CONFIG',
    detail: { changes: applied }, ip, userAgent })
  for (const item of applied) notifyChange(item.key, item.after)
  return { updated: applied.length, changes: applied }
}
