// 阶段 2 凭证台账集成测试：四类录入/校验/状态/归档恢复/变更历史/数据范围/权限/并发/批量。
// 前置：独立数据目录后端已启动（CERTIMAX_DATA_DIR 指向临时库），已用固定密码初始化。
import { getDb } from '../../src/db/index.js'

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000'
const INIT_PWD = process.env.INIT_ADMIN_PASSWORD || 'Init@Pass2026!X'
let pass = 0, fail = 0
const ck = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('ok  ', name, detail ? '→ ' + detail : '') }
  else { fail++; console.log('FAIL', name, detail ? '→ ' + detail : '') }
}

function makeClient() {
  let cookie = ''
  return {
    get cookie() { return cookie },
    async req(path, { method = 'GET', body, headers = {} } = {}) {
      const h = { 'X-Requested-With': 'XMLHttpRequest', ...headers }
      if (body) h['Content-Type'] = 'application/json'
      if (cookie) h['Cookie'] = cookie
      const res = await fetch(BASE + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined })
      const sc = res.headers.get('set-cookie')
      if (sc) { const m = sc.match(/certimax_session=([^;]+)/); if (m) cookie = `certimax_session=${m[1]}` }
      let json = null; try { json = await res.json() } catch {}
      return { status: res.status, json }
    }
  }
}

async function loginAndPass(client, account, password) {
  const r = await client.req('/api/auth/login', { method: 'POST', body: { account, password } })
  if (r.status === 200 && r.json.data?.mustChangePassword) {
    const np = 'Cred@Pass2026!X'
    await client.req('/api/auth/change-password', { method: 'POST', body: { oldPassword: password, newPassword: np, confirmPassword: np } })
    return await client.req('/api/auth/login', { method: 'POST', body: { account, password: np } })
  }
  return r
}

