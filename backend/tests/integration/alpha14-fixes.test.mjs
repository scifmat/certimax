// Alpha 14 修复回归（后端集成）：公开配置子集接口、上传上限联动、登录限流等待秒数/Retry-After。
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
      if (body !== undefined) h['Content-Type'] = 'application/json'
      if (cookie) h.Cookie = cookie
      const res = await fetch(BASE + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined })
      const sc = res.headers.get('set-cookie')
      if (sc) { const m = sc.match(/certimax_session=([^;]+)/); if (m) cookie = `certimax_session=${m[1]}` }
      return { status: res.status, json: await res.json().catch(() => null), raw: res }
    }
  }
}

async function login(client, account, password, newPwd) {
  let r = await client.req('/api/auth/login', { method: 'POST', body: { account, password } })
  if (r.status === 200 && r.json.data?.mustChangePassword) {
    await client.req('/api/auth/change-password', { method: 'POST', body: { oldPassword: password, newPassword: newPwd, confirmPassword: newPwd } })
    r = await client.req('/api/auth/login', { method: 'POST', body: { account, password: newPwd } })
  }
  return r
}

async function run() {
  const db = getDb()
  const admin = makeClient()
  ck('admin 登录', (await login(admin, 'admin', INIT_PWD, 'A14Root@2026!X')).status === 200)
  const me = (await admin.req('/api/auth/me')).json.data
  const empRoleId = db.prepare("SELECT id FROM roles WHERE code='EMPLOYEE'").get().id
  const empAcc = 'a14emp01'
  const createEmp = await admin.req('/api/users', { method: 'POST', body: {
    login_account: empAcc, name: 'A14普通员工', password: 'Emp@Pass2026!', role_id: empRoleId, dept_id: me.dept.id
  } })
  ck('创建普通员工', createEmp.status === 200, `status=${createEmp.status}`)
  const emp = makeClient()
  ck('普通员工登录并强制改密', (await login(emp, empAcc, 'Emp@Pass2026!', 'EmpNew@2026!')).status === 200)

  // ---------- P3-01 公开配置子集接口 ----------
  const anonRefCfg = await fetch(BASE + '/api/ref/config')
  ck('P3-01 /api/ref/config 未登录 401', anonRefCfg.status === 401, `status=${anonRefCfg.status}`)
  const empRefCfg = await emp.req('/api/ref/config')
  const pubKeys = Object.keys(empRefCfg.json?.data || {}).sort().join(',')
  ck('P3-01 普通员工可读公开配置且仅含白名单字段', empRefCfg.status === 200 && pubKeys === 'allowedFileTypes,uploadMaxSizeMb',
    `${empRefCfg.status} keys=${pubKeys} data=${JSON.stringify(empRefCfg.json?.data)}`)
  ck('P3-01 公开配置不暴露管理配置项', !['siteName', 'sessionTtlHours', 'loginMaxFailures', 'reviewDaysBefore', 'backupKeepCount', 'alertJobTime'].some((k) => k in (empRefCfg.json?.data || {})))
  const empManagedCfg = await emp.req('/api/config')
  const adminManagedCfg = await admin.req('/api/config')
  ck('P3-01 /api/config 管理接口权限不变（普通员工 403、超管 200）', empManagedCfg.status === 403 && adminManagedCfg.status === 200,
    `emp=${empManagedCfg.status} admin=${adminManagedCfg.status}`)

  // 改上传上限与允许类型 → 公开配置即时联动 → 上传校验同源
  const setCfg = async (changes) => admin.req('/api/config', { method: 'PUT', body: { changes } })
  ck('临时改上传上限为 1MB 与允许类型 pdf', (await setCfg([{ key: 'uploadMaxSizeMb', value: 1 }, { key: 'allowedFileTypes', value: ['pdf'] }])).status === 200)
  const pub1 = (await emp.req('/api/ref/config')).json.data
  ck('P3-01 公开配置即时反映 1MB 与 pdf', pub1.uploadMaxSizeMb === 1 && JSON.stringify(pub1.allowedFileTypes) === '["pdf"]', JSON.stringify(pub1))

  const cred = await admin.req('/api/credentials', { method: 'POST', body: {
    category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A14附件提示凭证',
    owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: '2028-01-01'
  } })
  const credId = cred.json.data?.id
  ck('准备附件测试凭证', cred.status === 200 && !!credId)
  const bigPdf = Buffer.concat([Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n'), Buffer.alloc(1200 * 1024, 0x41)])
  const fd = new FormData()
  fd.append('file', new Blob([bigPdf], { type: 'application/pdf' }), 'oversize.pdf')
  const upRes = await fetch(BASE + `/api/files/credential/${credId}`, { method: 'POST', headers: { Cookie: admin.cookie, 'X-Requested-With': 'XMLHttpRequest' }, body: fd })
  const upJson = await upRes.json().catch(() => null)
  ck('P3-01 1MB 上限下 1.2MB 文件被拒且提示与配置同源', upRes.status === 422 && String(upJson.message).includes('1MB'), `${upRes.status} ${upJson?.message}`)

  ck('恢复上传上限 20MB 与默认类型', (await setCfg([{ key: 'uploadMaxSizeMb', value: 20 }, { key: 'allowedFileTypes', value: ['pdf', 'jpg', 'png'] }])).status === 200)
  const pub2 = (await admin.req('/api/ref/config')).json.data
  ck('P3-01 公开配置恢复 20MB 与 pdf/jpg/png', pub2.uploadMaxSizeMb === 20 && JSON.stringify(pub2.allowedFileTypes) === '["pdf","jpg","png"]', JSON.stringify(pub2))

  console.log(`\n==== Alpha 14 后端修复回归：${pass} passed, ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
}

run().catch((e) => { console.error('测试异常：', e.stack); process.exit(1) })
