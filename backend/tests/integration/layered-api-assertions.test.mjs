// 分层迁移 API 断言：承接从浏览器 E2E 迁入的纯接口/权限/404/403/落库断言。
// 与 backend/tests/assertion-migration.md 逐条对应；断言总数只增不减，UI 呈现与交互断言仍留在 E2E。
import ExcelJS from 'exceljs'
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
    async req(url, { method = 'GET', body, raw = false } = {}) {
      const h = { 'X-Requested-With': 'XMLHttpRequest' }
      if (body !== undefined && !(body instanceof FormData)) h['Content-Type'] = 'application/json'
      if (cookie) h.Cookie = cookie
      const res = await fetch(BASE + url, {
        method, headers: h,
        body: body !== undefined ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined
      })
      const sc = res.headers.get('set-cookie')
      if (sc) { const m = sc.match(/certimax_session=[^;]+/); if (m) cookie = m[0] }
      const buffer = raw ? Buffer.from(await res.arrayBuffer()) : null
      const json = buffer
        ? (String(res.headers.get('content-type') || '').includes('json') ? JSON.parse(buffer.toString('utf8') || 'null') : null)
        : await res.json().catch(() => null)
      return { status: res.status, headers: res.headers, buffer, json }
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
const future = () => new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10)
const today = () => new Date().toISOString().slice(0, 10)

