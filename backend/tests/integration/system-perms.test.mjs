// 系统管理权限边界回归：仅 SYS_ADMIN 角色可持有/行使；历史误配在启动时幂等清理且不越权。
import { getDb } from '../../src/db/index.js'
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000'
const INIT_PWD = process.env.INIT_ADMIN_PASSWORD || 'Init@Pass2026!X'
const SYSTEM_PERMS = ['user:manage', 'dept:manage', 'role:manage', 'alert:manage', 'secret:grant', 'audit:view', 'backup:manage', 'config:manage']
let pass = 0, fail = 0
const ck = (n, c, d = '') => { if (c) { pass++; console.log('ok  ', n, d ? '→ ' + d : '') } else { fail++; console.log('FAIL', n, d ? '→ ' + d : '') } }
function makeClient() {
  let cookie = ''
  return {
    async req(path, { method = 'GET', body } = {}) {
      const h = { 'X-Requested-With': 'XMLHttpRequest' }
      if (body !== undefined) h['Content-Type'] = 'application/json'
      if (cookie) h.Cookie = cookie
      const res = await fetch(BASE + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined })
      const sc = res.headers.get('set-cookie'); if (sc) { const m = sc.match(/certimax_session=([^;]+)/); if (m) cookie = `certimax_session=${m[1]}` }
      return { status: res.status, json: (await res.json().catch(() => null)) }
    }
  }
}
async function loginAndPass(c, account, password, np) {
  let r = await c.req('/api/auth/login', { method: 'POST', body: { account, password } })
  if (r.status === 200 && r.json?.data?.mustChangePassword) {
    await c.req('/api/auth/change-password', { method: 'POST', body: { oldPassword: password, newPassword: np, confirmPassword: np } })
    r = await c.req('/api/auth/login', { method: 'POST', body: { account, password: np } })
  }
  return r
}
async function run() {
  const db = getDb()
  const admin = makeClient()
  await loginAndPass(admin, 'admin', INIT_PWD, 'SysP@ss2026!X')
  const certRole = db.prepare("SELECT id FROM roles WHERE code='CERT_ADMIN'").get()
  const rootDept = db.prepare('SELECT id FROM departments WHERE parent_id IS NULL ORDER BY id LIMIT 1').get().id

  // 1) 角色权限配置禁止把系统管理权限分配给非 SYS_ADMIN 角色
  let r = await admin.req(`/api/roles/${certRole.id}`, { method: 'PUT', body: {
    name: '证书管理员', description: '测试', data_scope: 'ALL', permissions: ['dashboard:view', 'secret:grant']
  } })
  ck('编辑角色勾选 secret:grant 被拒', r.status === 422, `status=${r.status} msg=${r.json?.message}`)
  r = await admin.req('/api/roles', { method: 'POST', body: {
    code: 'CUSTOM_ADMIN', name: '自定义管理员', data_scope: 'SELF', permissions: ['user:manage']
  } })
  ck('新建角色勾选 user:manage 被拒', r.status === 422, `status=${r.status}`)

  // 2) 创建证书管理员并授权 secret:view（可通过授权页查看敏感信息）
  await admin.req('/api/users', { method: 'POST', body: {
    login_account: 'syscert', name: '证书管理员', password: 'Cert@Pass2026!', role_id: certRole.id, dept_id: rootDept
  } })
  const cert = makeClient()
  await loginAndPass(cert, 'syscert', 'Cert@Pass2026!', 'CertNew@2026!')
  await admin.req('/api/secret-grants', { method: 'POST', body: { type: 'ROLE', targetId: certRole.id, grant: true, reason: '测试授权' } })
  const certMe = (await cert.req('/api/auth/me')).json.data
  ck('证书管理员授权后可查看敏感信息', certMe.canViewSecret === true)
  ck('证书管理员无系统管理权限码', SYSTEM_PERMS.every((p) => !certMe.permissions.includes(p)), certMe.permissions.filter((p) => SYSTEM_PERMS.includes(p)).join(',') || 'none')

  // 3) 模拟历史误配：直接向 role_permissions 写入全部系统管理权限码，验证仍不可越权
  const ins = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_code) VALUES (?, ?)')
  for (const p of SYSTEM_PERMS) ins.run(certRole.id, p)
  const pollutedMe = (await cert.req('/api/auth/me')).json.data
  ck('/me 过滤非超管的系统管理权限码', SYSTEM_PERMS.every((p) => !pollutedMe.permissions.includes(p)))
  const endpoints = [
    ['/api/users', 'user:manage'], ['/api/departments/tree', 'dept:manage'], ['/api/roles', 'role:manage'],
    ['/api/alerts', 'alert:manage'], ['/api/secret-grants', 'secret:grant'], ['/api/audit', 'audit:view'],
    ['/api/backups', 'backup:manage'], ['/api/config', 'config:manage']
  ]
  for (const [path, perm] of endpoints) {
    const res = await cert.req(path)
    ck(`历史误配 ${perm} 仍拒绝 ${path}`, res.status === 403, `status=${res.status}`)
  }
  const forbiddenAudit = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='FORBIDDEN' AND result='FAIL' AND actor_account='syscert'").get().n
  ck('越权尝试写审计', forbiddenAudit >= endpoints.length, `count=${forbiddenAudit}`)

  // 4) 重启幂等清理：seedBaseData 清理非 SYS_ADMIN 角色的系统管理权限码
  const { seedBaseData } = await import('../../src/db/seeds.js')
  seedBaseData()
  const remaining = db.prepare(`SELECT permission_code FROM role_permissions WHERE role_id=? AND permission_code IN (${SYSTEM_PERMS.map(() => '?').join(',')})`)
    .all(certRole.id, ...SYSTEM_PERMS).map((x) => x.permission_code)
  ck('启动种子幂等清理系统管理权限码', remaining.length === 0, remaining.join(',') || 'none')
  const sysPerms = db.prepare("SELECT permission_code FROM role_permissions WHERE role_id=(SELECT id FROM roles WHERE code='SYS_ADMIN')").all().map((x) => x.permission_code)
  ck('SYS_ADMIN 系统管理权限完整', SYSTEM_PERMS.every((p) => sysPerms.includes(p)))

  console.log(`\n系统管理权限边界回归结果：${pass} passed / ${fail} failed`)
  if (fail) process.exitCode = 1
}
run().catch((e) => { console.error('测试异常', e); process.exit(1) })
