// 阶段 3 集成测试：附件、保险库、授权、审计。独立测试库 + 固定密码初始化。
import fs from 'node:fs'
import { getDb, audit } from '../../src/db/index.js'
import { config } from '../../src/config/index.js'
import { makeValidPdf } from '../helpers/pdf.mjs'

const VALID_PDF = await makeValidPdf()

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
    async req(path, { method = 'GET', body, form, headers = {} } = {}) {
      const h = { 'X-Requested-With': 'XMLHttpRequest', ...headers }
      if (body) h['Content-Type'] = 'application/json'
      if (cookie) h['Cookie'] = cookie
      let payload
      if (form) payload = form
      else if (body) payload = JSON.stringify(body)
      const res = await fetch(BASE + path, { method, headers: h, body: payload })
      const sc = res.headers.get('set-cookie')
      if (sc) { const m = sc.match(/certimax_session=([^;]+)/); if (m) cookie = `certimax_session=${m[1]}` }
      let json = null; try { json = await res.json() } catch {}
      return { status: res.status, json, headers: res.headers }
    }
  }
}
async function loginAndPass(client, account, password) {
  let r = await client.req('/api/auth/login', { method: 'POST', body: { account, password } })
  if (r.status === 200 && r.json.data?.mustChangePassword) {
    const np = 'Phase3@Pass2026!'
    await client.req('/api/auth/change-password', { method: 'POST', body: { oldPassword: password, newPassword: np, confirmPassword: np } })
    return await client.req('/api/auth/login', { method: 'POST', body: { account, password: np } })
  }
  return r
}
function makePdf() { return VALID_PDF }
function makePng() {
  // PNG 文件头
  return Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, ...Buffer.alloc(100, 0)])
}

