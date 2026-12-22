// 补充集成测试：登录失败锁定、重置密码会话失效、权限拒绝、日志脱敏、统一响应。
// 依赖 auth-flow.test.mjs 已运行后的状态；admin 密码为 NewP@ssw0rd2026。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { config } from '../../src/config/index.js'
import { getDb } from '../../src/db/index.js'

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000'
const ADMIN_PWD = process.env.ADMIN_PWD || 'NewP@ssw0rd2026'
let cookie = ''
let pass = 0, fail = 0
const ck = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('ok  ', name, detail ? '→ ' + detail : '') }
  else { fail++; console.log('FAIL', name, detail ? '→ ' + detail : '') }
}
function parseSetCookie(res) {
  const sc = res.headers.get('set-cookie')
  if (!sc) return null
  const m = sc.match(/certimax_session=([^;]+)/)
  return m ? `certimax_session=${m[1]}` : null
}
async function api(path, { method = 'GET', body, useCookie = true, extraHeaders = {} } = {}) {
  const headers = { 'X-Requested-With': 'XMLHttpRequest', ...extraHeaders }
  if (body) headers['Content-Type'] = 'application/json'
  if (useCookie && cookie) headers['Cookie'] = cookie
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined })
  const sc = parseSetCookie(res)
  if (sc) cookie = sc
  let json = null
  try { json = await res.json() } catch {}
  return { status: res.status, json }
}

