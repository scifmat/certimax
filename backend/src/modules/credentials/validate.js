// 凭证业务校验（需求 4.3/4.4/4.5、6.9）：分类匹配、条件必填、互斥、日期、金额、指纹、唯一性、引用完整性。
import { getDb } from '../../db/index.js'
import {
  SUBCATEGORIES, EDUCATION_LEVELS, CE_STATUS, ACCOUNT_TYPES, PERMISSION_LEVELS,
  EXTENSION_FIELDS, FIELD_LABEL, KEY_CUSTODY, IP_RIGHT_TYPES, LICENSE_TYPES
} from './constants.js'
import { isValidDate } from './date.js'

const blank = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)
const labelOf = (key) => FIELD_LABEL[key] || key

/** 疑似把 PIN 明文填进存放位置提示（4.5）：≤8 位纯数字 */
export function isSuspiciousPinHint(v) {
  return !!v && /^\d{1,8}$/.test(String(v).trim())
}

/**
 * 校验凭证表单。返回 { field: message } 错误对象，空对象表示通过。
 * @param form 已归一化的凭证对象（数据库列名，费用为整数分）
 * @param opts { mode: 'create'|'edit', excludeId }
 */
export function validateCredential(form, { mode = 'create', excludeId = null } = {}) {
  const db = getDb()
  const errors = {}

  // 通用
  const name = String(form.name || '').trim()
  if (!name) errors.name = '凭证名称不能为空'
  else if (name.length > 200) errors.name = '凭证名称不能超过 200 字符'

  if (!form.category || !SUBCATEGORIES[form.category]) errors.category = '请选择一级分类'
  else if (!SUBCATEGORIES[form.category].includes(form.subcategory)) errors.subcategory = '二级分类必须属于所选一级分类'

  const owner = form.owner_user_id ? db.prepare('SELECT id, status, employment_status FROM users WHERE id = ?').get(form.owner_user_id) : null
  if (!owner) errors.owner_user_id = '请选择归属人'
  else if (mode === 'create' && owner.status !== 'ENABLED') errors.owner_user_id = '新建时归属人必须为启用状态'
  if (!form.owner_dept_id || !db.prepare('SELECT 1 FROM departments WHERE id = ?').get(form.owner_dept_id)) {
    errors.owner_dept_id = '请选择有效的归属部门'
  }
  for (const ref of ['custodian_user_id', 'account_owner_user_id']) {
    if (form[ref] && !db.prepare('SELECT 1 FROM users WHERE id = ?').get(form[ref])) errors[ref] = '引用用户不存在'
  }

  // 长期有效与到期日互斥（4.3）
  if (form.is_long_term) {
    if (form.expiry_date) errors.expiry_date = '勾选长期有效时，到期日期必须为空'
  } else {
    if (!form.expiry_date) errors.expiry_date = '非长期有效时必须填写到期日期'
    else if (!isValidDate(form.expiry_date)) errors.expiry_date = '到期日期格式应为 YYYY-MM-DD'
  }
  if (form.effective_date && !isValidDate(form.effective_date)) errors.effective_date = '生效日期格式应为 YYYY-MM-DD'
  if (form.review_date && !isValidDate(form.review_date)) errors.review_date = '复核日期格式应为 YYYY-MM-DD'
  // 与续期申报规则一致：非长期有效且存在到期日时，复核/年检日期不得晚于到期日期
  if (!form.is_long_term && form.review_date && form.expiry_date
    && isValidDate(form.review_date) && isValidDate(form.expiry_date)
    && form.review_date > form.expiry_date) {
    errors.review_date = '复核日期不得晚于到期日期'
  }
  if (form.effective_date && form.expiry_date && isValidDate(form.effective_date) && isValidDate(form.expiry_date) && form.expiry_date < form.effective_date) {
    errors.expiry_date = '到期日期不得早于生效日期'
  }
  if (form.notes && String(form.notes).length > 2000) errors.notes = '备注不能超过 2000 字符'
  if (form.issuing_authority && String(form.issuing_authority).length > 200) errors.issuing_authority = '签发机构不能超过 200 字符'

  const tags = Array.isArray(form.tags) ? form.tags : []
  if (tags.length > 10) errors.tags = '标签最多 10 个'
  else if (tags.some((t) => String(t).length > 20)) errors.tags = '单个标签不能超过 20 字符'

  // 静默成对出现（4.3）
  if (!!form.silence_until !== !!form.silence_reason) {
    errors.silence_reason = '静默截止日期与原因必须成对填写'
  }
  if (form.silence_until && !isValidDate(form.silence_until)) errors.silence_until = '静默截止日期格式应为 YYYY-MM-DD'

  // 分类扩展字段条件必填（4.5）：报错统一使用中文标签
  for (const key of EXTENSION_FIELDS[form.category] || []) {
    const need = ({
      holder_name: form.category === 'PERSONAL',
      education_level: form.category === 'PERSONAL' && form.subcategory === 'EDUCATION',
      ca_brand: form.category === 'CA',
      certificate_serial: form.category === 'CA',
      private_key_location: form.category === 'CA' && form.key_custody === '自管',
      covered_domains: form.category === 'CA' && form.subcategory === 'SSL_TLS',
      platform_name: form.category === 'PLATFORM',
      account_identifier: form.category === 'PLATFORM',
      account_type: form.category === 'PLATFORM',
      account_owner_user_id: form.category === 'PLATFORM',
      permission_level: form.category === 'PLATFORM',
      ip_registration_no: form.category === 'INTELLECTUAL_PROPERTY' && form.subcategory === 'IP_RIGHT',
      ip_type: form.category === 'INTELLECTUAL_PROPERTY' && form.subcategory === 'IP_RIGHT',
      licensor_name: form.category === 'INTELLECTUAL_PROPERTY' && form.subcategory === 'LICENSE_GRANT',
      license_scope: form.category === 'INTELLECTUAL_PROPERTY' && form.subcategory === 'LICENSE_GRANT'
    })[key]
    if (need && blank(form[key])) errors[key] = `${labelOf(key)}为必填项`
  }

  // 枚举值（4.4）
  if (form.education_level && !EDUCATION_LEVELS.includes(form.education_level)) errors.education_level = '学历层次取值无效'
  if (form.continuing_education_status && !CE_STATUS.includes(form.continuing_education_status)) errors.continuing_education_status = '继续教育状态取值无效'
  if (form.account_type && !ACCOUNT_TYPES.includes(form.account_type)) errors.account_type = '账号类型取值无效'
  if (form.permission_level && !PERMISSION_LEVELS.includes(form.permission_level)) errors.permission_level = '权限级别取值无效'
  if (form.category === 'PERSONAL' && form.continuing_education_required && form.continuing_education_status === '不适用') {
    errors.continuing_education_status = '需要继续教育时，状态不得为"不适用"'
  }
  if (form.category === 'CA' && form.key_custody && !KEY_CUSTODY.includes(form.key_custody)) {
    errors.key_custody = '私钥保管方式取值无效'
  }
  if (form.category === 'INTELLECTUAL_PROPERTY' && form.ip_type) {
    const allowed = form.subcategory === 'LICENSE_GRANT' ? LICENSE_TYPES
      : form.subcategory === 'IP_RIGHT' ? IP_RIGHT_TYPES : [...IP_RIGHT_TYPES, ...LICENSE_TYPES]
    if (!allowed.includes(form.ip_type)) errors.ip_type = '知识产权/许可类型取值无效'
  }

  // CA 专项校验（4.5）
  if (form.category === 'CA') {
    if (form.fingerprint_sha256 && !/^[0-9a-fA-F]{64}$/.test(String(form.fingerprint_sha256))) {
      errors.fingerprint_sha256 = 'SHA-256 指纹必须为 64 位十六进制字符'
    }
    if (isSuspiciousPinHint(form.pin_password_hint)) {
      errors.pin_password_hint = '此处只能填写存放位置；疑似填写了 PIN 明文（不超过 8 位的纯数字）'
    }
    for (const d of ['purchase_date', 'renewal_date']) {
      if (form[d] && !isValidDate(form[d])) errors[d] = '日期格式应为 YYYY-MM-DD'
    }
    if (form.cost_cents !== null && form.cost_cents !== undefined && (!Number.isInteger(form.cost_cents) || form.cost_cents < 0)) {
      errors.cost_cents = '费用必须是不小于 0 的金额（元，最多两位小数）'
    } else if (form.cost_yuan !== undefined && Number.isFinite(form.cost_yuan)
      && Math.abs(Math.round(form.cost_yuan * 100) - form.cost_yuan * 100) > 1e-6) {
      errors.cost_cents = '费用必须是不小于 0 的金额（元，最多两位小数）'
    }
  }

  // 平台账号专项校验（4.5、BR-31）
  if (form.category === 'PLATFORM') {
    if (form.login_url && !/^https?:\/\//i.test(String(form.login_url))) {
      errors.login_url = '登录地址必须以 http:// 或 https:// 开头，或留空'
    }
    if (form.platform_name && form.account_identifier) {
      const dup = db.prepare(`SELECT id, name FROM credentials
        WHERE lifecycle = 'ACTIVE' AND category = 'PLATFORM' AND platform_name = ? AND account_identifier = ? AND id <> ?`)
        .get(form.platform_name, form.account_identifier, excludeId || 0)
      if (dup) errors.account_identifier = `同一平台下账号登录名已存在（凭证：${dup.name}）`
    }
    if (form.last_password_change && !isValidDate(form.last_password_change)) errors.last_password_change = '日期格式应为 YYYY-MM-DD'
  }

  return errors
}