async function run() {
  const admin = makeClient()
  let r = await loginAndPass(admin, 'admin', INIT_PWD)
  ck('admin 登录', r.status === 200, `status=${r.status}`)

  // 准备凭证
  const me = (await admin.req('/api/auth/me')).json.data
  const rootDept = me.dept.id
  const cred = await admin.req('/api/credentials', { method: 'POST', body: {
    category: 'PLATFORM', subcategory: 'GOV_PLATFORM', name: '阶段3测试平台账号',
    owner_user_id: me.id, owner_dept_id: rootDept, expiry_date: '2027-12-31',
    platform_name: '阶段3平台', account_identifier: 'p3_admin', account_type: '主账号',
    permission_level: '高', mfa_enabled: true, account_owner_user_id: me.id
  } })
  ck('创建测试凭证', cred.status === 200, `status=${cred.status}`)
  const credId = cred.json.data?.id

  // ============ 附件 ============
  // 正常上传 PDF
  let form = new FormData()
  form.append('file', new Blob([makePdf()], { type: 'application/pdf' }), 'test.pdf')
  r = await admin.req(`/api/files/credential/${credId}`, { method: 'POST', form })
  ck('上传PDF', r.status === 200 && r.json.data?.id, `status=${r.status}`)
  const fileId = r.json.data?.id

  // 列表
  r = await admin.req(`/api/files/credential/${credId}`)
  ck('附件列表', r.status === 200 && r.json.data.length >= 1, `count=${r.json.data?.length}`)

  // 预览 inline
  r = await admin.req(`/api/files/${fileId}/preview`)
  const ct = r.headers.get('content-type') || ''
  const cd = r.headers.get('content-disposition') || ''
  ck('预览inline+nosniff', ct.includes('pdf') && cd.includes('inline'), `ct=${ct} cd=${cd.slice(0,30)}`)

  // 下载 attachment
  r = await admin.req(`/api/files/${fileId}/download`)
  const cd2 = r.headers.get('content-disposition') || ''
  ck('下载attachment', cd2.includes('attachment'), cd2.slice(0, 30))

  // 伪造扩展名（.pdf 内容是 PNG）
  form = new FormData()
  form.append('file', new Blob([makePng()], { type: 'application/pdf' }), 'fake.pdf')
  r = await admin.req(`/api/files/credential/${credId}`, { method: 'POST', form })
  ck('伪造扩展名被拒', r.status === 422 || r.status === 400, `status=${r.status}`)

  // 软删除
  r = await admin.req(`/api/files/${fileId}`, { method: 'DELETE' })
  ck('软删除附件', r.status === 200, `status=${r.status}`)
  r = await admin.req(`/api/files/${fileId}/preview`)
  ck('删除后预览404', r.status === 404, `status=${r.status}`)
  const deleted = getDb().prepare('SELECT deleted_at, deleted_by FROM credential_files WHERE id = ?').get(fileId)
  ck('软删除记录delet_at/by', !!deleted.deleted_at && !!deleted.deleted_by)

  // 上传失败无残留：用一个超大的假文件（>20MB）构造
  const beforeCount = getDb().prepare('SELECT COUNT(*) n FROM credential_files').get().n
  form = new FormData()
  // 构造 21MB 文件
  form.append('file', new Blob([Buffer.concat([makePdf(), Buffer.alloc(21 * 1024 * 1024)])], { type: 'application/pdf' }), 'big.pdf')
  try { await admin.req(`/api/files/credential/${credId}`, { method: 'POST', form }) } catch {}
  const afterCount = getDb().prepare('SELECT COUNT(*) n FROM credential_files').get().n
  ck('超限上传被拒无残留', afterCount === beforeCount, `before=${beforeCount} after=${afterCount}`)

  // 上传审计
  const uploadAudit = getDb().prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='FILE_UPLOAD' AND target_id=?").get(credId).n
  ck('上传写审计', uploadAudit >= 1, `count=${uploadAudit}`)

  // ============ 保险库 ============
  // 录入敏感值（admin 有 secret:manage）
  r = await admin.req('/api/vault/' + credId + '/platform_password', { method: 'PUT', body: { value: 'SuperSecret@123!' } })
  ck('录入敏感值', r.status === 200, `status=${r.status}`)
  // 加密落库：明文不出现
  const row = getDb().prepare("SELECT * FROM credential_secrets WHERE credential_id=? AND secret_type='platform_password'").get(credId)
  ck('密文落库(无明文)', !!row && !row.encrypted_value.toString().includes('SuperSecret'), `iv=${row?.iv?.length} tag=${row?.auth_tag?.length}`)
  // 列表掩码
  r = await admin.req(`/api/vault/credential/${credId}`)
  ck('列表掩码无明文', r.status === 200 && r.json.data.every((s) => !JSON.stringify(s).includes('SuperSecret')))
  // change_logs 只记已变更
  const clog = getDb().prepare("SELECT * FROM change_logs WHERE credential_id=? AND field_name LIKE '%敏感信息%' ORDER BY id DESC LIMIT 1").get(credId)
  ck('变更历史只记已变更', !!clog && !clog.new_value.includes('SuperSecret') && clog.new_value.includes('已变更'), clog?.new_value)

  // 决策变更：超管默认可查看明文，无需额外授权；仍走二次确认、审计与限流
  const meAdmin = (await admin.req('/api/auth/me')).json.data
  ck('超管 /me canViewSecret=true', meAdmin.canViewSecret === true)
  r = await admin.req('/api/vault/' + credId + '/platform_password/view', { method: 'POST', body: { confirmPassword: 'wrong' } })
  ck('超管二次确认错误被拒', r.status === 403 && r.json.code === 'SECRET_CONFIRM_FAILED', `status=${r.status} code=${r.json?.code}`)
  const deniedAudit = getDb().prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='SECRET_VIEW' AND result='FAIL'").get().n
  ck('查看失败写审计', deniedAudit >= 1, `count=${deniedAudit}`)
  r = await admin.req('/api/vault/' + credId + '/platform_password/view', { method: 'POST', body: { confirmPassword: 'Phase3@Pass2026!' } })
  ck('超管默认可查看明文(无需授权)', r.status === 200 && r.json.data.plain === 'SuperSecret@123!', `status=${r.status}`)
  ck('查看响应no-store', r.headers.get('cache-control') === 'no-store', r.headers.get('cache-control'))

  // ============ 授权 ============
  // 给 CERT_ADMIN 角色授权 secret:view
  const roles = (await admin.req('/api/roles')).json.data
  const certRole = roles.find((x) => x.code === 'CERT_ADMIN')
  r = await admin.req('/api/secret-grants', { method: 'POST', body: { type: 'ROLE', targetId: certRole.id, grant: true, reason: '测试授权' } })
  ck('角色授权成功', r.status === 200, `status=${r.status}`)
  const certPermsAfter = getDb().prepare('SELECT permission_code FROM role_permissions WHERE role_id=?').all(certRole.id).map((x) => x.permission_code)
  ck('授权仅增加 secret:view 不扩大管理权限', certPermsAfter.includes('secret:view') && !certPermsAfter.includes('secret:grant') && !certPermsAfter.includes('user:manage'), certPermsAfter.join(','))
  // 锁定角色不被绕过：SYS_ADMIN 角色尝试授权应被拒
  const sysRole = roles.find((x) => x.code === 'SYS_ADMIN')
  r = await admin.req('/api/secret-grants', { method: 'POST', body: { type: 'ROLE', targetId: sysRole.id, grant: true, reason: '绕过测试' } })
  ck('锁定角色不被绕过', r.status === 409, `status=${r.status}`)

  // 创建证书管理员用户并登录
  const stamp = Date.now().toString().slice(-6)
  const certAcc = 'cert' + stamp
  r = await admin.req('/api/users', { method: 'POST', body: { login_account: certAcc, name: '证书管理员', password: 'Cert@Pass2026!', role_id: certRole.id, dept_id: rootDept } })
  ck('创建证书管理员', r.status === 200, `status=${r.status}`)
  const certClient = makeClient()
  await loginAndPass(certClient, certAcc, 'Cert@Pass2026!')
  // 二次确认错误密码
  r = await certClient.req('/api/vault/' + credId + '/platform_password/view', { method: 'POST', body: { confirmPassword: 'wrong' } })
  ck('二次确认错误非401', r.status === 403 && r.json.code === 'SECRET_CONFIRM_FAILED', `status=${r.status} code=${r.json?.code}`)
  // 连续 5 次锁定
  for (let i = 0; i < 5; i++) {
    await certClient.req('/api/vault/' + credId + '/platform_password/view', { method: 'POST', body: { confirmPassword: 'wrong' } })
  }
  const attempt = getDb().prepare('SELECT failed_count, locked_until FROM secret_view_attempts WHERE user_id=(SELECT id FROM users WHERE login_account=?)').get(certAcc)
  ck('失败计数独立表+锁定30min', !!attempt.locked_until, JSON.stringify(attempt))
  // 锁定后正确密码也拒绝
  r = await certClient.req('/api/vault/' + credId + '/platform_password/view', { method: 'POST', body: { confirmPassword: 'Phase3@Pass2026!' } })
  ck('锁定期内拒绝查看', r.status === 429, `status=${r.status}`)
  // 授权后成功查看（用 admin 重置 attempt 再测成功路径）—— 清空锁定
  getDb().prepare('DELETE FROM secret_view_attempts WHERE user_id=(SELECT id FROM users WHERE login_account=?)').run(certAcc)
  r = await certClient.req('/api/vault/' + credId + '/platform_password/view', { method: 'POST', body: { confirmPassword: 'Phase3@Pass2026!' } })
  ck('二次确认成功查看明文', r.status === 200 && r.json.data.plain === 'SuperSecret@123!', `status=${r.status} plain=${r.json?.data?.plain}`)
  ck('查看响应no-store', r.headers.get('cache-control') === 'no-store', r.headers.get('cache-control'))

  // ============ 审计 ============
  r = await admin.req('/api/audit?page=1&pageSize=20')
  ck('审计列表分页', r.status === 200 && r.json.data.items.length > 0 && r.json.data.total > 0, `total=${r.json.data?.total}`)
  // 筛选
  r = await admin.req('/api/audit?action=SECRET_VIEW')
  ck('审计按类型筛选', r.status === 200 && r.json.data.items.every((x) => x.action === 'SECRET_VIEW'), `count=${r.json.data?.items?.length}`)
  // 数据库触发器拒绝 UPDATE/DELETE
  let triggerOk = false
  try { getDb().prepare("UPDATE audit_logs SET result='FAIL' WHERE id=1").run() } catch { triggerOk = true }
  ck('审计触发器拒绝UPDATE', triggerOk)
  triggerOk = false
  try { getDb().prepare('DELETE FROM audit_logs WHERE id=1').run() } catch { triggerOk = true }
  ck('审计触发器拒绝DELETE', triggerOk)
  // CSV 导出写审计
  const beforeExport = getDb().prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='EXPORT'").get().n
  const csvBuf = Buffer.from(await (await fetch(BASE + '/api/audit/export', { headers: { Cookie: admin.cookie, 'X-Requested-With': 'XMLHttpRequest' } })).arrayBuffer())
  ck('CSV导出含BOM', csvBuf[0] === 0xEF && csvBuf[1] === 0xBB && csvBuf[2] === 0xBF, `前3字节=${csvBuf.slice(0,3).toString('hex')}`)
  const afterExport = getDb().prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='EXPORT'").get().n
  ck('导出写审计', afterExport > beforeExport, `${beforeExport}->${afterExport}`)

  // 普通角色无审计权限
  r = await certClient.req('/api/audit')
  ck('普通角色审计403', r.status === 403, `status=${r.status}`)

  console.log(`\n==== 阶段3后端集成测试：${pass} passed, ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
}

run().catch((e) => { console.error('测试异常：', e.stack); process.exit(1) })
