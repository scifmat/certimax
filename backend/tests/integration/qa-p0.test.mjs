// QA 报告 P0-01 回归：只读引用数据接口权限与最小字段、管理接口权限不变。
import { getDb } from '../../src/db/index.js'
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000'
const INIT_PWD = process.env.INIT_ADMIN_PASSWORD || 'Init@Pass2026!X'
let pass = 0, fail = 0
const ck = (n, c, d = '') => { if (c) { pass++; console.log('ok  ', n, d ? '→ ' + d : '') } else { fail++; console.log('FAIL', n, d ? '→ ' + d : '') } }
function client() {
  let cookie = ''
  return {
    get cookie() { return cookie },
    async req(path, { method = 'GET', body } = {}) {
      const h = { 'X-Requested-With': 'XMLHttpRequest' }
      if (body !== undefined) h['Content-Type'] = 'application/json'
      if (cookie) h.Cookie = cookie
      const r = await fetch(BASE + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined })
      const sc = r.headers.get('set-cookie'); if (sc) { const m = sc.match(/certimax_session=([^;]+)/); if (m) cookie = `certimax_session=${m[1]}` }
      return { status: r.status, data: (await r.json().catch(() => null))?.data }
    }
  }
}
async function login(c, account, password, np) {
  let r = await c.req('/api/auth/login', { method: 'POST', body: { account, password } })
  if (r.status === 200 && (await (await fetch(BASE + '/api/auth/me', { headers: { Cookie: c.cookie } })).json()).data?.mustChangePassword) {
    await c.req('/api/auth/change-password', { method: 'POST', body: { oldPassword: password, newPassword: np, confirmPassword: np } })
    r = await c.req('/api/auth/login', { method: 'POST', body: { account, password: np } })
  }
  return r
}
async function run() {
  const db = getDb()
  const admin = client()
  await login(admin, 'admin', INIT_PWD, 'QaP0@Root2026!')
  const me = (await admin.req('/api/auth/me')).data
  await admin.req('/api/departments', { method: 'POST', body: { name: 'P0其他部门', parent_id: null, sort_order: 9 } })
  const otherDept = db.prepare("SELECT id FROM departments WHERE name='P0其他部门'").get().id
  const users = [
    ['qacert', '证书管理员', 2, me.dept.id, 'QaP0@Cert2026!'],
    ['qamgr', '负责人', 3, me.dept.id, 'QaP0@Mgr2026!'],
    ['qaemp', '员工', 4, otherDept, 'QaP0@Emp2026!']
  ]
  const clients = {}
  for (const [account, name, roleId, deptId, pwd] of users) {
    await admin.req('/api/users', { method: 'POST', body: { login_account: account, name, password: pwd, role_id: roleId, dept_id: deptId, employee_no: account } })
    const c = client()
    await login(c, account, pwd, pwd.replace('QaP0', 'QaP0New'))
    clients[account] = c
    ck(`${account} 登录`, true)
  }

  // 只读引用接口：所有登录角色可访问
  for (const [account, c] of Object.entries(clients)) {
    const r = await c.req('/api/ref/users')
    ck(`${account} 可读 ref/users`, r.status === 200, `status=${r.status}`)
    if (r.status === 200) {
      const keys = Object.keys(r.data[0] || {})
      ck(`${account} ref/users 最小字段`, keys.every((k) => ['id', 'name', 'deptId', 'status', 'employmentStatus'].includes(k)), keys.join(','))
      ck(`${account} ref/users 无敏感字段`, !keys.some((k) => /login|password|phone|email|account/i.test(k)))
    }
    const t = await c.req('/api/ref/departments/tree')
    ck(`${account} 可读 ref/departments/tree`, t.status === 200, `status=${t.status}`)
  }
  // 管理接口权限不变
  for (const [account, c] of Object.entries(clients)) {
    ck(`${account} 管理接口 /users 仍403`, (await c.req('/api/users')).status === 403)
    ck(`${account} 管理接口 /departments/tree 仍403`, (await c.req('/api/departments/tree')).status === 403)
  }
  // 数据范围：证书管理员全部；部门负责人本部门树；员工本人/本部门
  const certUsers = (await clients.qacert.req('/api/ref/users')).data
  const mgrUsers = (await clients.qamgr.req('/api/ref/users')).data
  const empUsers = (await clients.qaemp.req('/api/ref/users')).data
  ck('证书管理员引用用户=全部', certUsers.length >= 4, `count=${certUsers.length}`)
  ck('部门负责人引用用户不含其他部门', !mgrUsers.some((u) => u.deptId === otherDept), `count=${mgrUsers.length}`)
  ck('普通员工引用用户仅限本人/本部门', empUsers.every((u) => u.deptId === otherDept), `count=${empUsers.length}`)
  const certDepts = (await clients.qacert.req('/api/ref/departments/tree')).data
  const empDepts = (await clients.qaemp.req('/api/ref/departments/tree')).data
  ck('证书管理员引用部门=全部', certDepts.length >= 2, `count=${certDepts.length}`)
  ck('普通员工引用部门仅本部门', empDepts.length === 1, `count=${empDepts.length}`)

  console.log(`\nP0-01 回归结果：${pass} passed / ${fail} failed`)
  if (fail) process.exitCode = 1
}
run().catch((e) => { console.error('测试异常', e); process.exit(1) })
