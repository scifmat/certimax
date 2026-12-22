// 密码策略（与后端 backend/src/utils/password.js 同源）：长度10–64、至少三类、不含账号。
export function validatePassword(pwd, account) {
  if (typeof pwd !== 'string' || pwd.length < 10 || pwd.length > 64) return '密码长度须为 10–64 位'
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pwd)).length
  if (classes < 3) return '密码须至少包含大写字母、小写字母、数字、特殊符号中的 3 类'
  if (account && pwd.toLowerCase().includes(String(account).toLowerCase())) return '密码不得包含登录账号'
  return null
}
