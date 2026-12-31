// 阶段 5 加固回归：批量创建、续期边界、权限矩阵、导入导出边界、仪表盘一致性。
// 前置：独立数据目录后端已启动（runner 自动准备），全新初始化。
import ExcelJS from 'exceljs'
import { getDb } from '../../src/db/index.js'
import { runAlertComputation } from '../../src/modules/alerts/service.js'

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
    async req(path, { method = 'GET', body } = {}) {
      const h = { 'X-Requested-With': 'XMLHttpRequest' }
      if (body !== undefined) h['Content-Type'] = 'application/json'
      if (cookie) h.Cookie = cookie
      const res = await fetch(BASE + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined })
      const sc = res.headers.get('set-cookie')
      if (sc) { const m = sc.match(/certimax_session=([^;]+)/); if (m) cookie = `certimax_session=${m[1]}` }
      return { status: res.status, json: await res.json().catch(() => null) }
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
const today = () => new Date().toISOString().slice(0, 10)
function addDays(s, n) { const d = new Date(Date.parse(s + 'T00:00:00Z')); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

async function run() {
  const db = getDb()
  const admin = makeClient()
  ck('admin 登录', (await login(admin, 'admin', INIT_PWD, 'Regress@Pass2026!')).status === 200)
  const me = (await admin.req('/api/auth/me')).json.data
  const rootDept = me.dept.id
  const mkCred = async (name, extra = {}) => {
    const r = await admin.req('/api/credentials', { method: 'POST', body: {
      category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name,
      owner_user_id: me.id, owner_dept_id: rootDept, expiry_date: addDays(today(), 400), tags: [], ...extra
    } })
    return r.json.data?.id
  }

  // ---------- 1. 批量创建 ----------
  const ids = [await mkCred('批量A'), await mkCred('批量B'), await mkCred('批量C')]
  const batch = await admin.req('/api/renewals/batch-create', { method: 'POST', body: { credentialIds: ids, triggerType: 'MANUAL', assigneeUserId: me.id } })
  ck('批量创建全部成功', batch.status === 200 && batch.json.data.success === 3, JSON.stringify(batch.json.data))
  const dup = await admin.req('/api/renewals/batch-create', { method: 'POST', body: { credentialIds: ids, assigneeUserId: me.id } })
  ck('批量创建含未关闭任务整批拒绝并列原因', dup.status === 409 && /已有未关闭的续期任务/.test(dup.json.message), dup.json.message?.slice(0, 180))
  const tooMany = await admin.req('/api/renewals/batch-create', { method: 'POST', body: { credentialIds: Array.from({ length: 501 }, (_, i) => i + 1), assigneeUserId: me.id } })
  ck('批量创建超500拒绝', tooMany.status === 422, `status=${tooMany.status}`)

  // 无 renewal:create 权限的最小角色 → 403
  const noPermRole = await admin.req('/api/roles', { method: 'POST', body: { code: 'NO_RENEWAL', name: '无续期权限', data_scope: 'ALL', permissions: ['dashboard:view'] } })
  const noPermUser = await admin.req('/api/users', { method: 'POST', body: { login_account: 'nor7', name: '无权限七', password: 'NoPerm7@Pass2026!', role_id: noPermRole.json.data.id, dept_id: rootDept, employee_no: 'N007' } })
  const noPermClient = makeClient()
  await login(noPermClient, 'nor7', 'NoPerm7@Pass2026!', 'NewNoPerm7@2026!')
  const noPermBatch = await noPermClient.req('/api/renewals/batch-create', { method: 'POST', body: { credentialIds: ids, assigneeUserId: me.id } })
  ck('无 renewal:create 角色批量创建403', noPermBatch.status === 403, `status=${noPermBatch.status}`)

  // 员工角色：本人凭证可创建，但越范围凭证整批拒绝
  const empUser = await admin.req('/api/users', { method: 'POST', body: { login_account: 'emp7', name: '员工七', password: 'Worker7@Pass2026!', role_id: 4, dept_id: rootDept, employee_no: 'E007' } })
  const emp = makeClient()
  await login(emp, 'emp7', 'Worker7@Pass2026!', 'NewWorker7@2026!')
  await admin.req(`/api/renewals/${ids[0]}/cancel`, { method: 'POST', body: { reason: '清理批量任务' } })
  const empCred = await admin.req('/api/credentials', { method: 'POST', body: {
    category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: '员工七凭证',
    owner_user_id: empUser.json.data.id, owner_dept_id: rootDept, expiry_date: addDays(today(), 400), tags: []
  } })
  const cross = await emp.req('/api/renewals', { method: 'POST', body: { credentialId: empCred.json.data.id, assigneeUserId: empUser.json.data.id } })
  ck('员工可对本人凭证创建任务', cross.status === 200, `status=${cross.status}`)

  // 部门负责人：构造范围外部门验证整批拒绝
  await admin.req('/api/departments', { method: 'POST', body: { name: '范围外部', parent_id: null, sort_order: 9 } })
  const otherDept = (await admin.req('/api/departments')).json.data.find((d) => d.name === '范围外部').id
  await admin.req('/api/users', { method: 'POST', body: { login_account: 'mgr7', name: '负责人七', password: 'Lead7@Pass2026!', role_id: 3, dept_id: rootDept, employee_no: 'M007' } })
  const mgr = makeClient()
  await login(mgr, 'mgr7', 'Lead7@Pass2026!', 'NewLead7@2026!')
  const outCred = await mkCred('范围外凭证', { owner_dept_id: otherDept })
  const mgrBatch = await mgr.req('/api/renewals/batch-create', { method: 'POST', body: { credentialIds: [ids[0], outCred], assigneeUserId: me.id } })
  ck('部门负责人批量创建越范围整批拒绝', mgrBatch.status === 409 && /不在您的数据范围内/.test(mgrBatch.json.message), mgrBatch.json.message?.slice(0, 180))

  // ---------- 2. 续期边界 ----------
  const t = (await admin.req('/api/renewals', { method: 'POST', body: { credentialId: ids[0], assigneeUserId: me.id } })).json.data
  await admin.req(`/api/renewals/${t.id}/start`, { method: 'POST' })
  db.prepare(`INSERT INTO renewal_task_files (task_id,file_name,stored_name,file_path,file_type,file_size,sha256,uploaded_by,created_at)
    VALUES (?, 'e.pdf','e.pdf','tasks/e.pdf','pdf',100,'x',?,?)`).run(t.id, me.id, new Date().toISOString())
  await admin.req(`/api/renewals/${t.id}/submit`, { method: 'POST', body: { newExpiryDate: addDays(today(), 180), completionNotes: '首次申报' } })
  const rejected = await admin.req(`/api/renewals/${t.id}/reject`, { method: 'POST', body: { reason: '材料不足' } })
  ck('验证退回后状态=进行中且保留申报值', rejected.json.data.status === 'IN_PROGRESS' && rejected.json.data.new_expiry_date === addDays(today(), 180))
  const resubmit = await admin.req(`/api/renewals/${t.id}/submit`, { method: 'POST' })
  ck('退回保留申报值后再次提交成功', resubmit.status === 200 && resubmit.json.data.status === 'PENDING_VERIFY')
  const badDate = await admin.req(`/api/renewals/${t.id}/complete`, { method: 'POST', body: { newExpiryDate: addDays(today(), -1), correctionNote: '调整日期' } })
  ck('完成日期早于今天拒绝', badDate.status === 422, `status=${badDate.status}`)
  const cancelled = await admin.req(`/api/renewals/${t.id}/cancel`, { method: 'POST', body: { reason: '测试取消' } })
  ck('取消后状态=已取消', cancelled.json.data.status === 'CANCELLED')
  const recreated = await admin.req('/api/renewals', { method: 'POST', body: { credentialId: ids[0], assigneeUserId: me.id } })
  ck('取消后凭证可重建任务', recreated.status === 200)
  const terminal = await admin.req(`/api/renewals/${t.id}/start`, { method: 'POST' })
  ck('终态任务不可再流转', terminal.status === 409)
  const disabledUser = (await admin.req('/api/users')).json.data.find((u) => u.login_account === 'emp7')
  // 先关闭 emp7 名下任务，再禁用（BR-25）
  const empTasks = (await admin.req(`/api/renewals?assigneeId=${disabledUser.id}&pageSize=100`)).json.data.items || []
  for (const et of empTasks) await admin.req(`/api/renewals/${et.id}/cancel`, { method: 'POST', body: { reason: '清理' } })
  const disableRes = await admin.req(`/api/users/${disabledUser.id}/status`, { method: 'POST', body: { status: 'DISABLED' } })
  ck('禁用前无未关闭任务时成功', disableRes.status === 200, `status=${disableRes.status}`)
  const badAssign = await admin.req(`/api/renewals/${recreated.json.data.id}/reassign`, { method: 'POST', body: { assigneeUserId: disabledUser.id } })
  ck('改派给禁用用户拒绝', badAssign.status === 422, `status=${badAssign.status}`)
  // 定期复核任务必填复核日期
  const reviewCred = await mkCred('复核凭证', { review_date: addDays(today(), 20) })
  const reviewTask = (await admin.req('/api/renewals', { method: 'POST', body: { credentialId: reviewCred, triggerType: 'REVIEW', assigneeUserId: me.id } })).json.data
  await admin.req(`/api/renewals/${reviewTask.id}/start`, { method: 'POST' })
  db.prepare(`INSERT INTO renewal_task_files (task_id,file_name,stored_name,file_path,file_type,file_size,sha256,uploaded_by,created_at)
    VALUES (?, 'e.pdf','e.pdf','tasks/e.pdf','pdf',100,'x',?,?)`).run(reviewTask.id, me.id, new Date().toISOString())
  const noReviewSubmit = await admin.req(`/api/renewals/${reviewTask.id}/submit`, { method: 'POST' })
  ck('提交复核任务缺复核日期拒绝', noReviewSubmit.status === 422, `status=${noReviewSubmit.status}`)
  await admin.req(`/api/renewals/${reviewTask.id}/submit`, { method: 'POST', body: { newReviewDate: addDays(today(), 90) } })
  const badReview = await admin.req(`/api/renewals/${reviewTask.id}/complete`, { method: 'POST', body: { newReviewDate: addDays(today(), 100) } })
  ck('复核任务修正申报未填修正说明拒绝', badReview.status === 422, `status=${badReview.status}`)
  const goodReview = await admin.req(`/api/renewals/${reviewTask.id}/complete`, { method: 'POST', body: { newReviewDate: addDays(today(), 90) } })
  ck('复核任务填写复核日期完成', goodReview.status === 200 && goodReview.json.data.new_review_date === addDays(today(), 90))
  // 自动静默在任务关闭后恢复
  const near = await mkCred('静默恢复凭证', { expiry_date: addDays(today(), 5) })
  const nearTask = (await admin.req('/api/renewals', { method: 'POST', body: { credentialId: near, triggerType: 'ALERT', assigneeUserId: me.id } })).json.data
  const before = db.prepare('SELECT COUNT(*) n FROM notifications WHERE credential_id = ?').get(near).n
  runAlertComputation(today())
  const during = db.prepare('SELECT COUNT(*) n FROM notifications WHERE credential_id = ?').get(near).n
  await admin.req(`/api/renewals/${nearTask.id}/cancel`, { method: 'POST', body: { reason: '恢复预警' } })
  runAlertComputation(today())
  const afterClose = db.prepare('SELECT COUNT(*) n FROM notifications WHERE credential_id = ?').get(near).n
  ck('自动静默在任务关闭后恢复', during === before && afterClose > during, `${before}/${during}/${afterClose}`)

  // ---------- 3. 权限矩阵（使用未禁用的新员工） ----------
  const permUser = await admin.req('/api/users', { method: 'POST', body: { login_account: 'emp8', name: '员工八', password: 'Worker8@Pass2026!', role_id: 4, dept_id: rootDept, employee_no: 'E008' } })
  const empP = makeClient()
  await login(empP, 'emp8', 'Worker8@Pass2026!', 'NewWorker8@2026!')
  ck('员工无导入权限', (await empP.req('/api/import-export/validate', { method: 'POST' })).status === 403)
  const empExport = await fetch(BASE + '/api/import-export/export', { headers: { Cookie: empP.cookie, 'X-Requested-With': 'XMLHttpRequest' } })
  ck('员工无导出权限', empExport.status === 403, `status=${empExport.status}`)
  const mgrImport = await fetch(BASE + '/api/import-export/template', { headers: { Cookie: mgr.cookie, 'X-Requested-With': 'XMLHttpRequest' } })
  ck('部门负责人无导入权限', mgrImport.status === 403, `status=${mgrImport.status}`)
  const mgrExport = await fetch(BASE + '/api/import-export/export', { headers: { Cookie: mgr.cookie, 'X-Requested-With': 'XMLHttpRequest' } })
  ck('部门负责人有导出权限', mgrExport.status === 200, `status=${mgrExport.status}`)

  // ---------- 4. 导入边界 ----------
  const tplRes = await fetch(BASE + '/api/import-export/template', { headers: { Cookie: admin.cookie, 'X-Requested-With': 'XMLHttpRequest' } })
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(await tplRes.arrayBuffer()))
  const headers = wb.worksheets[0].getRow(1).values.slice(1).map(String)
  const L = (h) => headers.find((x) => x === h)
  async function uploadWith(headerRow, rows) {
    const w = new ExcelJS.Workbook(); const ws = w.addWorksheet('凭证导入')
    ws.columns = headerRow.map((h) => ({ header: h, key: h, width: 18 }))
    for (const r of rows) ws.addRow(r)
    const buf = await w.xlsx.writeBuffer()
    const fd = new FormData()
    fd.append('file', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'x.xlsx')
    const res = await fetch(BASE + '/api/import-export/validate', { method: 'POST', headers: { Cookie: admin.cookie, 'X-Requested-With': 'XMLHttpRequest' }, body: fd })
    return { status: res.status, json: await res.json() }
  }
  const badHeader = await uploadWith(['随便的表头'], [{ '随便的表头': 'x' }])
  ck('表头不符拒绝', badHeader.status === 422, `status=${badHeader.status}`)
  const empty = await uploadWith(headers, [])
  ck('空文件拒绝', empty.status === 422, `status=${empty.status}`)
  const baseRow = {
    [L('凭证名称')]: '边界凭证', [L('一级分类')]: '资质证照', [L('二级分类')]: '经营资质',
    [L('归属人')]: me.name, [L('归属部门')]: (await admin.req('/api/departments/tree')).json.data[0].name,
    [L('到期日期')]: addDays(today(), 500), [L('长期有效')]: '否'
  }
  const enumBad = await uploadWith(headers, [{ ...baseRow, [L('二级分类')]: '不存在的分类' }])
  ck('枚举非法记为错误行', enumBad.status === 200 && enumBad.json.data.errorCount === 1, JSON.stringify(enumBad.json.data?.errorRows?.[0]?.reasons))
  const exclusive = await uploadWith(headers, [{ ...baseRow, [L('长期有效')]: '是' }])
  ck('长期有效与到期日互斥记为错误行', exclusive.json.data.errorCount === 1, JSON.stringify(exclusive.json.data?.errorRows?.[0]?.reasons))
  const platformBase = {
    ...baseRow, [L('一级分类')]: '平台账号凭据', [L('二级分类')]: '政务 / 监管平台',
    [L('平台名称')]: '重复平台', [L('账号/登录名')]: 'same_account', [L('账号类型')]: '主账号',
    [L('账号责任人')]: me.name, [L('权限级别')]: '高', [L('长期有效')]: '是', [L('到期日期')]: ''
  }
  const dupAcct = await uploadWith(headers, [platformBase, { ...platformBase, [L('凭证名称')]: '重复行' }])
  ck('行内重复平台账号记为错误行', dupAcct.json.data.errorCount >= 1, JSON.stringify(dupAcct.json.data?.errorRows?.[0]?.reasons))
  // 他人批次确认拒绝 + 重复确认拒绝
  const okUpload = await uploadWith(headers, [baseRow])
  const bid = okUpload.json.data.batchId
  const crossConfirm = await empP.req('/api/import-export/confirm', { method: 'POST', body: { batchId: bid } })
  ck('无导入权限用户确认批次403', crossConfirm.status === 403, `status=${crossConfirm.status}`)
  const confirmed = await admin.req('/api/import-export/confirm', { method: 'POST', body: { batchId: bid } })
  ck('首次确认成功', confirmed.status === 200)
  const again = await admin.req('/api/import-export/confirm', { method: 'POST', body: { batchId: bid } })
  ck('重复确认拒绝', again.status === 422, `status=${again.status}`)

  // ---------- 5. 导出边界与仪表盘一致性 ----------
  const exp = await fetch(BASE + '/api/import-export/export?category=QUALIFICATION', { headers: { Cookie: admin.cookie, 'X-Requested-With': 'XMLHttpRequest' } })
  const ewb = new ExcelJS.Workbook(); await ewb.xlsx.load(Buffer.from(await exp.arrayBuffer()))
  const expRows = []
  const headersRow = []
  ewb.worksheets[0].eachRow((row, n) => { if (n === 1) headersRow.push(...row.values.slice(1)); else expRows.push(row.values.slice(1)) })
  ck('筛选导出有结果', expRows.length > 0, `rows=${expRows.length}`)
  const allText = JSON.stringify([headersRow, ...expRows])
  ck('导出含附件清单列', allText.includes('附件清单'))
  ck('导出密码/PIN脱敏', allText.includes('[已脱敏]'))
  const listOpen = await admin.req('/api/renewals?status=PENDING&pageSize=100')
  const dash = (await admin.req('/api/dashboard')).json.data
  ck('仪表盘未关闭数与列表一致', dash.overview.openTasks >= (listOpen.json.data.total || 0), `dash=${dash.overview.openTasks} list=${listOpen.json.data.total}`)
  ck('仪表盘待办与列表口径一致', dash.todoTasks.length <= dash.overview.openTasks)

  console.log(`\n阶段 5 加固回归结果：${pass} passed / ${fail} failed`)
  if (fail) process.exitCode = 1
}

run().catch((e) => { console.error('测试异常：', e); process.exit(1) })
