// 日期工具。业务日期一律按自然日计算，不计时分秒（需求文档 BR-12、BR-34）。
// R2-13：不再使用硬编码"今天"，统一按 Asia/Shanghai 当前日期动态计算。

/** 当前业务日期（Asia/Shanghai）YYYY-MM-DD，按自然日，不缓存 */
export function todayLocal() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date())
  const get = (t) => parts.find((p) => p.type === t).value
  return `${get('year')}-${get('month')}-${get('day')}`
}

export function parseDate(s) {
  if (!s || typeof s !== 'string') return null
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return null
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const dt = new Date(Date.UTC(y, mo - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null
  return dt
}

export function isValidDate(s) {
  return !!parseDate(s)
}

export function formatDate(dt) {
  const y = dt.getUTCFullYear()
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const d = String(dt.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** 日期加减天数，返回 YYYY-MM-DD */
export function addDays(s, n) {
  const dt = parseDate(s)
  if (!dt) return ''
  dt.setUTCDate(dt.getUTCDate() + n)
  return formatDate(dt)
}

/** a - b 的自然日天数 */
export function diffDays(a, b) {
  const da = parseDate(a)
  const db = parseDate(b)
  if (!da || !db) return null
  return Math.round((da.getTime() - db.getTime()) / 86400000)
}

/** 距离到期日的剩余天数；长期有效或无到期日返回 null（今天动态取值） */
export function daysLeft(expiryDate) {
  if (!expiryDate) return null
  return diffDays(expiryDate, todayLocal())
}

/** 当前真实时间（ISO 8601，UTC） */
export function nowISO() {
  return new Date().toISOString()
}

/** 当前业务日期 + 时分（Asia/Shanghai → UTC 时间戳），保留给需要构造时间的调用方 */
export function todayAt(hhmm) {
  return new Date(`${todayLocal()}T${hhmm}:00+08:00`).toISOString()
}

/** 当前业务日期 + n 天 + 时分（Asia/Shanghai → UTC 时间戳） */
export function dayAt(n, hhmm = '09:00') {
  return new Date(`${addDays(todayLocal(), n)}T${hhmm}:00+08:00`).toISOString()
}

const dtf = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false
})

/** ISO 时间戳 → 本地展示（Asia/Shanghai）YYYY-MM-DD HH:mm */
export function formatDateTime(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  const parts = dtf.formatToParts(d)
  const get = (t) => (parts.find((p) => p.type === t) || {}).value || ''
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`
}

/** ISO 时间戳 → 本地日期 YYYY-MM-DD */
export function toLocalDate(iso) {
  if (!iso) return ''
  return formatDateTime(iso).slice(0, 10)
}

/** 剩余天数的展示文案 */
export function daysLeftText(n) {
  if (n === null || n === undefined) return '长期有效'
  if (n < 0) return `已过期 ${Math.abs(n)} 天`
  if (n === 0) return '今天到期'
  return `${n} 天后到期`
}
