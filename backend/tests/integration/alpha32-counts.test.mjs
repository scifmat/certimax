// Alpha 32 后端集成：凭证详情安全计数（attachmentCount / secretCount）口径、数据范围与权限边界。
// 仅复用现有鉴权与数据范围；不新增接口、不改表结构、不返回敏感明文或类型值。
import { getDb } from '../../src/db/index.js'
import { makeValidPdf } from '../helpers/pdf.mjs'

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000'
const INIT_PWD = process.env.INIT_ADMIN_PASSWORD || 'Init@Pass2026!X'
const NEW_PWD = 'A32Root@2026!X'
let pass = 0, fail = 0
const ck = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('ok  ', name, detail ? '→ ' + detail : '') }
  else { fail++; console.log('FAIL', name, detail ? '→ ' + detail : '') }
}
function client() {
  let cookie = ''
  return {
    get cookie() { return cookie },
    async req(url, { method = 'GET', body } = {}) {
      const h = { 'X-Requested-With': 'XMLHttpRequest' }
      if (body !== undefined && !(body instanceof FormData)) h['Content-Type'] = 'application/json'
      if (cookie) h.Cookie = cookie
      const res = await fetch(BASE + url, {
        method, headers: h,
        body: body !== undefined ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined
      })
      const sc = res.headers.get('set-cookie')
      if (sc) { const m = sc.match(/certimax_session=[^;]+/); if (m) cookie = m[0] }
      const text = await res.text()
      return { status: res.status, text, json: (() => { try { return JSON.parse(text) } catch { return null } })() }
    }
  }
}
async function login(c, account, password, newPwd = NEW_PWD) {
  let r = await c.req('/api/auth/login', { method: 'POST', body: { account, password } })
  if (r.status === 200 && r.json?.data?.mustChangePassword) {
    await c.req('/api/auth/change-password', { method: 'POST',
      body: { oldPassword: password, newPassword: newPwd, confirmPassword: newPwd } })
    r = await c.req('/api/auth/login', { method: 'POST', body: { account, password: newPwd } })
  }
  return r
}
async function upload(c, url, buffer, name, mime) {
  const fd = new FormData()
  fd.append('file', new Blob([buffer], { type: mime }), name)
  return c.req(url, { method: 'POST', body: fd })
}

