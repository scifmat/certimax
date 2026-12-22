// 脱敏统一函数（后端导出与前端 utils/excel.js 同源，规则必须一致）。
// 密码/PIN 永不出现在导出中，统一返回 [已脱敏]；L2 字段按字段类型掩码。
export const MASKED = '[已脱敏]'

export function maskAccount(v) {
  const s = String(v ?? '')
  if (!s) return ''
  if (s.length <= 2) return '****'
  return `${s[0]}****${s[s.length - 1]}`
}

export function maskPhone(v) {
  const s = String(v ?? '')
  if (!s) return ''
  if (s.length < 7) return '****'
  return `${s.slice(0, 3)}****${s.slice(-4)}`
}

export function maskEmail(v) {
  const s = String(v ?? '')
  if (!s) return ''
  const at = s.indexOf('@')
  if (at <= 0) return '****'
  return `${s[0]}***${s.slice(at)}`
}

// L2 字段掩码（与前端 maskByField 一致）
export function maskByField(key, v) {
  if (key === 'associatedPhone' || key === 'associated_phone') return maskPhone(v)
  if (key === 'associatedEmail' || key === 'associated_email') return maskEmail(v)
  if (key === 'accountIdentifier' || key === 'account_identifier') return maskAccount(v)
  if (['privateKeyLocation', 'private_key_location', 'pinPasswordHint', 'pin_password_hint',
    'registrationInfo', 'registration_info'].includes(key)) return v ? `${MASKED}` : ''
  return v
}
