// 导入去重：导出「编号」优先，其次按分类业务键，最后用组合键兜底；仅对未归档凭证判重。
import { getDb } from '../../db/index.js'

const part = (v) => String(v ?? '').trim()
const key = (...parts) => parts.map(part).join('\u0000')

/** 一次性构建未归档凭证去重索引，避免逐行全表扫描 */
export function buildDuplicateIndex() {
  const rows = getDb().prepare("SELECT * FROM credentials WHERE lifecycle = 'ACTIVE'").all()
  const byId = new Map()
  const byPlatform = new Map()
  const byCaBrandSerial = new Map()
  const byCaSerial = new Map()
  const byIpReg = new Map()
  const byCertNo = new Map()
  const byCombo = new Map()
  const put = (map, k, row) => { if (k && !map.has(k)) map.set(k, row) }
  for (const r of rows) {
    byId.set(r.id, r)
    if (r.category === 'PLATFORM' && r.platform_name && r.account_identifier) {
      put(byPlatform, key(r.platform_name, r.account_identifier), r)
    }
    if (r.category === 'CA' && r.certificate_serial) {
      put(byCaBrandSerial, key(r.ca_brand, r.certificate_serial), r)
      put(byCaSerial, key(r.certificate_serial), r)
    }
    if (r.category === 'INTELLECTUAL_PROPERTY' && r.ip_registration_no) {
      put(byIpReg, key(r.ip_registration_no), r)
    }
    if (r.certificate_number) put(byCertNo, key(r.category, r.certificate_number), r)
    if (r.category && r.subcategory && r.name && r.owner_user_id) {
      put(byCombo, key(r.category, r.subcategory, r.name, r.owner_user_id, r.expiry_date), r)
    }
  }
  return { byId, byPlatform, byCaBrandSerial, byCaSerial, byIpReg, byCertNo, byCombo }
}

/** 计算文件内判重键；无法判重时返回 null（不误判） */
export function rowDedupeKey(form, rawId) {
  const id = Number(rawId)
  if (Number.isInteger(id) && id > 0) return { type: 'id', key: `id:${id}` }
  let k = null, type = ''
  if (form.category === 'PLATFORM' && form.platform_name && form.account_identifier) {
    k = key(form.platform_name, form.account_identifier); type = 'platform'
  } else if (form.category === 'CA' && form.certificate_serial) {
    k = key(form.ca_brand, form.certificate_serial); type = 'ca'
  } else if (form.category === 'INTELLECTUAL_PROPERTY' && form.ip_registration_no) {
    k = key(form.ip_registration_no); type = 'ip'
  } else if ((form.category === 'QUALIFICATION' || form.category === 'PERSONAL') && form.certificate_number) {
    k = key(form.category, form.certificate_number); type = 'cert'
  } else if (form.category && form.subcategory && form.name && form.owner_user_id) {
    k = key(form.category, form.subcategory, form.name, form.owner_user_id, form.expiry_date); type = 'combo'
  }
  return k ? { type, key: `${type}:${k}` } : null
}

/** 查找库内已存在的未归档凭证；命中返回凭证行，否则 null */
export function findExistingCredential(form, rawId, index) {
  const id = Number(rawId)
  if (Number.isInteger(id) && id > 0) return index.byId.get(id) || null
  // 分类业务键优先
  if (form.category === 'PLATFORM' && form.platform_name && form.account_identifier) {
    const hit = index.byPlatform.get(key(form.platform_name, form.account_identifier))
    if (hit) return hit
  }
  if (form.category === 'CA' && form.certificate_serial) {
    const hit = index.byCaBrandSerial.get(key(form.ca_brand, form.certificate_serial))
      || index.byCaSerial.get(key(form.certificate_serial))
    if (hit) return hit
  }
  if (form.category === 'INTELLECTUAL_PROPERTY' && form.ip_registration_no) {
    const hit = index.byIpReg.get(key(form.ip_registration_no))
    if (hit) return hit
  }
  // 编号兜底（兼容导出脱敏字段与旧模板）
  if (form.certificate_number) {
    const hit = index.byCertNo.get(key(form.category, form.certificate_number))
    if (hit) return hit
  }
  // 最后用组合键兜底：平台账号导出掩码了 account_identifier 时仍可识别同一凭证
  if (form.category && form.subcategory && form.name && form.owner_user_id) {
    return index.byCombo.get(key(form.category, form.subcategory, form.name, form.owner_user_id, form.expiry_date)) || null
  }
  return null
}
