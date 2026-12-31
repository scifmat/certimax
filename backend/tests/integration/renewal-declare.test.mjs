// 续期流程优化集成测试：经办人申报结果、核验确认与修正说明留痕、下次复核日期通用化、派单人通知。
// 前置：runner 已准备独立数据目录与后端进程（CERTIMAX_DISABLE_JOBS=1）。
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
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

async function run() {
  const db = getDb()
  const admin = makeClient()
  ck('admin 登录', (await login(admin, 'admin', INIT_PWD, 'DeclRoot@2026!X')).status === 200)
  const me = (await admin.req('/api/auth/me')).json.data
  const rootDept = me.dept.id

  async function mkUser(account, name, roleId) {
    const pwd = 'User@Pass2026!'
    const u = await admin.req('/api/users', { method: 'POST', body: { login_account: account, name, password: pwd, role_id: roleId, dept_id: rootDept, employee_no: account } })
    const c = makeClient()
    await login(c, account, pwd, 'New' + pwd)
    return { id: u.json.data?.id, client: c }
  }
  const certAdmin = await mkUser('declca', '证书管理员申', 2)
  const empA = await mkUser('declemp', '经办人小李', 4)
  const creatorEmp = await mkUser('declcre', '派单员工小周', 4)
  ck('创建测试用户（证书管理员/经办人/派单员工）', !!(certAdmin.id && empA.id && creatorEmp.id))

  let seq = 0
  async function mkCred(name, extra = {}) {
    const r = await admin.req('/api/credentials', { method: 'POST', body: {
      category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: `申报测试-${name}-${++seq}`,
      owner_user_id: me.id, owner_dept_id: rootDept, expiry_date: addDays(today(), 300), tags: [], ...extra
    } })
    return r.json.data?.id
  }
  async function mkTask(credentialId, creatorClient = admin, body = {}) {
    const r = await creatorClient.req('/api/renewals', { method: 'POST', body: { credentialId, assigneeUserId: empA.id, triggerType: 'MANUAL', ...body } })
    return r
  }
  const addEvidence = (taskId, uid = empA.id) => {
    db.prepare(`INSERT INTO renewal_task_files (task_id,file_name,stored_name,file_path,file_type,file_size,sha256,uploaded_by,created_at)
      VALUES (?, 'ev.pdf', ?, 'tasks/ev.pdf', 'pdf', 100, ?, ?, ?)`)
      .run(taskId, `ev-${taskId}-${Date.now()}.pdf`, String(taskId), uid, new Date().toISOString())
  }
  const tDetail = async (id) => (await admin.req(`/api/renewals/${id}`)).json.data

  // ---------- 1. 申报前移：暂存、必填与格式校验、只读展示 ----------
  const c1 = await mkCred('申报主流程')
  const t1 = (await mkTask(c1)).json.data
  ck('创建任务默认待处理且无申报值', t1.status === 'PENDING' && t1.new_expiry_date === null)
  const earlySubmit = await empA.client.req(`/api/renewals/${t1.id}/submit`, { method: 'POST', body: { newExpiryDate: addDays(today(), 200) } })
  ck('待处理直接提交申报仍被拒(409)', earlySubmit.status === 409)
  await empA.client.req(`/api/renewals/${t1.id}/start`, { method: 'POST' })

  // 无证据但申报合法 → 409 证据优先校验不变
  const noEv = await empA.client.req(`/api/renewals/${t1.id}/submit`, { method: 'POST', body: { newExpiryDate: addDays(today(), 200) } })
  ck('无证据提交申报仍被拒(409)', noEv.status === 409)
  addEvidence(t1.id)

  // 暂存草稿：部分字段即可保存且不改变状态
  const draft = await empA.client.req(`/api/renewals/${t1.id}/declaration`, { method: 'POST', body: { newExpiryDate: addDays(today(), 200), costActual: 88.5 } })
  ck('IN_PROGRESS 暂存草稿成功且状态不变', draft.status === 200 && draft.json.data.status === 'IN_PROGRESS' && draft.json.data.cost_actual_cents === 8850)
  // 缺必填提交被拒（清空已暂存草稿日期）
  const clearDraft = await empA.client.req(`/api/renewals/${t1.id}/declaration`, { method: 'POST', body: { newExpiryDate: '' } })
  ck('草稿允许清空新到期日', clearDraft.status === 200 && clearDraft.json.data.new_expiry_date === null)
  const missReq = await empA.client.req(`/api/renewals/${t1.id}/submit`, { method: 'POST' })
  ck('提交缺新到期日/长期有效被拒(422 定位字段)', missReq.status === 422 && JSON.stringify(missReq.json.data || []).includes('newExpiryDate'), JSON.stringify(missReq.json.data))

  const dCases = [
    [{ newExpiryDate: '2026-13-40' }, '新到期日非法日期格式拒绝'],
    [{ newExpiryDate: addDays(today(), -1) }, '新到期日早于今天拒绝'],
    [{ newIsLongTerm: true, newExpiryDate: addDays(today(), 100) }, '勾选长期有效同时填新到期日拒绝'],
    [{ newExpiryDate: addDays(today(), 100), costActual: -1 }, '实际费用为负拒绝'],
    [{ newExpiryDate: addDays(today(), 100), costActual: 10.123 }, '实际费用超过两位小数拒绝'],
    [{ newExpiryDate: addDays(today(), 100), newReviewDate: addDays(today(), 150) }, '非长期有效时复核日期晚于新到期日拒绝'],
    [{ newExpiryDate: addDays(today(), 100), newReviewDate: today() }, '下次复核日期不晚于今天拒绝'],
    [{ newExpiryDate: addDays(today(), 100), completionNotes: 'x'.repeat(2001) }, '完成说明超 2000 字符拒绝']
  ]
  for (const [payload, label] of dCases) {
    const r = await empA.client.req(`/api/renewals/${t1.id}/submit`, { method: 'POST', body: payload })
    ck(label + '(422)', r.status === 422, `status=${r.status}`)
  }
  ck('被拒提交不改变状态与凭证', (await tDetail(t1.id)).status === 'IN_PROGRESS')

  // 长期有效时下次复核日期不限制上限
  const ltOk = await empA.client.req(`/api/renewals/${t1.id}/declaration`, { method: 'POST', body: { newIsLongTerm: true, newReviewDate: addDays(today(), 800), costActual: 0, costCurrency: 'CNY' } })
  ck('长期有效时复核日期不限制上限', ltOk.status === 200)
  // 改回非长期有效提交完整申报
  const submitDate = addDays(today(), 200)
  const reviewDate = addDays(today(), 160)
  const sub = await empA.client.req(`/api/renewals/${t1.id}/submit`, { method: 'POST', body: {
    newIsLongTerm: false, newExpiryDate: submitDate, newReviewDate: reviewDate, costActual: 150.25, costCurrency: 'CNY', completionNotes: '已换新证原件'
  } })
  ck('提交完整申报值成功进入 PENDING_VERIFY', sub.status === 200 && sub.json.data.status === 'PENDING_VERIFY' && sub.json.data.new_expiry_date === submitDate && sub.json.data.new_review_date === reviewDate)
  const detailAfterSub = await tDetail(t1.id)
  ck('PENDING_VERIFY 只读保留全部申报值', detailAfterSub.cost_actual_cents === 15025 && detailAfterSub.completion_notes === '已换新证原件')
  const editInPendingVerify = await empA.client.req(`/api/renewals/${t1.id}/declaration`, { method: 'POST', body: { completionNotes: '绕过' } })
  ck('PENDING_VERIFY 经办人不可直接改申报值(409)', editInPendingVerify.status === 409)
  ck('未验证完成前凭证到期日与复核日期未回写', (await admin.req(`/api/credentials/${c1}`)).json.data.expiry_date !== submitDate)

  // ---------- 2. 通知：提交补派单人、摘要与链接、去重与禁用/离职跳过 ----------
  const submitNotifs = db.prepare("SELECT user_id, body, link_type, task_id FROM notifications WHERE task_id = ? AND title LIKE '【待验证】%'").all(t1.id)
  const caNotifs = submitNotifs.filter((n) => n.user_id === certAdmin.id)
  ck('提交待验证通知证书管理员且不重复', caNotifs.length === 1, `count=${caNotifs.length}`)
  const adminCreatorNotif = submitNotifs.filter((n) => n.user_id === me.id)
  ck('提交通知包含派单人 admin', adminCreatorNotif.length === 1)
  ck('提交通知正文含凭证名称/任务编号/申报摘要/跳转链接', adminCreatorNotif[0] && adminCreatorNotif[0].body.includes('申报测试-申报主流程') && adminCreatorNotif[0].body.includes(`任务编号：${t1.id}`) && adminCreatorNotif[0].body.includes('申报结果摘要') && adminCreatorNotif[0].body.includes(submitDate) && adminCreatorNotif[0].body.includes(`taskId=${t1.id}`) && adminCreatorNotif[0].link_type === 'TASK')

  // ---------- 3. 核验确认：未修改直接通过 vs 修改必须填修正说明并留痕 ----------
  const needNote = await admin.req(`/api/renewals/${t1.id}/complete`, { method: 'POST', body: { newExpiryDate: addDays(today(), 230) } })
  ck('修改申报值未填修正说明被拒(422 定位 correctionNote)', needNote.status === 422 && JSON.stringify(needNote.json.data || []).includes('correctionNote'))
  ck('修正被拒后任务与凭证仍未变', (await tDetail(t1.id)).status === 'PENDING_VERIFY' && (await admin.req(`/api/credentials/${c1}`)).json.data.expiry_date !== addDays(today(), 230))
  const blankNote = await admin.req(`/api/renewals/${t1.id}/complete`, { method: 'POST', body: { completionNotes: '经办人改了说明', correctionNote: '   ' } })
  ck('修正说明纯空格同样被拒(422)', blankNote.status === 422)
  const invalidFinal = await admin.req(`/api/renewals/${t1.id}/complete`, { method: 'POST', body: { newExpiryDate: addDays(today(), -1), correctionNote: '改成昨天' } })
  ck('验证人修正后的最终值仍按规则校验(422)', invalidFinal.status === 422)

  const corrNote = '核对纸质证书后修正到期日及复核日期'
  const finalExpiry = addDays(today(), 230)
  const finalReview = addDays(today(), 210)
  const okMod = await admin.req(`/api/renewals/${t1.id}/complete`, { method: 'POST', body: { newExpiryDate: finalExpiry, newReviewDate: finalReview, costActual: 150.25, completionNotes: '已换新证原件', correctionNote: corrNote } })
  ck('填写修正说明后验证完成成功', okMod.status === 200 && okMod.json.data.status === 'COMPLETED', `status=${okMod.status} msg=${okMod.json.message}`)
  const c1After = (await admin.req(`/api/credentials/${c1}`)).json.data
  ck('完成按最终值回写到期日与复核日期', c1After.expiry_date === finalExpiry && c1After.review_date === finalReview, `${c1After.expiry_date} ${c1After.review_date}`)
  const taskCompleted1 = await tDetail(t1.id)
  ck('完成记录修正后最终值与详情可见修正说明', taskCompleted1.new_expiry_date === finalExpiry && taskCompleted1.correction_note === corrNote)
  const auditRow = db.prepare("SELECT detail_json, actor_user_id, created_at FROM audit_logs WHERE action='TASK_COMPLETE' AND target_id = ? ORDER BY id DESC LIMIT 1").get(t1.id)
  const auditDetail = JSON.parse(auditRow?.detail_json || '{}')
  ck('审计 detail_json 记录原申报值/修正后值/修正说明/操作人/时间', auditDetail.correctionNote === corrNote
    && auditDetail.correction?.declared?.newExpiryDate === submitDate && auditDetail.correction?.final?.newExpiryDate === finalExpiry
    && Array.isArray(auditDetail.correction?.changes) && auditDetail.correction.changes.length === 2 && auditRow.actor_user_id === me.id && !!auditRow.created_at)
  const fixLogs = db.prepare("SELECT field_name, old_value, new_value, changed_by FROM change_logs WHERE credential_id = ? AND field_name LIKE '核验修正%' AND change_source = 'RENEWAL'").all(c1)
  ck('change_logs 记录原值/修正值与修正说明（来源续期回写）', fixLogs.length >= 3 && fixLogs.some((l) => l.field_name === '核验修正-新到期日' && l.old_value === submitDate && l.new_value === finalExpiry) && fixLogs.some((l) => l.field_name === '核验修正说明' && l.new_value === corrNote && l.changed_by === me.id), `rows=${fixLogs.length}`)
  const doneNotifs = db.prepare("SELECT user_id, body FROM notifications WHERE task_id = ? AND title LIKE '%续期已完成%'").all(t1.id)
  ck('完成通知包含派单人且正文含最终结果摘要', doneNotifs.some((n) => n.user_id === me.id && n.body.includes('最终结果摘要') && n.body.includes(finalExpiry) && n.body.includes(finalReview)))

  // 未修改直接确认无需修正说明（新任务走完整闭环）
  const cDirect = await mkCred('未修改直接确认')
  const tDirect = (await mkTask(cDirect)).json.data
  await empA.client.req(`/api/renewals/${tDirect.id}/start`, { method: 'POST' })
  addEvidence(tDirect.id)
  const dExp = addDays(today(), 120)
  await empA.client.req(`/api/renewals/${tDirect.id}/submit`, { method: 'POST', body: { newExpiryDate: dExp, newReviewDate: addDays(today(), 90), costActual: 66, completionNotes: '直接确认' } })
  const directDone = await admin.req(`/api/renewals/${tDirect.id}/complete`, { method: 'POST', body: {} })
  ck('未修改申报值确认完成无需修正说明', directDone.status === 200 && directDone.json.data.status === 'COMPLETED' && directDone.json.data.correction_note === '')
  ck('MANUAL 填了复核日期已回写 review_date', (await admin.req(`/api/credentials/${cDirect}`)).json.data.review_date === addDays(today(), 90))
  const directAudit = JSON.parse(db.prepare("SELECT detail_json FROM audit_logs WHERE action='TASK_COMPLETE' AND target_id = ? ORDER BY id DESC LIMIT 1").get(tDirect.id).detail_json)
  ck('未修改确认审计不含修正记录', !directAudit.correction && !directAudit.correctionNote)

  // MANUAL 不填复核日期保留原 review_date
  const origReview = addDays(today(), 45)
  const cKeep = await mkCred('保留原复核日期', { review_date: origReview })
  const tKeep = (await mkTask(cKeep)).json.data
  await empA.client.req(`/api/renewals/${tKeep.id}/start`, { method: 'POST' })
  addEvidence(tKeep.id)
  await empA.client.req(`/api/renewals/${tKeep.id}/submit`, { method: 'POST', body: { newIsLongTerm: true, newReviewDate: '' } })
  await admin.req(`/api/renewals/${tKeep.id}/complete`, { method: 'POST', body: {} })
  const cKeepAfter = (await admin.req(`/api/credentials/${cKeep}`)).json.data
  ck('MANUAL 不填复核日期保留凭证原 review_date 且长期有效生效', cKeepAfter.review_date === origReview && cKeepAfter.is_long_term === 1 && cKeepAfter.expiry_date === null, `review=${cKeepAfter.review_date} lt=${cKeepAfter.is_long_term}`)

  // ---------- 4. REVIEW 触发与通用规则 ----------
  const cRev = await mkCred('复核类型必填', { review_date: addDays(today(), 10) })
  const tRev = (await mkTask(cRev, admin, { triggerType: 'REVIEW' })).json.data
  await empA.client.req(`/api/renewals/${tRev.id}/start`, { method: 'POST' })
  addEvidence(tRev.id)
  const revMiss = await empA.client.req(`/api/renewals/${tRev.id}/submit`, { method: 'POST', body: { newExpiryDate: addDays(today(), 500) } })
  ck('REVIEW 提交缺下次复核日期被拒(422)', revMiss.status === 422 && JSON.stringify(revMiss.json.data || []).includes('newReviewDate'))
  const revBad = await empA.client.req(`/api/renewals/${tRev.id}/submit`, { method: 'POST', body: { newReviewDate: today() } })
  ck('REVIEW 下次复核日期不晚于今天被拒(422)', revBad.status === 422)
  const revDate = addDays(today(), 60)
  await empA.client.req(`/api/renewals/${tRev.id}/submit`, { method: 'POST', body: { newReviewDate: revDate, completionNotes: '复核完毕' } })
  const revDone = await admin.req(`/api/renewals/${tRev.id}/complete`, { method: 'POST', body: {} })
  ck('REVIEW 确认完成回写 review_date', revDone.status === 200 && (await admin.req(`/api/credentials/${cRev}`)).json.data.review_date === revDate)

  // ---------- 5. 退回保留申报、修改重提 + 退回/取消/改派补充通知 ----------
  const cRet = await mkCred('退回重提', { owner_user_id: creatorEmp.id })
  const tRet = (await mkTask(cRet, creatorEmp.client)).json.data
  await empA.client.req(`/api/renewals/${tRet.id}/start`, { method: 'POST' })
  addEvidence(tRet.id)
  const retSubmit = await empA.client.req(`/api/renewals/${tRet.id}/submit`, { method: 'POST', body: { newExpiryDate: addDays(today(), 100), costActual: 20, completionNotes: '第一版申报' } })
  const retDetail1 = await tDetail(tRet.id)
  const ret1Notifs = db.prepare("SELECT user_id, body FROM notifications WHERE task_id = ? AND title LIKE '【待验证】%'").all(tRet.id)
  ck('普通员工派单人收到提交待验证通知且含申报摘要', ret1Notifs.some((n) => n.user_id === creatorEmp.id && n.body.includes('第一版申报') && n.body.includes('taskId=')))
  ck('派单人为普通员工时不重复收到同角色多条通知', ret1Notifs.filter((n) => n.user_id === creatorEmp.id).length === 1)

  const ret1 = await admin.req(`/api/renewals/${tRet.id}/reject`, { method: 'POST', body: { reason: '请核对到期日' } })
  ck('退回后回到 IN_PROGRESS 且保留申报值', ret1.status === 200 && ret1.json.data.status === 'IN_PROGRESS' && ret1.json.data.new_expiry_date === addDays(today(), 100) && ret1.json.data.completion_notes === '第一版申报')
  const retNotifs = db.prepare("SELECT user_id FROM notifications WHERE task_id = ? AND title LIKE '%任务退回%'").all(tRet.id).map((n) => n.user_id)
  ck('退回通知同时包含派单人与经办人', retNotifs.includes(empA.id) && retNotifs.includes(creatorEmp.id))
  const reSubmitRet = await empA.client.req(`/api/renewals/${tRet.id}/submit`, { method: 'POST', body: { newExpiryDate: addDays(today(), 130), completionNotes: '第二版修改申报' } })
  ck('退回后修改申报值重提成功', reSubmitRet.status === 200 && reSubmitRet.json.data.new_expiry_date === addDays(today(), 130) && reSubmitRet.json.data.completion_notes === '第二版修改申报')
  const retDone = await admin.req(`/api/renewals/${tRet.id}/complete`, { method: 'POST', body: { newExpiryDate: addDays(today(), 140), correctionNote: '第二次核验微调' } })
  ck('修改重提后仍按最新申报值对比并要求修正说明', retDone.status === 200 && retDone.json.data.correction_note === '第二次核验微调')
  const retDoneNotifs = db.prepare("SELECT user_id FROM notifications WHERE task_id = ? AND title LIKE '%续期已完成%'").all(tRet.id).map((n) => n.user_id)
  ck('完成通知包含派单人/经办人等去重集合', retDoneNotifs.includes(creatorEmp.id) && retDoneNotifs.includes(empA.id) && new Set(retDoneNotifs).size === retDoneNotifs.length)

  // 禁用与离职派单人跳过通知（先创建任务，再禁用/标记离职）
  const disabledCreator = await mkUser('discre', '将禁用派单人', 4)
  const leftCreator = await mkUser('leftcre', '将离职派单人', 4)
  const cd1 = await mkCred('禁用派单人任务', { owner_user_id: disabledCreator.id })
  const tDis = (await mkTask(cd1, disabledCreator.client)).json.data
  const cd2 = await mkCred('离职派单人任务', { owner_user_id: leftCreator.id })
  const tLeft = (await mkTask(cd2, leftCreator.client)).json.data
  await admin.req(`/api/users/${disabledCreator.id}/status`, { method: 'POST', body: { status: 'DISABLED' } })
  await admin.req(`/api/users/${leftCreator.id}/status`, { method: 'POST', body: { status: 'DISABLED', employmentStatus: 'LEFT' } })
  for (const tid of [tDis.id, tLeft.id]) {
    await empA.client.req(`/api/renewals/${tid}/start`, { method: 'POST' })
    addEvidence(tid)
    await empA.client.req(`/api/renewals/${tid}/submit`, { method: 'POST', body: { newExpiryDate: addDays(today(), 90) } })
  }
  const disCnt = db.prepare("SELECT COUNT(*) n FROM notifications WHERE task_id = ? AND title LIKE '【待验证】%' AND user_id = ?").get(tDis.id, disabledCreator.id).n
  const leftCnt = db.prepare("SELECT COUNT(*) n FROM notifications WHERE task_id = ? AND title LIKE '【待验证】%' AND user_id = ?").get(tLeft.id, leftCreator.id).n
  ck('禁用/离职派单人不收到提交通知', disCnt === 0 && leftCnt === 0, `dis=${disCnt} left=${leftCnt}`)

  // 取消 / 改派通知补充派单人与经办人
  const cd3 = await mkCred('改派取消任务', { owner_user_id: creatorEmp.id })
  const tRe = (await mkTask(cd3, creatorEmp.client, { assigneeUserId: empA.id })).json.data
  await admin.req(`/api/renewals/${tRe.id}/reassign`, { method: 'POST', body: { assigneeUserId: creatorEmp.id } })
  const reUsers = db.prepare("SELECT user_id FROM notifications WHERE task_id = ? AND title LIKE '【续期任务】%' ORDER BY id DESC LIMIT 10").all(tRe.id).map((n) => n.user_id)
  ck('改派通知含新经办人、原经办人与派单人', reUsers.includes(creatorEmp.id) && reUsers.includes(empA.id))
  await admin.req(`/api/renewals/${tRe.id}/cancel`, { method: 'POST', body: { reason: '测试取消补充通知' } })
  const canUsers = db.prepare("SELECT user_id FROM notifications WHERE task_id = ? AND title LIKE '%任务取消%'").all(tRe.id).map((n) => n.user_id)
  ck('取消通知含经办人与派单人', canUsers.includes(creatorEmp.id))

  // ---------- 6. 权限、唯一未关闭任务与逾期规则不回归 ----------
  ck('员工无 renewal:verify 调 complete 仍 403', (await empA.client.req(`/api/renewals/${tDis.id}/complete`, { method: 'POST', body: {} })).status === 403)
  const crossDecl = await creatorEmp.client.req(`/api/renewals/${tDis.id}/declaration`, { method: 'POST', body: { completionNotes: '越权' } })
  ck('非本人经办员工调 declaration 被拒(403/404)', [403, 404].includes(crossDecl.status), `status=${crossDecl.status}`)
  const dupOpen = await mkTask(cd1)
  ck('存在未关闭任务重复创建仍 409', dupOpen.status === 409, `status=${dupOpen.status}`)
  db.prepare("UPDATE renewal_tasks SET due_date = ? WHERE id = ?").run(addDays(today(), -3), tDis.id)
  const overdueT = await tDetail(tDis.id)
  ck('逾期规则不变（未关闭且 due_date 早于今天判逾期）', overdueT.overdue === true)

  console.log(`\n续期申报与核验集成测试结果：${pass} passed / ${fail} failed`)
  if (fail > 0) process.exit(1)
}

run().catch((e) => { console.error('测试异常：', e); process.exit(1) })