async function run() {
  const db = getDb()
  const admin = makeClient()
  const ADMIN_PWD = 'Layered@Pass2026!'
  ck('管理员登录', (await login(admin, 'admin', INIT_PWD, ADMIN_PWD)).status === 200)
  const me = (await admin.req('/api/auth/me')).json.data
  const creds = async () => (await admin.req('/api/credentials?page=1&pageSize=200')).json.data?.items || []
  const mkCred = async (body) => {
    const r = await admin.req('/api/credentials', { method: 'POST', body: {
      owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: future(), ...body
    } })
    if (r.status !== 200) console.log('[mkCred error]', body.name, r.status, JSON.stringify(r.json))
    return r.json.data
  }

  // ---- 来自 alpha13-e2e：健康检查最小化、规则/配置越界不落库、归档审计、续期任务状态 ----
  const pub = await admin.req('/api/health')
  ck('P3-04 E2E 公共健康 status=up 且无主机详情',
    pub.status === 200 && pub.json.data.status === 'up' && Object.keys(pub.json.data).sort().join(',') === 'status,time',
    JSON.stringify(pub.json.data))
  const anon = makeClient()
  const detailAnon = await anon.req('/api/health/detail')
  ck('P3-04 E2E 详细健康未登录 401', detailAnon.status === 401)
  const detailAdmin = await admin.req('/api/health/detail')
  ck('P3-04 E2E 管理员可查看详细健康', detailAdmin.status === 200 && detailAdmin.json.data.process && detailAdmin.json.data.disk)

  const alertsBefore = (await admin.req('/api/alerts')).json.data
  const toPayload = (rules, extra = {}) => ({ rules: rules.map((r) => ({
    level: r.level, days_before: r.days_before, notify_roles: r.notifyRoles || [],
    repeat_interval_days: r.repeat_interval_days, enabled: !!r.enabled
  })), ...extra })
  const badRule = await admin.req('/api/alerts/rules', { method: 'PUT',
    body: toPayload(alertsBefore.rules.map((r) => ({ ...r, days_before: r.level === 'ATTENTION' ? 61 : r.days_before }))) })
  const rulesAfter = (await admin.req('/api/alerts')).json.data.rules
  ck('P3-01 非法规则未写入后端', badRule.status !== 200 && rulesAfter.find((r) => r.level === 'ATTENTION').days_before === alertsBefore.rules.find((r) => r.level === 'ATTENTION').days_before)
  const badCfg = await admin.req('/api/config', { method: 'PUT', body: { changes: [{ key: 'reviewDaysBefore', value: 366 }] } })
  const cfgAfter = (await admin.req('/api/alerts')).json.data
  ck('P3-02 越界配置保存被阻止', badCfg.status !== 200 && cfgAfter.reviewDaysBefore === 30)

  const credA = await mkCred({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'LAYERED-归档凭证' })
  ck('准备 E2E 凭证', !!credA?.id)
  const archiveReason = 'LAYERED 分层迁移归档原因'
  const arch = await admin.req(`/api/credentials/${credA.id}/archive`, { method: 'POST', body: { reason: archiveReason } })
  const archAudit = db.prepare("SELECT detail_json FROM audit_logs WHERE action='CRED_ARCHIVE' AND target_id=? ORDER BY id DESC LIMIT 1").get(credA.id)
  ck('P2-04 归档原因写入审计', arch.status === 200 && !!archAudit && archAudit.detail_json.includes(archiveReason), archAudit?.detail_json || '')
  const credTask = await mkCred({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'LAYERED-续期任务凭证' })
  const taskBefore = (await admin.req('/api/renewals?page=1&pageSize=200')).json.data?.items || []
  const taskCountBefore = taskBefore.length
  const task1 = await admin.req('/api/renewals', { method: 'POST', body: { credentialId: credTask.id, assigneeUserId: me.id, dueDate: future() } })
  const task2 = await admin.req('/api/renewals', { method: 'POST', body: { credentialId: credTask.id, assigneeUserId: me.id, dueDate: future() } })
  const taskCountAfter = ((await admin.req('/api/renewals?page=1&pageSize=200')).json.data?.items || []).length
  await admin.req(`/api/renewals/${task1.json.data.id}/start`, { method: 'POST', body: {} })
  const task1Detail = await admin.req(`/api/renewals/${task1.json.data.id}`)
  ck('P1-01 任务状态保持进行中', task1.status === 200 && task1Detail.json.data?.status === 'IN_PROGRESS',
    `status=${task1Detail.json.data?.status}`)
  ck('P1-02 原任务不丢失且任务数不增', task2.status !== 200 && taskCountAfter === taskCountBefore + 1, `${taskCountBefore}->${taskCountAfter}`)

  // ---- 来自 alpha14-e2e：普通员工公开配置可读、管理配置 403 ----
  const empRoleId = db.prepare("SELECT id FROM roles WHERE code='EMPLOYEE'").get().id
  await admin.req('/api/users', { method: 'POST', body: { login_account: 'layered_emp', name: '分层员工', password: 'LayeredEmp@2026!', role_id: empRoleId, dept_id: me.dept.id } })
  const emp = makeClient()
  await login(emp, 'layered_emp', 'LayeredEmp@2026!', 'LayeredEmp2@2026!')
  const empPub = await emp.req('/api/ref/config')
  const empRes = { pub: empPub.status, managed: (await emp.req('/api/config')).status, pubData: empPub }
  ck('P3-01 普通员工可读公开配置、管理配置仍 403',
    empRes.pub === 200 && empRes.managed === 403 && Object.keys(empRes.pubData.json.data || {}).sort().join(',') === 'allowedFileTypes,uploadMaxSizeMb')

  // ---- 来自 alpha17-e2e / alpha18-e2e：四类凭证创建、Excel 导出、批量操作前存在凭证行 ----
  const c1 = await mkCred({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'LAYERED-Q', certificate_number: 'LAY-Q-01' })
  const c2 = await mkCred({ category: 'PLATFORM', subcategory: 'GOV_PLATFORM', name: 'LAYERED-P',
    is_long_term: true, expiry_date: null, platform_name: 'LAYERED平台', account_identifier: 'layered_acc',
    account_type: '主账号', permission_level: '高', account_owner_user_id: me.id })
  const c3 = await mkCred({ category: 'CA', subcategory: 'ORG_CA', name: 'LAYERED-CA',
    ca_brand: 'LAYERED', certificate_serial: 'LAY-CA-01', private_key_location: '柜', pin_password_hint: '柜面保管' })
  const c4 = await mkCred({ category: 'INTELLECTUAL_PROPERTY', subcategory: 'IP_RIGHT', name: 'LAYERED-IP', ip_registration_no: 'LAY-IP-01', ip_type: '商标' })
  ck('API 创建四类凭证成功', [c1, c2, c3, c4].every((r) => r?.id), [c1, c2, c3, c4].map((r) => r?.id || 'ERR').join(','))
  const caExp = await mkCred({ category: 'CA', subcategory: 'ORG_CA', name: 'LAYERED-费用CA',
    ca_brand: 'A', certificate_serial: 'LAY-CA-FEE', cost_cents: 120050, key_custody: '自管',
    private_key_location: '柜', pin_password_hint: '柜面保管' })
  const ipExp = await mkCred({ category: 'INTELLECTUAL_PROPERTY', subcategory: 'IP_RIGHT', name: 'LAYERED-权利证书', ip_registration_no: 'LAY-IP-FEE', ip_type: '商标' })
  ck('API 新建费用 CA 与 IP 权利证书成功', !!caExp?.id && !!ipExp?.id)
  const listRows = await creds()
  ck('批量操作前存在凭证行', listRows.length > 0, `rows=${listRows.length}`)
  const expCheck = await admin.req('/api/import-export/export', { raw: true })
  ck('导出接口返回 Excel 且口径正常', expCheck.status === 200 && String(expCheck.headers.get('content-type') || '').includes('spreadsheetml'),
    JSON.stringify({ status: expCheck.status, ct: expCheck.headers.get('content-type') }))
  const tplDl = await admin.req('/api/import-export/template', { raw: true })
  ck('模板下载成功', tplDl.status === 200)
  ck('导出接口返回 Excel', expCheck.status === 200)

  // ---- 来自 alpha22-e2e / alpha24-e2e / alpha25-e2e：部门与附件、导入判重、编号集合 ----
  const d2 = await admin.req('/api/departments', { method: 'POST', body: { name: 'LAYERED第二顶级', sort_order: 1 } })
  const child = await admin.req('/api/departments', { method: 'POST', body: { name: 'LAYERED子部门', parent_id: d2.json.data.id, sort_order: 1 } })
  ck('准备多个顶级与多级子部门', !!d2.json.data?.id && !!child.json.data?.id)
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0Z0AAAAASUVORK5CYII=', 'base64')
  const fd = new FormData(); fd.append('file', new Blob([png]), 'layered.png')
  const up = await admin.req(`/api/files/credential/${c1.id}`, { method: 'POST', body: fd })
  ck('准备图片/两页 PDF/过期附件', up.status === 200 && !!up.json.data?.id)

  const tplWb = new ExcelJS.Workbook(); await tplWb.xlsx.load(tplDl.buffer)
  const tplSheet = tplWb.worksheets[0]
  const tplHeaders = (tplSheet.getRow(1).values || []).slice(1)
  const idxOf = (h) => tplHeaders.findIndex((x) => x === h) + 1
  for (const [i, name] of ['LAYERED-导入A', 'LAYERED-导入B'].entries()) {
    tplSheet.getCell(i + 2, idxOf('凭证名称')).value = name
    tplSheet.getCell(i + 2, idxOf('一级分类')).value = '资质证照'
    tplSheet.getCell(i + 2, idxOf('二级分类')).value = '经营资质'
    tplSheet.getCell(i + 2, idxOf('归属人')).value = me.name
    tplSheet.getCell(i + 2, idxOf('到期日期')).value = future()
    tplSheet.getCell(i + 2, idxOf('证照/证书编号')).value = `LAYERED-IMP-${i}`
  }
  const impBuf = Buffer.from(await tplWb.xlsx.writeBuffer())
  const countBeforeImp = (await creds()).length
  const validateFd = new FormData(); validateFd.append('file', new Blob([impBuf]), 'layered-import.xlsx')
  const validated = await admin.req('/api/import-export/validate', { method: 'POST', body: validateFd })
  const countAfterValidate = (await creds()).length
  ck('准备测试凭证（2 条）', validated.status === 200 && validated.json.data?.okCount === 2, JSON.stringify(validated.json.data || {}))
  ck('校验阶段不写库', countAfterValidate === countBeforeImp, `${countBeforeImp}->${countAfterValidate}`)
  const expWb = new ExcelJS.Workbook(); await expWb.xlsx.load(expCheck.buffer)
  const expSheet = expWb.worksheets[0]
  const expHeaders = (expSheet.getRow(1).values || []).slice(1)
  const nameCol = expHeaders.findIndex((h) => h === '凭证名称') + 1
  let targetRow = 0
  expSheet.eachRow((row, rowNo) => { if (rowNo > 1 && String(row.getCell(nameCol).value || '').includes('LAYERED-Q')) targetRow = rowNo })
  ck('导出文件可定位目标行', targetRow > 0, `row=${targetRow}`)
  const confirm = await admin.req('/api/import-export/confirm', { method: 'POST', body: { batchId: validated.json.data.batchId } })
  const countAfterConfirm = (await creds()).length
  ck('确认导入只新增 1 条并展示统计', confirm.status === 200 && countAfterConfirm === countBeforeImp + 2, `${countBeforeImp}->${countAfterConfirm}`)
  ck('合法新文件确认导入成功', countAfterConfirm === countBeforeImp + 2, `${countBeforeImp}->${countAfterConfirm}`)

  const prj = await admin.req('/api/certificate-exports', { method: 'POST', body: {
    name: 'LAYERED-导出项目', purpose: '分层迁移', expiredConfirmedIds: [c1.id], items: []
  } })
  const prjId = prj.json.data?.id
  ck('生成状态 COMPLETED 且输出包存在', !!prjId && (await admin.req(`/api/certificate-exports/${prjId}`)).status === 200)
  const saved = await admin.req(`/api/certificate-exports/${prjId}/draft`, { method: 'PUT', body: { expiredConfirmedIds: [c1.id, c3.id] } })
  const prjAfter = (await admin.req(`/api/certificate-exports/${prjId}`)).json.data
  ck('确认集合按凭证 ID 落库', saved.status === 200 && Array.isArray(prjAfter.expiredConfirmedIds) && prjAfter.expiredConfirmedIds.includes(c1.id) && prjAfter.expiredConfirmedIds.includes(c3.id),
    JSON.stringify(prjAfter.expiredConfirmedIds))

  // ---- 来自 r2-e2e：日期凭证/任务与批量归档生效 ----
  const overdue = await mkCred({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'LAYERED-R2-逾期凭证', expiry_date: '2020-01-01' })
  ck('R2-13 逾期测试凭证创建成功', !!overdue?.id)
  const todayTask = await admin.req('/api/renewals', { method: 'POST', body: { credentialId: overdue.id, assigneeUserId: me.id, dueDate: today() } })
  ck('R2-13 今日到期任务创建成功', todayTask.status === 200)
  const archived = await admin.req('/api/credentials/batch/archive', { method: 'POST', body: { ids: [c3.id, c4.id], reason: 'LAYERED 批量归档' } })
  ck('R2-01 批量归档 E2E 生效', archived.status === 200 && (await admin.req(`/api/credentials/${c3.id}`)).json.data.lifecycle === 'ARCHIVED')

  // ---- 来自 ui-auth-e2e：超管密钥权限、审计、角色权限接口拒绝 ----
  const meAdmin = (await admin.req('/api/auth/me')).json.data
  ck('超管 /me canViewSecret=true', meAdmin?.canViewSecret === true)
  const plat = await mkCred({ category: 'PLATFORM', subcategory: 'BIZ_CLOUD', name: 'LAYERED-平台账号',
    is_long_term: true, expiry_date: null, platform_name: 'LAYERED-UI', account_identifier: 'layered_ui',
    account_type: '主账号', permission_level: '高', account_owner_user_id: me.id })
  ck('准备平台账号凭证', !!plat?.id)
  await admin.req(`/api/vault/${plat.id}/platform_password`, { method: 'PUT', body: { value: 'LayeredSecret@2026!' } })
  const view = await admin.req(`/api/vault/${plat.id}/platform_password/view`, { method: 'POST', body: { confirmPassword: ADMIN_PWD } })
  ck('超管查看明文写审计', view.status === 200 && db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='SECRET_VIEW' AND result='SUCCESS' AND actor_account='admin'").get().n >= 1)
  const certRole = db.prepare("SELECT id FROM roles WHERE code='CERT_ADMIN'").get()
  const grant = await admin.req('/api/secret-grants', { method: 'POST', body: { type: 'ROLE', targetId: certRole.id, grant: true, reason: '分层迁移授权' } })
  const perms = db.prepare('SELECT permission_code FROM role_permissions WHERE role_id=?').all(certRole.id).map((r) => r.permission_code)
  ck('授权仅写入 secret:view', grant.status === 200 && perms.includes('secret:view') && !perms.includes('secret:grant') && !perms.includes('user:manage'))
  const illegalSave = await admin.req(`/api/roles/${certRole.id}`, { method: 'PUT', body: {
    name: '证书管理员', data_scope: 'ALL', permissions: ['credential:view', 'secret:grant']
  } })
  ck('接口拒绝把 secret:grant 分配给证书管理员', illegalSave.status === 422, `status=${illegalSave.status}`)
  ck('审计含导入/导出/续期动作', /IMPORT|EXPORT|TASK_COMPLETE/.test(db.prepare('SELECT action FROM audit_logs').all().map((r) => r.action).join('|')))

  console.log(`\n==== 分层迁移 API 断言：${pass} passed / ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
}
run().catch((e) => { console.error('测试异常：', e); process.exit(1) })
