// 导入去重：凭证编号严格正整数文本匹配；ID 未命中时继续按分类业务键、掩码兼容键、
// 组合键判重；THIRD_PARTY 与 BIZ_CLOUD 视为等价分类，长期有效空到期日忽略空值失配。
import { getDb } from '../../db/index.js'
import { MASKED, maskAccount } from '../../utils/mask.js'
import { SUBCATEGORY_MERGE } from '../credentials/constants.js'

const part = (v) => String(v ?? '').trim()
const key = (...parts) => parts.map(part).join('\u0000')
const STRICT_ID_RE = /^[1-9]\d*$/

/** 严格解析凭证编号：仅接受无前导零的十进制正整数文本 */
export function parseStrictId(raw) {
  if (raw === undefined || raw === null) return null
  const s = String(raw)
  return STRICT_ID_RE.test(s) ? Number(s) : null
}

/** 历史兼容：第三方服务账号与业务/云平台视为等价分类 */
export function normalizeSubcategoryForDedupe(sub) {
  const s = String(sub ?? '').trim()
  return SUBCATEGORY_MERGE[s] || s
}

function comboParts(form) {
  if (!form.category || !form.subcategory || !form.name || !form.owner_user_id) return null
  // 空到期日（长期有效）以空串参与，确保「导出→回导」两端空值一致
  return [form.category, normalizeSubcategoryForDedupe(form.subcategory), form.name, form.owner_user_id, form.expiry_date || '']
}

function platformKey(form) {
  if (form.category !== 'PLATFORM' || !form.platform_name || !form.account_identifier) return null
  if (String(form.account_identifier).trim() === MASKED) return null
  return key(form.platform_name, form.account_identifier)
}

function maskedPlatformKey(form) {
  if (form.category !== 'PLATFORM' || !form.platform_name || !form.account_identifier) return null
  const masked = maskAccount(form.account_identifier)
  if (!masked || masked === MASKED || masked === '****') return null
  return key(form.platform_name, masked)
}

/** 一次性构建未归档凭证去重索引，避免逐行全表扫描 */
export function buildDuplicateIndex() {
  const rows = getDb().prepare("SELECT * FROM credentials WHERE lifecycle = 'ACTIVE'").all()
  const byId = new Map()
  const byPlatform = new Map()
  const byPlatformMasked = new Map()
  const byCaBrandSerial = new Map()
  const byCaSerial = new Map()
  const byIpReg = new Map()
  const byCertNo = new Map()
  const byCombo = new Map()
  const put = (map, k, row) => { if (k && !map.has(k)) map.set(k, row) }
  for (const r of rows) {
    byId.set(r.id, r)
    put(byPlatform, platformKey(r), r)
    put(byPlatformMasked, maskedPlatformKey(r), r)
    if (r.category === 'CA' && r.certificate_serial) {
      put(byCaBrandSerial, key(r.ca_brand, r.certificate_serial), r)
      put(byCaSerial, key(r.certificate_serial), r)
    }
    if (r.category === 'INTELLECTUAL_PROPERTY' && r.ip_registration_no) {
      put(byIpReg, key(r.ip_registration_no), r)
    }
    if (r.certificate_number && String(r.certificate_number).trim() !== MASKED) {
      put(byCertNo, key(r.category, r.certificate_number), r)
    }
    const combo = comboParts(r)
    if (combo) put(byCombo, key(...combo), r)
  }
  return { byId, byPlatform, byPlatformMasked, byCaBrandSerial, byCaSerial, byIpReg, byCertNo, byCombo }
}

/** 计算文件内判重键；无法判重时返回 null（不误判） */
export function rowDedupeKey(form, rawId) {
  const id = parseStrictId(rawId)
  if (id !== null) return { type: 'id', key: `id:${id}`, matchType: 'id' }
  let k = null, type = ''
  const pk = platformKey(form)
  if (pk) { k = pk; type = 'platform' }
  else if (form.category === 'CA' && form.certificate_serial) {
    k = key(form.ca_brand, form.certificate_serial); type = 'ca'
  } else if (form.category === 'INTELLECTUAL_PROPERTY' && form.ip_registration_no) {
    k = key(form.ip_registration_no); type = 'ip'
  } else if ((form.category === 'QUALIFICATION' || form.category === 'PERSONAL') && form.certificate_number && String(form.certificate_number).trim() !== MASKED) {
    k = key(form.category, form.certificate_number); type = 'cert'
  } else {
    const combo = comboParts(form)
    if (combo) { k = key(...combo); type = 'combo' }
  }
  return k ? { type, key: `${type}:${k}`, matchType: 'businessKey' } : null
}

/**
 * 查找库内已存在的未归档凭证；ID 未命中时**不得提前返回**，
 * 必须继续按分类业务键、掩码兼容键与组合键判重。
 * 返回 { row, matchType: 'id'|'businessKey'|null, invalidId }
 */
export function findExistingCredential(form, rawId, index) {
  const raw = rawId === undefined || rawId === null ? '' : String(rawId).trim()
  const id = parseStrictId(raw)
  const invalidId = raw !== '' && id === null
  if (id !== null) {
    const hit = index.byId.get(id)
    if (hit) return { row: hit, matchType: 'id', invalidId: false }
  }
  // 分类业务键优先
  const pk = platformKey(form)
  if (pk && index.byPlatform.has(pk)) return { row: index.byPlatform.get(pk), matchType: 'businessKey', invalidId }
  const mpk = maskedPlatformKey(form)
  if (mpk && index.byPlatformMasked.has(mpk)) return { row: index.byPlatformMasked.get(mpk), matchType: 'businessKey', invalidId }
  if (form.category === 'CA' && form.certificate_serial) {
    const hit = index.byCaBrandSerial.get(key(form.ca_brand, form.certificate_serial))
      || index.byCaSerial.get(key(form.certificate_serial))
    if (hit) return { row: hit, matchType: 'businessKey', invalidId }
  }
  if (form.category === 'INTELLECTUAL_PROPERTY' && form.ip_registration_no) {
    const hit = index.byIpReg.get(key(form.ip_registration_no))
    if (hit) return { row: hit, matchType: 'businessKey', invalidId }
  }
  // 证照/证书编号兜底（兼容导出脱敏字段）
  if (form.certificate_number && String(form.certificate_number).trim() !== MASKED) {
    const hit = index.byCertNo.get(key(form.category, form.certificate_number))
    if (hit) return { row: hit, matchType: 'businessKey', invalidId }
  }
  // 组合键兜底（含历史分类归一化、长期有效空到期日兼容）
  const combo = comboParts(form)
  if (combo) {
    const hit = index.byCombo.get(key(...combo))
    if (hit) return { row: hit, matchType: 'businessKey', invalidId }
  }
  return { row: null, matchType: null, invalidId }
}
