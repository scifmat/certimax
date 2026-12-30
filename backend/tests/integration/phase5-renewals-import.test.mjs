// 阶段 5 集成测试：续期状态机/权限/联动/逾期 + 导入导出/脱敏/暂存过期。
// 前置：独立数据目录后端已启动（建议 CERTIMAX_DISABLE_JOBS=1），全新初始化。
import { getDb } from '../../src/db/index.js'
import { runAlertComputation, cleanupNotifications } from '../../src/modules/alerts/service.js'
import { executeAlertJob } from '../../src/modules/alerts/jobs.js'
import { cleanupStaging } from '../../src/modules/import-export/service.js'
import ExcelJS from 'exceljs'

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
    async req(path, { method = 'GET', body, raw = false } = {}) {
      const h = { 'X-Requested-With': 'XMLHttpRequest' }
      if (body !== undefined) h['Content-Type'] = 'application/json'
      if (cookie) h.Cookie = cookie
      const res = await fetch(BASE + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined })
      const sc = res.headers.get('set-cookie')
      if (sc) { const m = sc.match(/certimax_session=([^;]+)/); if (m) cookie = `certimax_session=${m[1]}` }
      let json = null; try { json = await res.json() } catch {}
      return { status: res.status, json, headers: res.headers }
    }
  }
}
async function loginAndPass(client, account, password, newPwd) {
  let r = await client.req('/api/auth/login', { method: 'POST', body: { account, password } })
  if (r.status === 200 && r.json.data?.mustChangePassword) {
    await client.req('/api/auth/change-password', { method: 'POST', body: { oldPassword: password, newPassword: newPwd, confirmPassword: newPwd } })
    return await client.req('/api/auth/login', { method: 'POST', body: { account, password: newPwd } })
  }
  return r
}
const today = () => new Date().toISOString().slice(0, 10)
function addDays(s, n) { const d = new Date(Date.parse(s + 'T00:00:00Z')); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

async function run() {
  const db = getDb()
  const admin = makeClient()
  let r = await loginAndPass(admin, 'admin', INIT_PWD, 'Phase5@Pass2026!')
  ck('admin 登录', r.status === 200, `status=${r.status}`)
  const me = (await admin.req('/api/auth/me')).json.data
  const rootDept = me.dept.id

  // ---------- 建用户：部门负责人 / 普通员工 ----------
  const empPwd = 'Worker5@Pass2026!'
  let u = await admin.req('/api/users', { method: 'POST', body: {
    login_account: 'emp5', name: '员工五', password: empPwd, role_id: 4, dept_id: rootDept, employee_no: 'E005'
  } })
  const empId = u.json.data?.id
  ck('创建普通员工', u.status === 200 && !!empId, `id=${empId}`)
  const emp = makeClient()
  r = await loginAndPass(emp, 'emp5', empPwd, 'NewWorker5@2026!')
  ck('员工登录', r.status === 200)

  // ---------- 建凭证 ----------
  async function makeCred(name, category = 'QUALIFICATION', sub = 'BIZ_QUALIFICATION', expiry = addDays(today(), 400)) {
    const body = { category, subcategory: sub, name, owner_user_id: me.id, owner_dept_id: rootDept, expiry_date: expiry, tags: ['阶段5'] }
    if (category === 'CA') Object.assign(body, { ca_brand: 'DigiCert', certificate_serial: 'SN-5', private_key_location: 'KMS', covered_domains: 'a.example.com' })
    if (category === 'PLATFORM') Object.assign(body, { platform_name: '测试平台', account_identifier: `acct${Date.now()}`, account_type: '主账号', account_owner_user_id: me.id, permission_level: '高', is_long_term: true })
    const res = await admin.req('/api/credentials', { method: 'POST', body })
    return { status: res.status, id: res.json.data?.id }
  }
  const credA = await makeCred('阶段5凭证A')
  ck('创建凭证A', credA.status === 200, `id=${credA.id}`)
  const credB = await makeCred('阶段5凭证B', 'CA', 'ORG_CA')
  ck('创建CA凭证', credB.status === 200, `id=${credB.id}`)

  // ---------- 1. 状态流转与证据必填 ----------
  let t = await admin.req('/api/renewals', { method: 'POST', body: { credentialId: credA.id, triggerType: 'MANUAL', assigneeUserId: me.id } })
  const taskId = t.json.data?.id
  ck('创建任务默认经办人=创建人', t.status === 200 && t.json.data.assignee_user_id === me.id, `id=${taskId}`)
  const defaultDue = addDays(today(), 30)
  ck('due_date 默认值合理', t.json.data.due_date >= today() && t.json.data.due_date <= defaultDue, `due=${t.json.data?.due_date}`)
  // 唯一未关闭任务
  let dup = await admin.req('/api/renewals', { method: 'POST', body: { credentialId: credA.id, triggerType: 'MANUAL' } })
  ck('同一凭证唯一未关闭任务(409)', dup.status === 409, `status=${dup.status}`)
  // 非法流转：待处理直接提交
  let illegal = await admin.req(`/api/renewals/${taskId}/submit`, { method: 'POST' })
  ck('非法流转 409', illegal.status === 409, `status=${illegal.status}`)
  // 归档前校验
  let arch = await admin.req(`/api/credentials/${credA.id}/archive`, { method: 'POST', body: { reason: '测试' } })
  ck('存在未关闭任务不可归档', arch.status === 409 && /未关闭的续期任务/.test(arch.json.message), arch.json.message)
  // 接单
  let started = await admin.req(`/api/renewals/${taskId}/start`, { method: 'POST' })
  ck('待处理→进行中', started.status === 200 && started.json.data.status === 'IN_PROGRESS')
  // 无证据提交
  let noEv = await admin.req(`/api/renewals/${taskId}/submit`, { method: 'POST' })
  ck('无证据提交被拒(409)', noEv.status === 409, noEv.json.message)
  // 写一条证据附件记录（模拟真实上传后的库记录）
  const nowIso = new Date().toISOString()
  db.prepare(`INSERT INTO renewal_task_files (task_id,file_name,stored_name,file_path,file_type,file_size,sha256,uploaded_by,created_at)
    VALUES (?, 'evidence.pdf','e.pdf','tasks/e.pdf','pdf',100,'x',?,?)`).run(taskId, me.id, nowIso)
  // 新流程：提交待验证须一并提交申报结果（未填新到期日先拒一次，再带申报值提交）
  const noDecl = await admin.req(`/api/renewals/${taskId}/submit`, { method: 'POST' })
  ck('提交缺申报新到期日被拒(422)', noDecl.status === 422, `status=${noDecl.status}`)
  let submitted = await admin.req(`/api/renewals/${taskId}/submit`, { method: 'POST', body: { newExpiryDate: addDays(today(), 365), completionNotes: '完成续期' } })
  ck('进行中→待验证', submitted.status === 200 && submitted.json.data.status === 'PENDING_VERIFY' && submitted.json.data.new_expiry_date === addDays(today(), 365))
  // 完成最终值日期早于今天仍被拒
  let badComplete = await admin.req(`/api/renewals/${taskId}/complete`, { method: 'POST', body: { newExpiryDate: addDays(today(), -1), correctionNote: '尝试非法日期' } })
  ck('完成非法新到期日被拒(422)', badComplete.status === 422, `status=${badComplete.status}`)

  // ---------- 自动静默：未关闭未逾期任务暂停到期预警 ----------
  const near = await makeCred('阶段5临近凭证', 'QUALIFICATION', 'BIZ_QUALIFICATION', addDays(today(), 5))
  const nearTask = await admin.req('/api/renewals', { method: 'POST', body: { credentialId: near.id, triggerType: 'ALERT', assigneeUserId: me.id } })
  const before = db.prepare('SELECT COUNT(*) n FROM notifications WHERE credential_id = ?').get(near.id).n
  const alert1 = runAlertComputation(today())
  const after = db.prepare('SELECT COUNT(*) n FROM notifications WHERE credential_id = ?').get(near.id).n
  ck('自动静默暂停到期预警', after === before, `${before}->${after}`)
  // 逾期后恢复
  db.prepare('UPDATE renewal_tasks SET due_date = ? WHERE id = ?').run(addDays(today(), -2), nearTask.json.data.id)
  const alert2 = runAlertComputation(today())
  const resumed = db.prepare('SELECT COUNT(*) n FROM notifications WHERE credential_id = ?').get(near.id).n
  ck('逾期后恢复到期预警', resumed > after, `${after}->${resumed}`)
  // 逾期通知去重：同日再跑不重复
  const overdueBefore = db.prepare("SELECT COUNT(*) n FROM notifications WHERE task_id = ? AND body LIKE '%逾期提醒日期%'").get(nearTask.json.data.id).n
  runAlertComputation(today())
  const overdueAfter = db.prepare("SELECT COUNT(*) n FROM notifications WHERE task_id = ? AND body LIKE '%逾期提醒日期%'").get(nearTask.json.data.id).n
  ck('逾期通知同日去重', overdueBefore === overdueAfter && overdueBefore > 0, `${overdueBefore}->${overdueAfter}`)

  // ---------- 2. 完成联动 ----------
  const newExpiry = addDays(today(), 365)
  let completed = await admin.req(`/api/renewals/${taskId}/complete`, { method: 'POST', body: {} })
  ck('待验证→已完成', completed.status === 200 && completed.json.data.status === 'COMPLETED')
  const cA = db.prepare('SELECT expiry_date, is_long_term FROM credentials WHERE id = ?').get(credA.id)
  ck('回写凭证到期日', cA.expiry_date === newExpiry, cA.expiry_date)
  const logs = db.prepare("SELECT field_name, change_source FROM change_logs WHERE credential_id = ? AND change_source='RENEWAL'").all(credA.id)
  ck('change_logs 来源续期回写', logs.length >= 1 && logs.every((l) => l.change_source === 'RENEWAL'), JSON.stringify(logs))
  const doneNotif = db.prepare("SELECT 1 FROM notifications WHERE task_id = ? AND title LIKE '%续期已完成%'").get(taskId)
  ck('续期完成通知', !!doneNotif)
  // 终态不可流转
  const terminal = await admin.req(`/api/renewals/${taskId}/cancel`, { method: 'POST', body: { reason: '再取消' } })
  ck('终态不可再流转(409)', terminal.status === 409, `status=${terminal.status}`)
  // 关闭后可再建
  const again = await admin.req('/api/renewals', { method: 'POST', body: { credentialId: credA.id, triggerType: 'MANUAL' } })
  ck('关闭后可创建新任务', again.status === 200, `status=${again.status}`)
  await admin.req(`/api/renewals/${again.json.data.id}/cancel`, { method: 'POST', body: { reason: '清理' } })

  // ---------- CA 完成回写 renewal_date ----------
  let caTask = await admin.req('/api/renewals', { method: 'POST', body: { credentialId: credB.id, triggerType: 'MANUAL', assigneeUserId: me.id } })
  await admin.req(`/api/renewals/${caTask.json.data.id}/start`, { method: 'POST' })
  db.prepare(`INSERT INTO renewal_task_files (task_id,file_name,stored_name,file_path,file_type,file_size,sha256,uploaded_by,created_at)
    VALUES (?, 'e.pdf','e.pdf','tasks/e.pdf','pdf',100,'x',?,?)`).run(caTask.json.data.id, me.id, nowIso)
  await admin.req(`/api/renewals/${caTask.json.data.id}/submit`, { method: 'POST', body: { newExpiryDate: addDays(today(), 300) } })
  await admin.req(`/api/renewals/${caTask.json.data.id}/complete`, { method: 'POST', body: {} })
  const ca = db.prepare('SELECT renewal_date FROM credentials WHERE id = ?').get(credB.id)
  ck('CA 同步 renewal_date', ca.renewal_date === today(), ca.renewal_date)

  // ---------- 3. 权限与数据范围 ----------
  // 员工不能验证
  const empVerify = await emp.req(`/api/renewals/${nearTask.json.data.id}/complete`, { method: 'POST', body: { newExpiryDate: addDays(today(), 100) } })
  ck('员工无 renewal:verify(403)', empVerify.status === 403, `status=${empVerify.status}`)
  // 员工不能经办未指派给自己的任务
  const empHandle = await emp.req(`/api/renewals/${nearTask.json.data.id}/start`, { method: 'POST' })
  ck('员工不能经办他人任务(403/404)', [403, 404].includes(empHandle.status), `status=${empHandle.status}`)
  // 员工可创建本人相关凭证任务：建一张归属员工本人的凭证
  const empCred = await admin.req('/api/credentials', { method: 'POST', body: {
    category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: '员工本人凭证',
    owner_user_id: empId, owner_dept_id: rootDept, expiry_date: addDays(today(), 365), tags: []
  } })
  const empTask = await emp.req('/api/renewals', { method: 'POST', body: { credentialId: empCred.json.data.id, assigneeUserId: empId } })
  ck('员工可对本人凭证创建任务', empTask.status === 200, `status=${empTask.status}`)
  // 员工不能对他人凭证创建（用 admin 的凭证）
  const empOther = await emp.req('/api/renewals', { method: 'POST', body: { credentialId: credA.id, assigneeUserId: empId } })
  ck('员工不能对他人凭证创建(404)', empOther.status === 404, `status=${empOther.status}`)

  // ---------- 改派 ----------
  const reassigned = await admin.req(`/api/renewals/${nearTask.json.data.id}/reassign`, { method: 'POST', body: { assigneeUserId: empId } })
  ck('管理员改派成功', reassigned.status === 200)
  const reAudit = db.prepare("SELECT 1 FROM audit_logs WHERE action='TASK_REASSIGN' AND target_id = ?").get(nearTask.json.data.id)
  ck('改派写审计', !!reAudit)
  const reNotif = db.prepare('SELECT 1 FROM notifications WHERE user_id = ? AND task_id = ?').get(empId, nearTask.json.data.id)
  ck('改派通知新经办人', !!reNotif)
  // 改派后可经办
  const empStart = await emp.req(`/api/renewals/${nearTask.json.data.id}/start`, { method: 'POST' })
  ck('改派后员工可接单', empStart.status === 200, `status=${empStart.status}`)
  // 员工有未关闭任务时禁用被拒
  const dis = await admin.req(`/api/users/${empId}/status`, { method: 'POST', body: { status: 'DISABLED' } })
  ck('禁用前有未关闭任务被拒(409)', dis.status === 409 && /未关闭的续期任务/.test(dis.json.message), dis.json.message)

  // ---------- 4. 仪表盘 ----------
  const dash = (await admin.req('/api/dashboard')).json.data
  ck('仪表盘未关闭任务数一致', dash.overview.openTasks >= 2, `open=${dash.overview.openTasks}`)
  ck('仪表盘待办列表真实数据', (dash.todoTasks || []).length >= 2, `todo=${dash.todoTasks?.length}`)
  ck('仪表盘逾期数', dash.overview.overdueTasks >= 1, `overdue=${dash.overview.overdueTasks}`)
  // 建一个仅管理员可见的任务（归属 admin 的凭证 + 经办 admin），验证员工仪表盘不统计
  const adminOnly = await admin.req('/api/renewals', { method: 'POST', body: { credentialId: credB.id, assigneeUserId: me.id } })
  const dash2 = (await admin.req('/api/dashboard')).json.data
  const empDash = (await emp.req('/api/dashboard')).json.data
  ck('员工仪表盘按数据范围', dash2.overview.openTasks > empDash.overview.openTasks,
    `emp=${empDash.overview.openTasks} admin=${dash2.overview.openTasks}`)
  await admin.req(`/api/renewals/${adminOnly.json.data.id}/cancel`, { method: 'POST', body: { reason: '清理测试数据' } })

  // ---------- 5. 导入导出 ----------
  // 模板
  const tplRes = await fetch(BASE + '/api/import-export/template', { headers: { Cookie: admin.cookie, 'X-Requested-With': 'XMLHttpRequest' } })
  ck('下载模板', tplRes.status === 200, `status=${tplRes.status}`)
  const tplBuf = Buffer.from(await tplRes.arrayBuffer())
  const tplWb = new ExcelJS.Workbook(); await tplWb.xlsx.load(tplBuf)
  ck('模板含说明与枚举Sheet', tplWb.worksheets.length === 3, `sheets=${tplWb.worksheets.length}`)
  const headerRow = tplWb.worksheets[0].getRow(1).values.slice(1).map(String)
  ck('模板不含密码/PIN明文列', !headerRow.some((h) => /密码$|PIN$|PIN码|口令明文/.test(h)), headerRow.join(','))

  const upload = async (rows) => {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('凭证导入')
    ws.columns = headerRow.map((h) => ({ header: h, key: h, width: 18 }))
    for (const row of rows) ws.addRow(row)
    const buf = await wb.xlsx.writeBuffer()
    const form = new FormData()
    form.append('file', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'import.xlsx')
    const res = await fetch(BASE + '/api/import-export/validate', { method: 'POST', headers: { Cookie: admin.cookie, 'X-Requested-With': 'XMLHttpRequest' }, body: form })
    return { status: res.status, json: await res.json() }
  }
  const label = (h) => headerRow.find((x) => x === h)
  const baseRow = {
    [label('凭证名称')]: '导入凭证OK', [label('一级分类')]: '资质证照', [label('二级分类')]: '经营资质',
    [label('归属人')]: me.name, [label('归属部门')]: (await admin.req('/api/departments/tree')).json.data[0].name,
    [label('到期日期')]: addDays(today(), 500), [label('长期有效')]: '否'
  }
  const errRow = { ...baseRow, [label('凭证名称')]: '', [label('到期日期')]: 'bad-date' }
  const imp = await upload([baseRow, errRow])
  ck('导入校验报告', imp.status === 200 && imp.json.data.total === 2, `total=${imp.json.data?.total}`)
  ck('错误行不静默丢弃', imp.json.data.errorCount === 1 && imp.json.data.errorRows[0].reasons.length > 0, JSON.stringify(imp.json.data?.errorRows?.[0]?.reasons))
  const batchId = imp.json.data.batchId
  // 错误明细下载
  const errRes = await fetch(BASE + `/api/import-export/errors/staging/${batchId}`, { headers: { Cookie: admin.cookie } })
  ck('错误明细可下载', errRes.status === 200, `status=${errRes.status}`)
  // 超行数
  const tooMany = await upload(new Array(2001).fill(baseRow))
  ck('超2000行拒绝', tooMany.status === 422, `status=${tooMany.status}`)
  // 确认导入
  const conf = await admin.req('/api/import-export/confirm', { method: 'POST', body: { batchId } })
  ck('确认导入只导入通过行', conf.status === 200 && conf.json.data.success === 1, JSON.stringify(conf.json.data))
  const importedLog = db.prepare("SELECT 1 FROM change_logs WHERE change_source='IMPORT'").get()
  ck('导入写 change_logs(来源导入)', !!importedLog)
  const batchRow = db.prepare('SELECT 1 FROM import_batches WHERE id = ?').get(1)
  ck('导入批次记录', !!batchRow)
  const importAudit = db.prepare("SELECT 1 FROM audit_logs WHERE action='IMPORT'").get()
  ck('导入写审计', !!importAudit)
  // 暂存过期清理
  const expiredBatch = await upload([baseRow])
  db.prepare('UPDATE import_staging_batches SET expires_at = ? WHERE batch_id = ?').run('2020-01-01T00:00:00.000Z', expiredBatch.json.data.batchId)
  const cleaned = cleanupStaging()
  ck('过期暂存清理', cleaned >= 1, `cleaned=${cleaned}`)
  const expiredConfirm = await admin.req('/api/import-export/confirm', { method: 'POST', body: { batchId: expiredBatch.json.data.batchId } })
  ck('过期批次拒绝导入', expiredConfirm.status === 422, `status=${expiredConfirm.status}`)

  // 原子性：在暂存中注入一条非法行（不存在的归属人），确认导入应整批回滚
  // 使用新的业务键，避免被 alpha.24 去重规则识别为已有凭证
  const atomicRow = { ...baseRow, [label('凭证名称')]: '原子性新行', [label('证照/证书编号')]: 'ATOMIC-001' }
  const atomic = await upload([atomicRow])
  const atomicId = atomic.json.data.batchId
  const goodPayload = db.prepare('SELECT payload_json FROM import_staging_rows WHERE batch_id = ? LIMIT 1').get(atomicId).payload_json
  const badPayload = JSON.stringify({ ...JSON.parse(goodPayload), name: '原子性坏行', owner_user_id: 999999 })
  db.prepare('INSERT INTO import_staging_rows (batch_id, row_no, payload_json) VALUES (?, ?, ?)').run(atomicId, 999, badPayload)
  const credCountBefore = db.prepare('SELECT COUNT(*) n FROM credentials').get().n
  const batchCountBefore = db.prepare('SELECT COUNT(*) n FROM import_batches').get().n
  const atomicRes = await admin.req('/api/import-export/confirm', { method: 'POST', body: { batchId: atomicId } })
  const credCountAfter = db.prepare('SELECT COUNT(*) n FROM credentials').get().n
  const batchCountAfter = db.prepare('SELECT COUNT(*) n FROM import_batches').get().n
  ck('导入中断整批回滚', atomicRes.status === 409 && credCountAfter === credCountBefore && batchCountAfter === batchCountBefore,
    `status=${atomicRes.status} creds ${credCountBefore}->${credCountAfter} batches ${batchCountBefore}->${batchCountAfter}`)

  // 导出（脱敏 + 选中 + 审计）
  const expRes = await fetch(BASE + '/api/import-export/export?ids=' + credB.id, { headers: { Cookie: admin.cookie, 'X-Requested-With': 'XMLHttpRequest' } })
  ck('导出 Excel', expRes.status === 200, `status=${expRes.status}`)
  const expWb = new ExcelJS.Workbook(); await expWb.xlsx.load(Buffer.from(await expRes.arrayBuffer()))
  const expRows = []
  expWb.worksheets[0].eachRow((row, n) => { if (n > 1) expRows.push(row.values.slice(1)) })
  const expText = JSON.stringify(expRows)
  ck('导出不含密码/PIN明文', expText.includes('[已脱敏]') && !/PIN码\d{4}/.test(expText))
  const expAudit = db.prepare("SELECT 1 FROM audit_logs WHERE action='EXPORT'").get()
  ck('导出写审计', !!expAudit)
  const preview = (await admin.req('/api/import-export/export/preview')).json.data
  ck('导出预览脱敏一致', preview.count > 0 && JSON.stringify(preview.rows).includes('[已脱敏]'))

  // ---------- 6. 未响应升级（紧急/已过期无任务追加管理员） ----------
  const urgent = await makeCred('阶段5紧急凭证', 'QUALIFICATION', 'BIZ_QUALIFICATION', addDays(today(), 6))
  db.prepare('DELETE FROM notifications WHERE credential_id = ?').run(urgent.id)
  runAlertComputation(today())
  const certAdmins = db.prepare(`SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id WHERE r.code='CERT_ADMIN' AND u.status='ENABLED'`).all().map((x) => x.id)
  const sysAdmins = db.prepare(`SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id WHERE r.code='SYS_ADMIN' AND u.status='ENABLED'`).all().map((x) => x.id)
  const escalated = db.prepare(`SELECT 1 FROM notifications WHERE credential_id = ? AND level='URGENT' AND user_id IN (${certAdmins.map(() => '?').join(',')}) LIMIT 1`).get(urgent.id, ...certAdmins)
  const expiredExtra = db.prepare(`SELECT 1 FROM notifications WHERE credential_id = ? AND level='EXPIRED' AND user_id IN (${sysAdmins.map(() => '?').join(',')}) LIMIT 1`).get(urgent.id, ...sysAdmins)
  ck('紧急级别无未关闭任务追加证书管理员', !!escalated || certAdmins.length === 0)

  // ---------- 汇总 ----------
  console.log(`\n阶段 5 集成测试结果：${pass} passed / ${fail} failed`)
  if (fail > 0) process.exitCode = 1
}

run().catch((e) => { console.error('测试异常：', e); process.exit(1) })