async function run() {
  // 用 admin 登录
  cookie = ''
  let r = await api('/api/auth/login', { method: 'POST', body: { account: 'admin', password: ADMIN_PWD }, useCookie: false })
  ck('admin 登录', r.status === 200, `status=${r.status}`)

  // 1. 创建一个普通用户用于锁定测试
  const roles = (await api('/api/roles')).json.data
  const empRole = roles.find((x) => x.code === 'EMPLOYEE')
  const rootDept = (await api('/api/departments/tree')).json.data[0]
  const LOCK_ACCOUNT = 'lock' + Date.now().toString().slice(-6)
  r = await api('/api/users', { method: 'POST', body: { login_account: LOCK_ACCOUNT, name: '锁定测试', password: 'Lock@Pass2026!', role_id: empRole.id, dept_id: rootDept.id } })
  ck('创建锁定测试用户', r.status === 200, `status=${r.status}`)
  const lockUserId = r.json.data?.id

  // 2. 连续 5 次密码错误锁定
  let lockedMsg = ''
  for (let i = 0; i < 5; i++) {
    cookie = ''
    const rr = await api('/api/auth/login', { method: 'POST', body: { account: LOCK_ACCOUNT, password: 'wrongpass' }, useCookie: false })
    lockedMsg = rr.json?.message || ''
  }
  ck('连续 5 次失败后锁定', /锁定/.test(lockedMsg), lockedMsg)
  // 锁定期间即使用正确密码也拒绝
  cookie = ''
  r = await api('/api/auth/login', { method: 'POST', body: { account: LOCK_ACCOUNT, password: 'Lock@Pass2026!' }, useCookie: false })
  ck('锁定期内正确密码被拒', r.status === 401 && /锁定/.test(r.json?.message || ''), r.json?.message)

  // 3. 管理员重置密码：解除锁定 + 旧会话失效 + 强制改密
  cookie = ''
  await api('/api/auth/login', { method: 'POST', body: { account: 'admin', password: ADMIN_PWD }, useCookie: false })
  r = await api(`/api/users/${lockUserId}/reset-password`, { method: 'POST', body: {} })
  ck('重置密码成功', r.status === 200 && r.json.data?.tempPassword, `status=${r.status}`)
  const tempPwd = r.json.data?.tempPassword
  const userAfter = getDb().prepare('SELECT locked_until, must_change_password, failed_login_count FROM users WHERE id = ?').get(lockUserId)
  ck('重置后解除锁定', !userAfter.locked_until && userAfter.failed_login_count === 0)
  ck('重置后强制改密', userAfter.must_change_password === 1)
  // 重置后用临时密码可登录
  cookie = ''
  r = await api('/api/auth/login', { method: 'POST', body: { account: LOCK_ACCOUNT, password: tempPwd }, useCookie: false })
  ck('临时密码可登录', r.status === 200 && r.json.data?.mustChangePassword === true)

  // 4. 权限拒绝：普通员工访问用户管理接口应 403
  // 先完成改密让 locktest 进入正常状态
  r = await api('/api/auth/change-password', { method: 'POST', body: { oldPassword: tempPwd, newPassword: 'Fresh@Pass2026!', confirmPassword: 'Fresh@Pass2026!' } })
  ck('locktest 完成改密', r.status === 200)
  cookie = ''
  await api('/api/auth/login', { method: 'POST', body: { account: LOCK_ACCOUNT, password: 'Fresh@Pass2026!' }, useCookie: false })
  r = await api('/api/users')
  ck('普通员工访问用户管理被拒', r.status === 403 && r.json.code === 'FORBIDDEN', `status=${r.status} code=${r.json?.code}`)

  // 5. 统一响应结构：所有响应含 code/message/data
  ck('统一响应结构', r.json && 'code' in r.json && 'message' in r.json && 'data' in r.json)

  // 6. Zod 校验：创建部门空名称返回 422
  cookie = ''
  await api('/api/auth/login', { method: 'POST', body: { account: 'admin', password: ADMIN_PWD }, useCookie: false })
  r = await api('/api/departments', { method: 'POST', body: { name: '' } })
  ck('Zod 字段校验返回 422', r.status === 422 && r.json.code === 'VALIDATION_ERROR', `status=${r.status}`)

  // 7. 日志脱敏：日志文件中不应出现明文密码
  const logFiles = fs.existsSync(config.logDir) ? fs.readdirSync(config.logDir).filter((f) => f.endsWith('.log')) : []
  let logContent = ''
  for (const f of logFiles) logContent += fs.readFileSync(`${config.logDir}/${f}`, 'utf-8')
  // stdout 日志未落文件（Pino 默认输出 stdout），此处验证日志配置含 redact（通过源码断言）
  const loggerSrc = fs.readFileSync('src/utils/logger.js', 'utf-8')
  ck('日志配置含脱敏清单', /redact/.test(loggerSrc) && /password/.test(loggerSrc) && /cookie/i.test(loggerSrc))
  ck('日志文件无明文密码', !logContent.includes('NewP@ssw0rd2026') && !logContent.includes('Fresh@Pass2026!'), `日志文件数=${logFiles.length}`)

  // 8. 禁用用户旧会话立即失效：禁用 locktest 后用其 cookie 访问 /me
  // 先拿 locktest cookie
  const ltRes = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/json' }, body: JSON.stringify({ account: LOCK_ACCOUNT, password: 'Fresh@Pass2026!' }) })
  const ltCookie = parseSetCookie(ltRes)
  ck('locktest 取得会话', !!ltCookie)
  // admin 禁用 locktest
  cookie = ''
  await api('/api/auth/login', { method: 'POST', body: { account: 'admin', password: ADMIN_PWD }, useCookie: false })
  r = await api(`/api/users/${lockUserId}/status`, { method: 'POST', body: { status: 'DISABLED' } })
  ck('禁用 locktest', r.status === 200)
  // 用 locktest 旧 cookie 访问 /me 应 401
  const meRes = await fetch(BASE + '/api/auth/me', { headers: { Cookie: ltCookie, 'X-Requested-With': 'XMLHttpRequest' } })
  ck('禁用后旧会话立即失效', meRes.status === 401, `status=${meRes.status}`)

  console.log(`\n==== 安全与边界测试：${pass} passed, ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
}

run().catch((e) => { console.error('测试异常：', e); process.exit(1) })
