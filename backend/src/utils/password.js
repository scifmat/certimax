// 口令哈希（Argon2id）与密码策略校验。
import { hash, verify } from '@node-rs/argon2'

// OWASP 最低基线：内存 19456 KiB、迭代 2、并行度 1
const ARGON_OPTS = { memoryCost: 19456, timeCost: 2, parallelism: 1 }

export async function hashPassword(plain) {
  return hash(plain, ARGON_OPTS)
}

// 恒定时间比较语义：账号不存在时也执行一次哈希，避免响应时间推断账号是否存在（在 auth service 中配合）
export async function verifyPassword(hashStr, plain) {
  try {
    return await verify(hashStr, plain, ARGON_OPTS)
  } catch {
    return false
  }
}

// 密码策略：长度 10–64、至少三类字符、不含登录账号、不得与当前密码相同
export function validatePassword(pwd, account, currentPassword = null) {
  if (typeof pwd !== 'string' || pwd.length < 10 || pwd.length > 64) {
    return '密码长度须为 10–64 位'
  }
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pwd)).length
  if (classes < 3) return '密码须至少包含大写字母、小写字母、数字、特殊符号中的 3 类'
  if (account && pwd.toLowerCase().includes(String(account).toLowerCase())) {
    return '密码不得包含登录账号'
  }
  if (currentPassword && pwd === currentPassword) {
    return '新密码不得与当前密码相同'
  }
  return null
}

// 生成满足策略的随机强密码（用于初始化管理员与重置密码）
export function generateStrongPassword(account = '') {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  const lower = 'abcdefghijkmnopqrstuvwxyz'
  const digit = '23456789'
  const special = '!@#$%&*'
  const pick = (s, n) => Array.from({ length: n }, () => s[Math.floor(Math.random() * s.length)]).join('')
  for (let i = 0; i < 100; i += 1) {
    const pwd = pick(upper, 3) + pick(lower, 4) + pick(digit, 3) + pick(special, 2)
    if (!validatePassword(pwd, account)) return pwd
  }
  return pick(upper, 3) + pick(lower, 4) + pick(digit, 3) + pick(special, 2)
}
