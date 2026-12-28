// 统一用户下拉展示：有部门显示「姓名（部门名）」，无部门只显示「姓名」。
// 兼容 /api/ref/users（camelCase）、/api/users（snake_case）及前端归一化对象；
// 不产生「· —」「· 一」、空括号或末尾空后缀。

export function userDeptName(u, deptNames) {
  const direct = u?.deptName ?? u?.dept_name
  if (direct) return String(direct).trim()
  const id = u?.deptId ?? u?.dept_id
  if (id === null || id === undefined || id === '') return ''
  if (deptNames instanceof Map) return String(deptNames.get(id) || '').trim()
  if (deptNames && typeof deptNames === 'object') return String(deptNames[id] || '').trim()
  return ''
}

/** 统一头像首字符：优先姓名/显示名，其次登录账号；英文字母转大写，中文/数字/符号原样，全空兜底 ? */
export function avatarInitial(name, account = '') {
  const text = String(name || '').trim() || String(account || '').trim()
  if (!text) return '?'
  const first = Array.from(text)[0] || '?'
  return /^[a-z]$/i.test(first) ? first.toUpperCase() : first
}

export function formatUserName(u, opts = {}) {
  if (!u) return ''
  const name = String(u.name || '').trim()
  if (!name) return ''
  const dept = userDeptName(u, opts.deptNames)
  let label = dept ? `${name}（${dept}）` : name
  if (opts.withStatus) {
    const employment = u.employmentStatus ?? u.employment_status ?? ''
    const status = u.status ?? ''
    if (employment === 'LEFT') label += '（已离职）'
    else if (status && status !== 'ENABLED') label += '（已停用）'
  }
  return label
}
