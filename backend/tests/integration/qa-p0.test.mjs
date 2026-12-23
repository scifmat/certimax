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
  // 子部门：验证 ref/users、用户管理列表与编辑回显使用完整子部门名称
  await admin.req('/api/departments', { method: 'POST', body: { name: '行政人事部', parent_id: otherDept, sort_order: 1 } })
  await admin.req('/api/departments', { method: 'POST', body: { name: '技术部', parent_id: otherDept, sort_order: 2 } })
  const subAdminDept = db.prepare("SELECT id FROM departments WHERE name='行政人事部'").get().id
  const subTechDept = db.prepare("SELECT id FROM departments WHERE name='技术部'").get().id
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
      ck(`${account} ref/users 最小字段`, keys.every((k) => ['id', 'name', 'deptId', 'deptName', 'status', 'employmentStatus'].includes(k)), keys.join(','))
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

  // 子部门用户创建 / 编辑 / 列表 / 引用接口全链路
  const subCreated = await admin.req('/api/users', { method: 'POST', body: {
    login_account: 'qasub', name: '子部门用户', password: 'QaP0@Sub2026!',
    role_id: 4, dept_id: subAdminDept, employee_no: 'qasub'
  } })
  ck('创建用户指定子部门成功', subCreated.status === 200)
  const subUserId = subCreated.data?.id
  const userList1 = (await admin.req('/api/users')).data || []
  const row1 = userList1.find((u) => u.id === subUserId)
  ck('用户列表返回子部门名称', row1?.dept_name === '行政人事部', row1?.dept_name)
  const refCert1 = (await clients.qacert.req('/api/ref/users')).data || []
  ck('ref/users 返回子部门名称', refCert1.some((u) => u.id === subUserId && u.deptId === subAdminDept && u.deptName === '行政人事部'))
  const subUpdated = await admin.req(`/api/users/${subUserId}`, { method: 'PUT', body: { name: '子部门用户', dept_id: subTechDept, role_id: 4 } })
  ck('编辑用户切换子部门成功', subUpdated.status === 200)
  const row2 = ((await admin.req('/api/users')).data || []).find((u) => u.id === subUserId)
  ck('编辑后列表返回新子部门名称', row2?.dept_name === '技术部' && row2?.dept_id === subTechDept, row2?.dept_name)
  const refCert2 = (await clients.qacert.req('/api/ref/users')).data || []
  ck('编辑后 ref/users 返回新子部门名称', refCert2.some((u) => u.id === subUserId && u.deptName === '技术部'))
  // 数据范围不回归：部门负责人（总部）与普通员工（P0其他部门）均看不到子部门技术部用户
  ck('部门负责人数据范围不含子部门用户', !(await clients.qamgr.req('/api/ref/users')).data.some((u) => u.id === subUserId))
  ck('普通员工数据范围不含子部门用户', !(await clients.qaemp.req('/api/ref/users')).data.some((u) => u.id === subUserId))

  console.log(`\nP0-01 回归结果：${pass} passed / ${fail} failed`)
  if (fail) process.exitCode = 1
}
run().catch((e) => { console.error('测试异常', e); process.exit(1) })
