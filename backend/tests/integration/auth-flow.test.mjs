// 认证闭环集成测试：登录 → 强制改密拦截 → 改密 → 重新登录 → 权限接口 → 会话失效 → 超管保护。
// 运行前确保后端已启动（npm run dev），且处于已初始化状态。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { config } from '../../src/config/index.js'
import { getDb } from '../../src/db/index.js'

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000'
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

async function api(path, { method = 'GET', body, useCookie = true } = {}) {
  const headers = { 'X-Requested-With': 'XMLHttpRequest' }
  if (body) headers['Content-Type'] = 'application/json'
  if (useCookie && cookie) headers['Cookie'] = cookie
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined })
  const sc = parseSetCookie(res)
  if (sc) cookie = sc
  let json = null
  try { json = await res.json() } catch { /* ignore */ }
  return { status: res.status, json }
}

async function run() {
  // 读取初始密码：优先环境变量（测试用固定密码初始化），否则读 bootstrap 文件
  const account = process.env.INIT_ADMIN_ACCOUNT || 'admin'
  let initialPwd = process.env.INIT_ADMIN_PASSWORD || ''
  if (!initialPwd) {
    const bootstrap = fs.readFileSync(config.bootstrapPasswordFile, 'utf-8')
    initialPwd = bootstrap.match(/密码：(\S+)/)[1]
  }
  console.log(`初始管理员 ${account} / ${initialPwd}\n`)

  // 1. 登录（初始密码）
  let r = await api('/api/auth/login', { method: 'POST', body: { account, password: initialPwd }, useCookie: false })
  ck('登录成功', r.status === 200 && r.json.code === 0, `status=${r.status}`)
  ck('返回 mustChangePassword', r.json.data?.mustChangePassword === true)
  ck('返回权限码集合', Array.isArray(r.json.data?.me?.permissions) && r.json.data.me.permissions.length > 0, `perms=${r.json.data?.me?.permissions?.length}`)
  ck('登录响应含非空 lastLoginAt', !!r.json.data?.me?.lastLoginAt && !Number.isNaN(Date.parse(r.json.data.me.lastLoginAt)), r.json.data?.me?.lastLoginAt)
  ck('已设置会话 Cookie', !!cookie)

  // 2. 强制改密拦截：访问用户列表应 403 PASSWORD_CHANGE_REQUIRED
  r = await api('/api/users')
  ck('强制改密拦截', r.status === 403 && r.json.code === 'PASSWORD_CHANGE_REQUIRED', `status=${r.status} code=${r.json.code}`)

  // 3. 获取本人信息（改密状态下放行）
  r = await api('/api/auth/me')
  ck('改密状态下可获取本人信息', r.status === 200 && r.json.data.account === account)
  ck('/me 返回非空 lastLoginAt', !!r.json.data?.lastLoginAt && !Number.isNaN(Date.parse(r.json.data.lastLoginAt)), r.json.data?.lastLoginAt)

  // 4. 改密（新密码满足策略）
  const newPwd = 'NewP@ssw0rd2026'
  r = await api('/api/auth/change-password', { method: 'POST', body: { oldPassword: initialPwd, newPassword: newPwd, confirmPassword: newPwd } })
  ck('修改密码成功', r.status === 200 && r.json.code === 0, `msg=${r.json?.message}`)

  // 5. 旧会话失效：用旧 cookie 访问 /me 应 401
  r = await api('/api/auth/me')
  ck('改密后旧会话失效', r.status === 401, `status=${r.status}`)

  // 6. 用新密码重新登录
  cookie = ''
  r = await api('/api/auth/login', { method: 'POST', body: { account, password: newPwd }, useCookie: false })
  ck('新密码登录成功', r.status === 200 && r.json.data?.mustChangePassword === false, `status=${r.status}`)
  ck('首次改密重登后 /me 最近登录非空', !!r.json.data?.me?.lastLoginAt && !Number.isNaN(Date.parse(r.json.data.me.lastLoginAt)), r.json.data?.me?.lastLoginAt)
  const dbLastLogin = getDb().prepare('SELECT last_login_at, last_login_ip FROM users WHERE login_account = ?').get(account)
  ck('users.last_login_at 已更新', !!dbLastLogin?.last_login_at && !Number.isNaN(Date.parse(dbLastLogin.last_login_at)), dbLastLogin?.last_login_at)

  // 7. 访问用户/部门/角色接口
  r = await api('/api/users')
  ck('用户列表可访问', r.status === 200 && Array.isArray(r.json.data) && r.json.data.length >= 1, `count=${r.json.data?.length}`)
  r = await api('/api/departments/tree')
  ck('部门树可访问', r.status === 200 && Array.isArray(r.json.data) && r.json.data.length >= 1)
  r = await api('/api/roles')
  ck('角色列表可访问', r.status === 200 && r.json.data.length === 4, `count=${r.json.data?.length}`)

  // 8. 写接口缺少 X-Requested-With 应被拒
  const resNoHeader = await fetch(BASE + '/api/departments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ name: '测试部门' })
  })
  ck('写接口要求自定义头', resNoHeader.status === 403, `status=${resNoHeader.status}`)

  // 9. 创建部门 → 创建用户 → 创建角色
  r = await api('/api/departments', { method: 'POST', body: { name: '研发部', sort_order: 1 } })
  ck('创建部门', r.status === 200 && r.json.data?.id, `id=${r.json.data?.id}`)
  const deptId = r.json.data?.id

  r = await api('/api/roles', { method: 'POST', body: { code: 'AUDITOR', name: '审计员', data_scope: 'SELF', permissions: ['dashboard:view', 'credential:view'] } })
  ck('创建角色', r.status === 200 && r.json.data?.code === 'AUDITOR')
  const roleId = r.json.data?.id

  r = await api('/api/users', { method: 'POST', body: { login_account: 'alice', name: '爱丽丝', password: 'Qw9#Strong7', role_id: roleId, dept_id: deptId } })
  ck('创建用户', r.status === 200 && r.json.data?.login_account === 'alice')
  const userId = r.json.data?.id

  // 10. 超管保护：最后一个超管不可禁用/取消超管
  const adminId = getDb().prepare("SELECT id FROM users WHERE login_account = 'admin'").get().id
  r = await api(`/api/users/${adminId}/status`, { method: 'POST', body: { status: 'DISABLED' } })
  ck('禁用最后一个超管被拒', r.status === 409, `status=${r.status} msg=${r.json?.message}`)
  r = await api(`/api/users/${adminId}/super`, { method: 'POST', body: { flag: false } })
  ck('取消最后一个超管标记被拒', r.status === 409, `status=${r.status}`)

  // 11. 禁用用户后会话失效
  const aliceLogin = await api('/api/auth/login', { method: 'POST', body: { account: 'alice', password: 'Qw9#Strong7' }, useCookie: false })
  ck('新用户可登录（强制改密）', aliceLogin.status === 200, `status=${aliceLogin.status}`)
  // 用 alice 的 cookie
  cookie = parseSetCookie(await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/json' }, body: JSON.stringify({ account: 'alice', password: 'Qw9#Strong7' }) })) || ''
  // 回到 admin 会话
  cookie = ''
  r = await api('/api/auth/login', { method: 'POST', body: { account, password: newPwd }, useCookie: false })
  r = await api(`/api/users/${userId}/status`, { method: 'POST', body: { status: 'DISABLED' } })
  ck('禁用用户成功', r.status === 200, `status=${r.status}`)
  // 用 alice 的旧 cookie 访问
  const aliceDbSession = getDb().prepare('SELECT token_hash FROM sessions WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(userId)
  // 直接验证会话已被撤销（revoked_at 非空）
  const revoked = getDb().prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND revoked_at IS NOT NULL').get(userId).n
  ck('禁用后会话被撤销', revoked >= 1, `revoked=${revoked}`)

  // 12. 登录失败锁定（alice 已禁用，改用新建的普通用户）
  // 略：锁定逻辑已在单元测试覆盖

  console.log(`\n==== 认证闭环集成测试：${pass} passed, ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
}

run().catch((e) => { console.error('测试异常：', e); process.exit(1) })
