// Alpha 31 回归：修复 Alpha 30 深度体验报告 13 项问题（后端集成 + 前端契约核对）。
// 覆盖：部门筛选含下级、敏感字段变更历史、续期新到期日=今天、PDF 可解析性、
//       复核日期≤到期日、证照导出 CSV 中文分类、确认导入批次 ID、上海自然日清理、
//       工作台饼图/断点、越权 toast 去重、审计 IP 列、通知正文去技术化。
import fs from 'node:fs'
import ExcelJS from 'exceljs'
import { getDb, configNumber } from '../../src/db/index.js'
import { todayLocal, addDays } from '../../src/modules/credentials/date.js'
import { shanghaiMidnightUtc, cleanupNotifications } from '../../src/modules/alerts/service.js'
import { TEMPLATE_COLUMNS } from '../../src/modules/import-export/constants.js'
import { makeValidPdf } from '../helpers/pdf.mjs'

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000'
const INIT_PWD = process.env.INIT_ADMIN_PASSWORD || 'Init@Pass2026!X'
let pass = 0, fail = 0
const ck = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('ok  ', name, detail ? '→ ' + detail : '') }
  else { fail++; console.log('FAIL', name, detail ? '→ ' + detail : '') }
}
function client() {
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
      if (raw) return { status: res.status, headers: res.headers, buffer: Buffer.from(await res.arrayBuffer()) }
      return { status: res.status, json: await res.json().catch(() => null) }
    }
  }
}
const NEW_PWD = 'A31Root@2026!X'
async function login(c, account, password) {
  let r = await c.req('/api/auth/login', { method: 'POST', body: { account, password } })
  if (r.status === 200 && r.json.data?.mustChangePassword) {
    await c.req('/api/auth/change-password', { method: 'POST',
      body: { oldPassword: password, newPassword: NEW_PWD, confirmPassword: NEW_PWD } })
    r = await c.req('/api/auth/login', { method: 'POST', body: { account, password: NEW_PWD } })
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
  const today = todayLocal()
  const future = addDays(today, 300)
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0Z0AAAAASUVORK5CYII=', 'base64')
  const validPdf1 = await makeValidPdf(1)
  const validPdf2 = await makeValidPdf(2)

  const mk = async (body) => {
    const r = await admin.req('/api/credentials', { method: 'POST', body: {
      owner_user_id: me.id, owner_dept_id: rootDept, expiry_date: future, ...body
    } })
    if (r.status !== 200) console.log('[debug mk]', r.status, JSON.stringify(r.json))
    return r.json?.data
  }

  // ---------- QA30-01 部门筛选含下级 ----------
  const deptChild = (await admin.req('/api/departments', { method: 'POST', body: { name: 'QA31子部门', parent_id: rootDept } })).json.data
  const deptGrand = (await admin.req('/api/departments', { method: 'POST', body: { name: 'QA31孙部门', parent_id: deptChild.id } })).json.data
  const cRoot = await mk({ name: 'QA31总部资质', category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', certificate_number: 'QA31-ROOT-001' })
  const cChild = await mk({ name: 'QA31子部门资质', owner_dept_id: deptChild.id, category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', certificate_number: 'QA31-CHILD-001' })
  const cGrand = await mk({ name: 'QA31孙部门资质', owner_dept_id: deptGrand.id, category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', certificate_number: 'QA31-GRAND-001' })
  const listRoot = await admin.req(`/api/credentials?owner_dept_id=${rootDept}&lifecycle=`)
  const listChild = await admin.req(`/api/credentials?owner_dept_id=${deptChild.id}&lifecycle=`)
  const listAll = await admin.req('/api/credentials?lifecycle=')
  ck('QA30-01 选总部返回全部子树凭证',
    listRoot.json.data.total === listAll.json.data.total && listRoot.json.data.total >= 3,
    `root=${listRoot.json.data.total} all=${listAll.json.data.total}`)
  ck('QA30-01 选子部门返回自身及下级',
    listChild.json.data.total === 2 && listChild.json.data.items.every((x) => [deptChild.id, deptGrand.id].includes(x.owner_dept_id)),
    `child=${listChild.json.data.total}`)
  const expXlsx = await admin.req(`/api/import-export/export?deptId=${rootDept}`, { raw: true })
  const expWb = new ExcelJS.Workbook()
  await expWb.xlsx.load(expXlsx.buffer)
  const expRows = (expWb.worksheets[0].getRow(1).values || []).length && expWb.worksheets[0].rowCount - 1
  ck('QA30-01 台账导出与列表条数一致（含下级）', expRows === listRoot.json.data.total,
    `export=${expRows} list=${listRoot.json.data.total}`)
  const candidates = await admin.req(`/api/certificate-exports/candidates?deptId=${rootDept}`)
  ck('QA30-01 证照导出候选与列表口径一致（含下级）',
    candidates.json.data.total === listRoot.json.data.total,
    `candidates=${candidates.json.data.total} list=${listRoot.json.data.total}`)
  // 部门负责人范围不越权
  const mgrRole = db.prepare("SELECT id FROM roles WHERE code='DEPT_MANAGER'").get().id
  const mgrAcc = 'qa31mgr' + Date.now().toString().slice(-6)
  await admin.req('/api/users', { method: 'POST', body: { login_account: mgrAcc, name: 'QA31负责人', password: 'Qa31Mgr@2026!', role_id: mgrRole, dept_id: deptChild.id } })
  const mgr = client()
  ck('QA30-01 部门负责人登录', (await login(mgr, mgrAcc, 'Qa31Mgr@2026!')).status === 200)
  const mgrList = await mgr.req(`/api/credentials?owner_dept_id=${rootDept}&lifecycle=`)
  ck('QA30-01 部门负责人筛选总部不越权（仅本部门树）',
    mgrList.status === 200 && mgrList.json.data.total === 2
    && mgrList.json.data.items.every((x) => [deptChild.id, deptGrand.id].includes(x.owner_dept_id)),
    `total=${mgrList.json.data?.total}`)

  // ---------- QA30-02 敏感字段变更历史可见 ----------
  const plat = await mk({
    name: 'QA31平台敏感字段', category: 'PLATFORM', subcategory: 'BIZ_CLOUD',
    platform_name: 'QA31平台', account_identifier: 'qa31-account-old', account_type: '主账号',
    account_owner_user_id: me.id, permission_level: '高',
    associated_phone: '13800000001', associated_email: 'qa31-old@example.com', registration_info: 'QA31旧注册资料'
  })
  await admin.req(`/api/credentials/${plat.id}`, { method: 'PUT', body: {
    account_identifier: 'qa31-account-NEW-SECRET',
    associated_phone: '13900009999', associated_email: 'qa31-NEW@example.com', registration_info: 'QA31新注册资料摘要',
    permission_level: '中'
  } })
  const ca = await mk({
    name: 'QA31CA敏感字段', category: 'CA', subcategory: 'ORG_CA',
    ca_brand: 'QA31CA', certificate_serial: 'QA31-CA-SERIAL-1', key_custody: '自管',
    private_key_location: 'QA31旧存放位置', pin_password_hint: 'QA31旧PIN提示'
  })
  await admin.req(`/api/credentials/${ca.id}`, { method: 'PUT', body: {
    private_key_location: 'QA31新存放位置SECRET', pin_password_hint: 'QA31新PIN提示SECRET'
  } })
  const platLogs = (await admin.req(`/api/credentials/${plat.id}/change-logs`)).json.data || []
  const caLogs = (await admin.req(`/api/credentials/${ca.id}/change-logs`)).json.data || []
  const allLogsText = JSON.stringify([...platLogs, ...caLogs])
  const expectedSensitive = ['账号登录名', '绑定手机', '绑定邮箱', '注册资料摘要', '私钥存放位置', 'PIN 存放位置提示']
  ck('QA30-02 六类敏感字段变更均出现「敏感信息-中文标签（已变更）」记录',
    expectedSensitive.every((label) => allLogsText.includes(`敏感信息-${label}`))
    && [...platLogs, ...caLogs].filter((l) => l.field_name.startsWith('敏感信息-'))
      .every((l) => l.old_value === '（已变更）' && l.new_value === '（已变更）'),
    [...platLogs, ...caLogs].map((l) => l.field_name).join(','))
  const forbiddenPlain = ['qa31-account-NEW-SECRET', '13900009999', 'qa31-NEW@example.com',
    'QA31新注册资料摘要', 'QA31新存放位置SECRET', 'QA31新PIN提示SECRET']
  ck('QA30-02 变更历史接口无任何明文敏感值',
    forbiddenPlain.every((v) => !allLogsText.includes(v)))
  ck('QA30-02 非敏感字段仍保留真实旧/新值且不过滤无变化记录',
    platLogs.some((l) => l.field_name === '权限级别' && l.old_value === '高' && l.new_value === '中')
    && !platLogs.some((l) => l.field_name === '凭证名称' && l.old_value === l.new_value))

  // ---------- QA30-04 续期新到期日允许等于今天 ----------
  const tCred = await mk({ name: 'QA31续期当天凭证', category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', expiry_date: addDays(today, -1) })
  const task = (await admin.req('/api/renewals', { method: 'POST', body: { credentialId: tCred.id, assigneeUserId: me.id } })).json.data
  await admin.req(`/api/renewals/${task.id}/start`, { method: 'POST' })
  const ev = await upload(admin, `/api/renewals/${task.id}/files`, validPdf1, 'qa31-ev.pdf', 'application/pdf')
  ck('QA30-04 合法 PDF 证据上传成功', ev.status === 200, `status=${ev.status}`)
  const badExp = await admin.req(`/api/renewals/${task.id}/submit`, { method: 'POST', body: { newExpiryDate: addDays(today, -1) } })
  ck('QA30-04 新到期日早于今天被拒(422)', badExp.status === 422
    && JSON.stringify(badExp.json.data || []).includes('不得早于今天'),
    `${badExp.status} ${badExp.json?.message}`)
  const submitToday = await admin.req(`/api/renewals/${task.id}/submit`, { method: 'POST', body: { newExpiryDate: today } })
  ck('QA30-04 新到期日=今天提交成功', submitToday.status === 200 && submitToday.json.data.new_expiry_date === today,
    `${submitToday.status} ${submitToday.json?.message}`)
  const doneToday = await admin.req(`/api/renewals/${task.id}/complete`, { method: 'POST', body: { newExpiryDate: today } })
  const tAfter = (await admin.req(`/api/credentials/${tCred.id}`)).json.data
  ck('QA30-04 新到期日=今天完成并正确回写', doneToday.status === 200 && tAfter.expiry_date === today,
    `status=${doneToday.status} expiry=${tAfter.expiry_date}`)
  // 定期复核任务 newReviewDate 规则与需求规格一致（须晚于今天）
  const revCred = await mk({ name: 'QA31复核边界凭证', category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', review_date: addDays(today, 10) })
  const revTask = (await admin.req('/api/renewals', { method: 'POST', body: { credentialId: revCred.id, triggerType: 'REVIEW', assigneeUserId: me.id } })).json.data
  await admin.req(`/api/renewals/${revTask.id}/start`, { method: 'POST' })
  await upload(admin, `/api/renewals/${revTask.id}/files`, validPdf1, 'qa31-rev.pdf', 'application/pdf')
  const revToday = await admin.req(`/api/renewals/${revTask.id}/submit`, { method: 'POST', body: { newReviewDate: today } })
  ck('QA30-04 定期复核下次复核日期仍须晚于今天（与需求规格一致）', revToday.status === 422,
    `status=${revToday.status}`)

  // ---------- QA30-05 PDF 可解析性校验 ----------
  const fakePdf = Buffer.from('%PDF-1.4 fake content not real pdf')
  const fakeUp = await upload(admin, `/api/files/credential/${cRoot.id}`, fakePdf, 'QA31-损坏.pdf', 'application/pdf')
  ck('QA30-05 伪造 PDF（仅魔数）被拒并给出可读提示',
    fakeUp.status === 422 && String(fakeUp.json.message).includes('无法解析'),
    `${fakeUp.status} ${fakeUp.json?.message}`)
  const ok1 = await upload(admin, `/api/files/credential/${cRoot.id}`, validPdf1, 'QA31-单页.pdf', 'application/pdf')
  const ok2 = await upload(admin, `/api/files/credential/${cRoot.id}`, validPdf2, 'QA31-两页.pdf', 'application/pdf')
  const okPng = await upload(admin, `/api/files/credential/${cRoot.id}`, png, 'QA31-图片.png', 'image/png')
  ck('QA30-05 正常单页/多页 PDF 与图片类型逻辑不变',
    ok1.status === 200 && ok2.status === 200 && okPng.status === 200,
    `${ok1.status}/${ok2.status}/${okPng.status}`)
  const fakeEv = await upload(admin, `/api/renewals/${revTask.id}/files`, fakePdf, 'QA31-假证据.pdf', 'application/pdf')
  ck('QA30-05 续期证据上传同样拒绝伪造 PDF', fakeEv.status === 422, `status=${fakeEv.status}`)

  // ---------- QA30-06 复核日期不得晚于到期日 ----------
  const badReview = await admin.req('/api/credentials', { method: 'POST', body: {
    owner_user_id: me.id, owner_dept_id: rootDept, name: 'QA31复核晚于到期',
    category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', certificate_number: 'QA31-REV-BAD',
    expiry_date: '2027-01-30', review_date: '2027-10-27'
  } })
  ck('QA30-06 复核日期晚于到期日被拒', badReview.status === 422
    && JSON.stringify(badReview.json.data || []).includes('复核日期不得晚于到期日期'),
    `${badReview.status} ${badReview.json?.message}`)
  const longTerm = await mk({ name: 'QA31长期有效带复核', category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION',
    is_long_term: 1, expiry_date: null, review_date: addDays(today, 400), certificate_number: 'QA31-LT-001' })
  const normalReview = await mk({ name: 'QA31正常复核日期', category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION',
    expiry_date: '2027-12-31', review_date: '2027-06-30', certificate_number: 'QA31-REV-OK' })
  ck('QA30-06 长期有效不限制复核日期、正常保存通过', !!longTerm && !!normalReview)

  // ---------- QA30-07 证照导出 CSV 分类中文化 ----------
  const cPerson = await mk({ name: 'QA31个人学历证', category: 'PERSONAL', subcategory: 'EDUCATION',
    holder_name: 'QA31持证人', education_level: '本科', certificate_number: 'QA31-PER-001' })
  await upload(admin, `/api/files/credential/${cPerson.id}`, png, 'QA31-个人.png', 'image/png')
  const proj = await admin.req('/api/certificate-exports', { method: 'POST', body: {
    name: 'QA31中文分类导出', purpose: '回归核对',
    items: [{ credentialId: cRoot.id, fileId: okPng.json.data.id }, { credentialId: cChild.id, fileId: (await upload(admin, `/api/files/credential/${cChild.id}`, png, 'QA31-子部门.png', 'image/png')).json.data.id },
      { credentialId: cPerson.id, fileId: (await admin.req(`/api/files/credential/${cPerson.id}`)).json.data[0].id }]
  } })
  const gen = await admin.req(`/api/certificate-exports/${proj.json.data.id}/generate`, { method: 'POST', body: {} })
  const zipDl = await admin.req(`/api/certificate-exports/${proj.json.data.id}/download`, { raw: true })
  const unzipper = (await import('unzipper')).default
  const zip = await unzipper.Open.buffer(zipDl.buffer)
  const csvEntry = zip.files.find((f) => f.path === '00_导出清单.csv')
  const csvText = (await csvEntry.buffer()).toString('utf8')
  const csvLines = csvText.replace(/^\uFEFF/, '').trim().split(/\r?\n/)
  const csvHeader = csvLines[0].split(',')
  const csvBody = csvLines.slice(1).map((l) => l.split(','))
  ck('QA30-07 CSV 一级/二级分类为中文标签且保留分类码列',
    gen.status === 200 && csvHeader.includes('分类码')
    && csvBody.some((cols) => cols[2] === '资质证照' && cols[3] === '经营资质' && cols[15] === 'QUALIFICATION/BIZ_QUALIFICATION')
    && csvBody.some((cols) => cols[2] === '员工个人证书' && cols[3] === '学历学位')
    && !csvBody.some((cols) => ['QUALIFICATION', 'PERSONAL'].includes(cols[2]) || ['BIZ_QUALIFICATION', 'EDUCATION'].includes(cols[3])),
    `header=${csvHeader.length} cols=${csvBody.length}`)
  // 清理导出项目，避免影响其他场景
  await admin.req(`/api/certificate-exports/${proj.json.data.id}`, { method: 'DELETE' })

  // ---------- QA30-08 确认导入 batchId 口径 ----------
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('凭证导入')
  ws.columns = TEMPLATE_COLUMNS.map((c) => ({ header: c.label, key: c.key }))
  ws.addRow({ name: 'QA31确认导入凭证', category: '资质证照', subcategory: '经营资质',
    ownerUserName: me.name, ownerDeptName: '总部', expiryDate: '2028-01-01', certificateNumber: 'QA31-IMP-001' })
  const val = await upload(admin, '/api/import-export/validate', Buffer.from(await wb.xlsx.writeBuffer()),
    'QA31-导入.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  const conf = await admin.req('/api/import-export/confirm', { method: 'POST', body: { batchId: val.json.data.batchId } })
  const batches = (await admin.req('/api/import-export/batches')).json.data || []
  ck('QA30-08 确认导入返回数字批次 id 且可查批次历史，保留 stagingBatchId',
    conf.status === 200 && Number.isInteger(conf.json.data.id)
    && batches.some((b) => b.id === conf.json.data.id)
    && conf.json.data.stagingBatchId === conf.json.data.batchId
    && typeof conf.json.data.batchId === 'string',
    JSON.stringify({ id: conf.json.data?.id, batchId: conf.json.data?.batchId }))

  // ---------- QA30-09 通知清理按上海自然日 ----------
  const days = configNumber('notificationReadRetentionDays', 180)
  const cutoff = addDays(today, -days)
  const expectedUpper = shanghaiMidnightUtc(addDays(cutoff, 1))
  const insertNotif = (isRead, createdAt) => db.prepare(`INSERT INTO notifications
    (user_id, type, level, title, body, link_type, is_read, created_at) VALUES (?, 'SYSTEM', 'INFO', 'QA31清理边界', 'x', 'NONE', ?, ?)`)
    .run(me.id, isRead, createdAt)
  // 上界为 cutoff+1 上海 00:00（UTC 16:00）：上界前 1 秒（应删）、上界时刻（应留）、未读老通知（应留）
  const before = new Date(Date.parse(expectedUpper) - 1000).toISOString()
  const at = expectedUpper
  const idDel = Number(insertNotif(1, before).lastInsertRowid)
  const idKeep = Number(insertNotif(1, at).lastInsertRowid)
  const idUnread = Number(insertNotif(0, before).lastInsertRowid)
  const cleaned = cleanupNotifications(today)
  const alive = db.prepare(`SELECT id FROM notifications WHERE id IN (?,?,?)`).all(idDel, idKeep, idUnread).map((r) => r.id)
  ck('QA30-09 cutoff 上界按上海次日零点（UTC 16:00）',
    cleaned.cutoff === cutoff && cleaned.utcUpper === expectedUpper && expectedUpper.endsWith('T16:00:00.000Z'),
    `cutoff=${cleaned.cutoff} upper=${cleaned.utcUpper}`)
  ck('QA30-09 仅清已读超期、保留上海自然日内与未读通知',
    !alive.includes(idDel) && alive.includes(idKeep) && alive.includes(idUnread),
    `alive=${alive.join(',')}`)

  // ---------- QA30-13 通知正文去技术化 ----------
  await upload(admin, `/api/files/credential/${cRoot.id}`, validPdf1, 'QA31-预警证书.pdf', 'application/pdf')
  const expiring = await mk({ name: 'QA31预警凭证', category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', expiry_date: addDays(today, 5) })
  await admin.req('/api/alerts/run', { method: 'POST', body: {} })
  const notifs = (await admin.req('/api/notifications?page=1&pageSize=100')).json.data.items || []
  const forCred = notifs.filter((n) => n.credential_id === expiring.id || n.body.includes('QA31预警凭证'))
  const reviewNotif = notifs.find((n) => n.type === 'REVIEW' && n.body.includes('QA31复核'))
  const bodyText = (forCred[0]?.body || '')
  ck('QA30-13 到期通知正文不含「基准日期」且业务信息完整',
    forCred.length > 0 && !bodyText.includes('基准日期')
    && ['凭证：', '分类：资质证照', '到期日：', '剩余天数：', '当前状态：', '建议动作：'].every((k) => bodyText.includes(k)),
    bodyText.replace(/\n/g, ' | ').slice(0, 140))
  ck('QA30-13 复核提醒面向业务可读且不含技术字样',
    !!reviewNotif && !reviewNotif.body.includes('基准日期')
    && ['凭证：', '分类：', '到期日：', '复核日期为 ', '建议动作：'].every((k) => reviewNotif.body.includes(k)),
    (reviewNotif?.body || '').replace(/\n/g, ' | ').slice(0, 140))

  // ---------- QA30-03 / 10 / 11 / 12 前端契约核对 ----------
  const readFront = (p) => fs.readFileSync('../frontend/src/' + p, 'utf8')
  const dashboard = readFront('views/dashboard/Dashboard.vue')
  const router = readFront('router/index.js')
  const request = readFront('utils/request.js')
  const auditLogs = readFront('views/system/AuditLogs.vue')
  const rules = readFront('utils/rules.js')
  const drawer = readFront('views/renewals/components/TaskDetailDrawer.vue')
  const credList = readFront('views/credentials/CredentialList.vue')
  const deptSelect = readFront('components/DeptTreeSelect.vue')
  ck('QA30-03 工作台饼图关闭外置标签并保留 plain 换行图例',
    dashboard.includes("label: { show: false }") && dashboard.includes("type: 'plain'"))
  ck('QA30-10 路由守卫不弹重复 403 toast 且接口 403 提示保留',
    !router.includes("showMessageOnce('error'") && request.includes("showMessageOnce('error', message || '无权限')"))
  ck('QA30-11 审计日志表格提供横向滚动与最小宽度',
    auditLogs.includes('cm-audit-table-wrap { overflow-x: auto; }') && auditLogs.includes('min-width: 1240px'))
  ck('QA30-12 工作台双列断点下调至 1024',
    dashboard.includes('@media (max-width: 1024px)') && !dashboard.includes('@media (max-width: 1100px)'))
  ck('QA30-01/04/06 前端筛选含下级提示、当天可选与复核日期约束同步',
    deptSelect.includes('cm-dept-tree-popper-inclusive')
    && credList.includes('全部部门（含下级）')
    && drawer.includes('function disableBeforeToday')
    && rules.includes('复核日期不得晚于到期日期'))

  console.log(`\n==== Alpha 31 集成回归：${pass} passed / ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
}
run().catch((e) => { console.error(e); process.exit(1) })