async function run() {
  const admin = makeClient()
  let r = await loginAndPass(admin, 'admin', INIT_PWD)
  ck('admin 登录', r.status === 200, `status=${r.status}`)

  // 准备部门树：根部门下建 工程部、市场部
  const tree = (await admin.req('/api/departments/tree')).json.data
  const rootId = tree[0].id
  r = await admin.req('/api/departments', { method: 'POST', body: { name: '工程部', parent_id: rootId } })
  const engDept = r.json.data?.id
  r = await admin.req('/api/departments', { method: 'POST', body: { name: '市场部', parent_id: rootId } })
  const mktDept = r.json.data?.id
  ck('创建测试部门', !!engDept && !!mktDept, `工程部=${engDept} 市场部=${mktDept}`)

  // 准备角色：DEPT_MANAGER、EMPLOYEE 内置角色 id
  const roles = (await admin.req('/api/roles')).json.data
  const mgrRole = roles.find((x) => x.code === 'DEPT_MANAGER').id
  const empRole = roles.find((x) => x.code === 'EMPLOYEE').id

  // 准备用户：部门负责人(工程部)、普通员工(工程部)、另一部门员工(市场部)
  // 用时间戳后缀保证账号唯一，可重复运行
  const stamp = Date.now().toString().slice(-6)
  const mgrAcc = 'mgr' + stamp, empAcc = 'emp' + stamp, emp2Acc = 'emp2' + stamp
  const testPwd = 'User@Pass2026!'
  async function createUser(account, roleId, deptId) {
    const rr = await admin.req('/api/users', { method: 'POST', body: { login_account: account, name: account, password: testPwd, role_id: roleId, dept_id: deptId } })
    return { id: rr.json.data?.id, account }
  }
  const mgrU = await createUser(mgrAcc, mgrRole, engDept)
  const empU = await createUser(empAcc, empRole, engDept)
  const emp2U = await createUser(emp2Acc, empRole, mktDept)
  const mgrId = mgrU.id, empId = empU.id, emp2Id = emp2U.id
  ck('创建测试用户', !!mgrId && !!empId && !!emp2Id, `${mgrAcc}/${empAcc}/${emp2Acc}`)

  const adminId = getDb().prepare("SELECT id FROM users WHERE login_account='admin'").get().id
  const rootDept = rootId

  // ---------- 四类凭证完整录入 ----------
  const base = (cat, sub, name, extra = {}) => ({
    category: cat, subcategory: sub, name,
    owner_user_id: adminId, owner_dept_id: rootDept, expiry_date: '2027-06-30', tags: ['测试'], ...extra
  })
  const q = await admin.req('/api/credentials', { method: 'POST', body: base('QUALIFICATION', 'BIZ_QUALIFICATION', '营业执照', { certificate_number: '91310000MA1FL12345', original_location: '档案柜A-3' }) })
  ck('新建资质证照', q.status === 200 && q.json.data?.name === '营业执照', `status=${q.status}`)
  const qId = q.json.data?.id

  const p = await admin.req('/api/credentials', { method: 'POST', body: base('PERSONAL', 'EDUCATION', '本科学历证', { holder_name: '管理员', education_level: '本科', certificate_number: 'EDU001' }) })
  ck('新建员工个人证书(学历)', p.status === 200, `status=${p.status} ${JSON.stringify(p.json?.data?.errors||'')}`)
  const pId = p.json.data?.id

  const ca = await admin.req('/api/credentials', { method: 'POST', body: base('CA', 'SSL_TLS', '官网SSL证书', { ca_brand: 'DigiCert', certificate_serial: 'SERIAL123', private_key_location: '服务器密钥库', covered_domains: 'example.com' }) })
  ck('新建CA证书(SSL)', ca.status === 200, `status=${ca.status}`)
  const caId = ca.json.data?.id

  const pf = await admin.req('/api/credentials', { method: 'POST', body: base('PLATFORM', 'GOV_PLATFORM', '电子税务局', { platform_name: '电子税务局', account_identifier: 'tax_admin', account_type: '主账号', permission_level: '高', mfa_enabled: true, account_owner_user_id: adminId }) })
  ck('新建平台账号', pf.status === 200, `status=${pf.status}`)
  const pfId = pf.json.data?.id

  // ---------- 计算状态 ----------
  const detail = (await admin.req(`/api/credentials/${qId}`)).json.data
  ck('详情含计算状态', detail?.state && 'display' in detail.state && 'daysLeft' in detail.state, JSON.stringify(detail?.state?.display))

  // ---------- 条件必填/互斥 ----------
  r = await admin.req('/api/credentials', { method: 'POST', body: base('PERSONAL', 'EDUCATION', '缺学历层次', { holder_name: '张三' }) })
  ck('学历类缺 education_level 被拒', r.status === 422, `status=${r.status}`)
  r = await admin.req('/api/credentials', { method: 'POST', body: { ...base('QUALIFICATION', 'BIZ_QUALIFICATION', '互斥测试'), is_long_term: true } })
  ck('长期有效与到期日互斥被拒', r.status === 422, `status=${r.status}`)
  r = await admin.req('/api/credentials', { method: 'POST', body: { ...base('QUALIFICATION', 'BIZ_QUALIFICATION', '长期有效OK'), is_long_term: true, expiry_date: null } })
  ck('长期有效无到期日可建', r.status === 200, `status=${r.status}`)

  // ---------- 平台账号唯一性 ----------
  r = await admin.req('/api/credentials', { method: 'POST', body: base('PLATFORM', 'GOV_PLATFORM', '重复账号', { platform_name: '电子税务局', account_identifier: 'tax_admin', account_type: '主账号', permission_level: '高', mfa_enabled: true, account_owner_user_id: adminId }) })
  ck('平台账号重复被拒', r.status === 422 && /已存在/.test(JSON.stringify(r.json?.data)), `status=${r.status}`)

  // ---------- CA 指纹/PIN 提示校验 ----------
  r = await admin.req('/api/credentials', { method: 'POST', body: base('CA', 'ORG_CA', '指纹非法', { ca_brand: 'CFCA', certificate_serial: 'X', private_key_location: '柜子', fingerprint_sha256: 'abc' }) })
  ck('CA指纹非法被拒', r.status === 422, `status=${r.status}`)
  r = await admin.req('/api/credentials', { method: 'POST', body: base('CA', 'ORG_CA', 'PIN明文', { ca_brand: 'CFCA', certificate_serial: 'Y', private_key_location: '柜子', pin_password_hint: '123456' }) })
  ck('疑似PIN明文被拒', r.status === 422, `status=${r.status}`)

  // ---------- 列表分页/搜索/筛选/排序 ----------
  r = await admin.req('/api/credentials?page=1&pageSize=20')
  ck('列表分页', r.status === 200 && r.json.data.total >= 5 && Array.isArray(r.json.data.items), `total=${r.json.data?.total}`)
  r = await admin.req('/api/credentials?keyword=营业执照')
  ck('搜索命中', r.status === 200 && r.json.data.items.some((x) => x.name === '营业执照'))
  r = await admin.req('/api/credentials?category=PLATFORM')
  ck('分类筛选', r.status === 200 && r.json.data.items.every((x) => x.category === 'PLATFORM'))

  // ---------- 编辑 + 变更历史 + 并发 ----------
  const beforeEdit = (await admin.req(`/api/credentials/${qId}`)).json.data
  r = await admin.req(`/api/credentials/${qId}`, { method: 'PUT', body: { name: '营业执照(改)', updated_at: beforeEdit.updated_at } })
  ck('编辑成功', r.status === 200, `status=${r.status}`)
  r = await admin.req(`/api/credentials/${qId}/change-logs`)
  ck('变更历史留痕', r.status === 200 && r.json.data.some((l) => l.field_name === '凭证名称'), `count=${r.json.data?.length}`)
  // 并发：用过期 updated_at 再改
  r = await admin.req(`/api/credentials/${qId}`, { method: 'PUT', body: { name: '并发覆盖', updated_at: '2000-01-01T00:00:00.000Z' } })
  ck('并发编辑返回409', r.status === 409, `status=${r.status}`)

  // ---------- 归档/恢复 ----------
  r = await admin.req(`/api/credentials/${qId}/archive`, { method: 'POST', body: { reason: '到期注销' } })
  ck('归档成功', r.status === 200 && r.json.data.lifecycle === 'ARCHIVED', `status=${r.status}`)
  r = await admin.req('/api/credentials')
  ck('归档后不在默认列表', !r.json.data.items.some((x) => x.id === qId))
  r = await admin.req(`/api/credentials/${qId}/restore`, { method: 'POST', body: {} })
  ck('恢复成功且状态重算', r.status === 200 && r.json.data.lifecycle === 'ACTIVE', `status=${r.status}`)

  // ---------- 数据范围：DEPT_TREE / SELF ----------
  const mgr = makeClient(); await loginAndPass(mgr, mgrAcc, testPwd)
  const emp = makeClient(); await loginAndPass(emp, empAcc, testPwd)
  const emp2 = makeClient(); await loginAndPass(emp2, emp2Acc, testPwd)

  // 建一条归属工程部的凭证（admin 建）
  const deptCred = await admin.req('/api/credentials', { method: 'POST', body: base('QUALIFICATION', 'BIZ_QUALIFICATION', '工程部资质', { owner_user_id: mgrId, owner_dept_id: engDept }) })
  const deptCredId = deptCred.json.data?.id
  // 建一条归属市场部的凭证
  const mktCred = await admin.req('/api/credentials', { method: 'POST', body: base('QUALIFICATION', 'BIZ_QUALIFICATION', '市场部资质', { owner_user_id: emp2Id, owner_dept_id: mktDept }) })
  const mktCredId = mktCred.json.data?.id

  r = await mgr.req('/api/credentials')
  ck('部门负责人看到本部门树凭证', r.status === 200 && r.json.data.items.some((x) => x.id === deptCredId), `count=${r.json.data?.total}`)
  ck('部门负责人看不到其他部门', !r.json.data.items.some((x) => x.id === mktCredId))
  r = await mgr.req(`/api/credentials/${mktCredId}`)
  ck('部门负责人越权详情404', r.status === 404, `status=${r.status}`)

  r = await emp.req('/api/credentials')
  ck('普通员工仅看到本人相关', r.status === 200 && r.json.data.items.every((x) => x.owner_user_id === empId || x.custodian_user_id === empId || x.account_owner_user_id === empId), `count=${r.json.data?.total}`)
  r = await emp.req(`/api/credentials/${deptCredId}`)
  ck('普通员工越权详情404', r.status === 404 || deptCredId === undefined, `status=${r.status}`)

  // ---------- 权限拒绝 ----------
  r = await emp.req('/api/credentials', { method: 'POST', body: base('QUALIFICATION', 'BIZ_QUALIFICATION', '员工新建') })
  ck('普通员工无新建权限403', r.status === 403, `status=${r.status}`)
  r = await mgr.req('/api/credentials', { method: 'POST', body: base('QUALIFICATION', 'BIZ_QUALIFICATION', '负责人新建') })
  ck('部门负责人无新建权限403', r.status === 403, `status=${r.status}`)

  // ---------- 批量越权整批拒绝 ----------
  r = await mgr.req('/api/credentials/batch/archive', { method: 'POST', body: { ids: [deptCredId, mktCredId], reason: '批量测试' } })
  ck('批量含越权项整批拒绝', r.status === 409 || r.status === 403, `status=${r.status}`)
  // 合法批量（用 admin，部门负责人无 archive 权限是正确行为）
  const deptCred2 = await admin.req('/api/credentials', { method: 'POST', body: base('QUALIFICATION', 'BIZ_QUALIFICATION', '工程部资质2', { owner_user_id: mgrId, owner_dept_id: engDept }) })
  r = await admin.req('/api/credentials/batch/archive', { method: 'POST', body: { ids: [deptCredId, deptCred2.json.data.id], reason: '批量归档' } })
  ck('合法批量归档成功', r.status === 200 && r.json.data.success === 2, `status=${r.status}`)

  // ---------- 批量转移 ----------
  r = await admin.req('/api/credentials/batch/transfer', { method: 'POST', body: { ids: [pId], owner_user_id: empId } })
  ck('批量转移归属人', r.status === 200, `status=${r.status}`)

  console.log(`\n==== 阶段2凭证集成测试：${pass} passed, ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
}

run().catch((e) => { console.error('测试异常：', e); process.exit(1) })