async function run() {
  const db = getDb()
  const admin = client()
  ck('admin 登录', (await login(admin, 'admin', INIT_PWD)).status === 200)
  const me = (await admin.req('/api/auth/me')).json.data
  const rootDept = me.dept.id
  const future = new Date(Date.now() + 300 * 86400000).toISOString().slice(0, 10)
  const mk = async (body) => {
    const r = await admin.req('/api/credentials', { method: 'POST', body: {
      owner_user_id: me.id, owner_dept_id: rootDept, expiry_date: future, ...body
    } })
    if (r.status !== 200) throw new Error(`创建凭证失败 ${r.status}: ${r.text.slice(0, 300)}`)
    return r.json.data
  }
  const c1 = await mk({ name: 'QA32计数凭证A', category: 'PLATFORM', subcategory: 'BIZ_CLOUD',
    platform_name: 'QA32平台', account_identifier: 'qa32-account', account_type: '主账号',
    account_owner_user_id: me.id, permission_level: '高' })
  const c2 = await mk({ name: 'QA32计数凭证B', category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION' })
  const detail = async (c, id) => (await c.req(`/api/credentials/${id}`)).json?.data || {}

  // ---------- 初始计数 ----------
  let d1 = await detail(admin, c1.id)
  ck('初始凭证详情返回数字计数 0/0',
    d1.attachmentCount === 0 && d1.secretCount === 0, `attachment=${d1.attachmentCount} secret=${d1.secretCount}`)
  ck('另一凭证初始计数独立', (await detail(admin, c2.id)).secretCount === 0)

  // ---------- 附件计数：未软删除口径 ----------
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0Z0AAAAASUVORK5CYII=', 'base64')
  const pdf = await makeValidPdf(1)
  const up1 = await upload(admin, `/api/files/credential/${c1.id}`, png, 'qa32-1.png', 'image/png')
  const up2 = await upload(admin, `/api/files/credential/${c1.id}`, pdf, 'qa32-2.pdf', 'application/pdf')
  d1 = await detail(admin, c1.id)
  const files1 = (await admin.req(`/api/files/credential/${c1.id}`)).json.data
  ck('上传 2 个附件后 attachmentCount=2 且与列表一致',
    up1.status === 200 && up2.status === 200 && d1.attachmentCount === 2 && files1.length === 2,
    `count=${d1.attachmentCount} list=${files1.length}`)
  const del = await admin.req(`/api/files/${up1.json.data.id}`, { method: 'DELETE' })
  d1 = await detail(admin, c1.id)
  const files2 = (await admin.req(`/api/files/credential/${c1.id}`)).json.data
  ck('软删除 1 个附件后 attachmentCount=1 且与列表一致',
    del.status === 200 && d1.attachmentCount === 1 && files2.length === 1,
    `count=${d1.attachmentCount} list=${files2.length}`)

  // ---------- 敏感信息计数：仅安全整数，不含明文/类型值 ----------
  const SECRET_A = 'QA32Super@Secret!2026'
  const SECRET_B = 'QA32Other@Secret!2026'
  const s1 = await admin.req(`/api/vault/${c1.id}/platform_password`, { method: 'PUT', body: { value: SECRET_A } })
  const s2 = await admin.req(`/api/vault/${c1.id}/other`, { method: 'PUT', body: { value: SECRET_B } })
  d1 = await detail(admin, c1.id)
  const vault1 = (await admin.req(`/api/vault/credential/${c1.id}`)).json.data
  ck('录入 2 项敏感信息后 secretCount=2 且与掩码列表一致',
    s1.status === 200 && s2.status === 200 && d1.secretCount === 2 && vault1.length === 2,
    `count=${d1.secretCount} list=${vault1.length}`)
  const detailRaw = (await admin.req(`/api/credentials/${c1.id}`)).text
  ck('详情响应不含敏感明文、密文向量或类型值',
    !detailRaw.includes(SECRET_A) && !detailRaw.includes(SECRET_B)
    && !detailRaw.includes('platform_password') && !detailRaw.includes('encrypted_value')
    && !detailRaw.includes('auth_tag') && !detailRaw.includes('secretTypes'),
    `len=${detailRaw.length}`)
  const sDel = await admin.req(`/api/vault/${c1.id}/other`, { method: 'DELETE' })
  d1 = await detail(admin, c1.id)
  const vault2 = (await admin.req(`/api/vault/credential/${c1.id}`)).json.data
  ck('删除 1 项敏感信息后 secretCount=1 且与掩码列表一致',
    sDel.status === 200 && d1.secretCount === 1 && vault2.length === 1,
    `count=${d1.secretCount} list=${vault2.length}`)
  ck('附件操作不影响敏感信息计数，反之亦然',
    d1.attachmentCount === 1 && (await detail(admin, c2.id)).attachmentCount === 0)

  // ---------- 数据范围与权限边界 ----------
  const child = (await admin.req('/api/departments', { method: 'POST', body: { name: 'QA32子部门', parent_id: rootDept } })).json.data
  const mgrRole = db.prepare("SELECT id FROM roles WHERE code='DEPT_MANAGER'").get().id
  const mgrAcc = 'qa32mgr' + Date.now().toString().slice(-6)
  const mgrPwd = 'Qa32Mgr@2026!'
  const createUser = await admin.req('/api/users', { method: 'POST', body: {
    login_account: mgrAcc, name: 'QA32负责人', password: mgrPwd, role_id: mgrRole, dept_id: child.id
  } })
  const mgr = client()
  ck('部门负责人创建并登录', createUser.status === 200 && (await login(mgr, mgrAcc, mgrPwd, 'Qa32MgrNew@2026!')).status === 200)
  const outOfScope = await mgr.req(`/api/credentials/${c1.id}`)
  ck('范围外凭证详情返回 404，不暴露计数', outOfScope.status === 404 && !outOfScope.json?.data?.secretCount)
  const cChild = await mk({ name: 'QA32子部门凭证', owner_dept_id: child.id, category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION' })
  await admin.req(`/api/vault/${cChild.id}/platform_password`, { method: 'PUT', body: { value: 'QA32Child@Secret!2026' } })
  const inScope = await mgr.req(`/api/credentials/${cChild.id}`)
  ck('范围内部门负责人可见安全计数，但不放宽敏感信息可见性',
    inScope.status === 200 && inScope.json.data.secretCount === 1 && inScope.json.data.attachmentCount === 0
    && !JSON.stringify(inScope.json.data).includes('QA32Child@Secret!2026'),
    `attachment=${inScope.json?.data?.attachmentCount} secret=${inScope.json?.data?.secretCount}`)
  const forbidden = await mgr.req(`/api/vault/${cChild.id}/platform_password`, { method: 'PUT', body: { value: 'QA32Mgr@Secret!2026' } })
  ck('部门负责人录入敏感信息仍被 403 拒绝', forbidden.status === 403, `status=${forbidden.status}`)

  console.log(`\n==== Alpha 32 后端计数集成：${pass} passed / ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
}
run().catch((e) => { console.error(e); process.exit(1) })
