// Alpha 13 修复回归（后端集成）：P1-01/P1-02 业务冲突可读文案、P2-05 取消授权原因审计、
// P2-06 重置密码即时解锁、P3-01 预警级别顺序、P3-02 复核提前天数越界、P3-03 审计 CSV 本地化与对象列、P3-04 健康检查最小化。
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
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

async function run() {
  const db = getDb()
  const admin = makeClient()
  ck('admin 登录', (await login(admin, 'admin', INIT_PWD, 'A13Root@2026!X')).status === 200)
  const me = (await admin.req('/api/auth/me')).json.data
  const rootDept = me.dept.id
  const certRoleId = db.prepare("SELECT id FROM roles WHERE code='CERT_ADMIN'").get().id
  const empRoleId = db.prepare("SELECT id FROM roles WHERE code='EMPLOYEE'").get().id

  // ---------- P3-04 健康检查最小化 ----------
  const pubHealth = await fetch(BASE + '/api/health')
  const pubData = (await pubHealth.json()).data
  ck('P3-04 公共健康检查 status=up', pubHealth.status === 200 && pubData.status === 'up')
  ck('P3-04 公共健康检查不暴露主机/进程信息', Object.keys(pubData).sort().join(',') === 'status,time', JSON.stringify(pubData))
  for (const key of ['pid', 'process', 'uptime', 'disk', 'database', 'lastJob', 'nodeVersion']) {
    ck(`P3-04 公共健康检查无 ${key}`, !(key in pubData))
  }
  const anonDetail = await fetch(BASE + '/api/health/detail')
  ck('P3-04 详细健康未登录 401', anonDetail.status === 401, `status=${anonDetail.status}`)
  const adminDetail = await admin.req('/api/health/detail')
  ck('P3-04 超管可访问详细健康', adminDetail.status === 200 && adminDetail.json.data.disk && adminDetail.json.data.lastJob !== undefined)
  const empAcc = 'a13emp01'
  const createEmp = await admin.req('/api/users', { method: 'POST', body: { login_account: empAcc, name: 'A13普通员工', password: 'Emp@Pass2026!', role_id: empRoleId, dept_id: rootDept } })
  ck('创建普通员工', createEmp.status === 200, `status=${createEmp.status}`)
  const emp = makeClient()
  await login(emp, empAcc, 'Emp@Pass2026!', 'EmpNew@2026!')
  const empDetail = await emp.req('/api/health/detail')
  ck('P3-04 非超管访问详细健康 403', empDetail.status === 403, `status=${empDetail.status}`)

  // ---------- P1-01 / P1-02 续期冲突可读文案 ----------
  const credRes = await admin.req('/api/credentials', { method: 'POST', body: {
    category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A13冲突凭证',
    owner_user_id: me.id, owner_dept_id: rootDept, expiry_date: addDays(today(), 300), tags: []
  } })
  const credId = credRes.json.data?.id
  ck('准备凭证', credRes.status === 200 && !!credId)
  const firstTask = await admin.req('/api/renewals', { method: 'POST', body: { credentialId: credId, assigneeUserId: me.id, dueDate: addDays(today(), 30) } })
  const taskId = firstTask.json.data?.id
  ck('创建首个续期任务', firstTask.status === 200 && !!taskId, `taskId=${taskId}`)
  const dup = await admin.req('/api/renewals', { method: 'POST', body: { credentialId: credId, assigneeUserId: me.id, dueDate: addDays(today(), 30) } })
  ck('P1-02 重复创建返回 409 且文案含任务号', dup.status === 409 && String(dup.json.message).includes(`#${taskId}`), dup.json.message)
  ck('P1-02 409 details 提供 openTaskIds', Array.isArray(dup.json.data?.openTaskIds) && dup.json.data.openTaskIds.includes(taskId), JSON.stringify(dup.json.data))
  const tasksAfter = (await admin.req('/api/renewals?credentialId=' + credId)).json.data
  ck('P1-02 重复创建未增加任务数', tasksAfter.total === 1, `total=${tasksAfter.total}`)
  await admin.req(`/api/renewals/${taskId}/start`, { method: 'POST' })
  const noEv = await admin.req(`/api/renewals/${taskId}/submit`, { method: 'POST', body: { newExpiryDate: addDays(today(), 400) } })
  ck('P1-01 无证据提交 409 含明确证据提示', noEv.status === 409 && String(noEv.json.message).includes('请先上传至少 1 个证据附件'), noEv.json.message)
  ck('P1-01 409 details 标记 EVIDENCE_REQUIRED', noEv.json.data?.code === 'EVIDENCE_REQUIRED', JSON.stringify(noEv.json.data))
  ck('P1-01 被拒后任务仍为 IN_PROGRESS', (await admin.req(`/api/renewals/${taskId}`)).json.data.status === 'IN_PROGRESS')

  // ---------- P2-05 取消敏感授权必填原因并写审计 ----------
  const grantOk = await admin.req('/api/secret-grants', { method: 'POST', body: { type: 'ROLE', targetId: certRoleId, grant: true, reason: 'A13授权原因' } })
  ck('准备角色授权', grantOk.status === 200, `status=${grantOk.status}`)
  const emptyReason = await admin.req('/api/secret-grants', { method: 'POST', body: { type: 'ROLE', targetId: certRoleId, grant: false, reason: '   ' } })
  ck('P2-05 取消授权空原因被拒 422', emptyReason.status === 422 && String(JSON.stringify(emptyReason.json.data || emptyReason.json.message)).includes('取消授权原因'), emptyReason.json.message)
  const revokeReason = '岗位调整，不再需要查看明文'
  const revoke = await admin.req('/api/secret-grants', { method: 'POST', body: { type: 'ROLE', targetId: certRoleId, grant: false, reason: revokeReason } })
  ck('P2-05 填写原因取消授权成功', revoke.status === 200, `status=${revoke.status}`)
  const grantAudit = db.prepare("SELECT detail_json FROM audit_logs WHERE action='SECRET_GRANT' ORDER BY id DESC LIMIT 1").get()
  const detail = JSON.parse(grantAudit.detail_json || '{}')
  ck('P2-05 审计记录真实取消原因', detail.grant === false && detail.reason === revokeReason, grantAudit.detail_json)
  // 用户补充授权取消
  const ug = await admin.req('/api/secret-grants', { method: 'POST', body: { type: 'USER', targetId: createEmp.json.data.id, grant: true, reason: '临时授权' } })
  ck('准备用户补充授权', ug.status === 200)
  const ugEmpty = await admin.req('/api/secret-grants', { method: 'POST', body: { type: 'USER', targetId: createEmp.json.data.id, grant: false, reason: '' } })
  ck('P2-05 取消用户补充授权空原因 422', ugEmpty.status === 422)
  const ugReason = '临时项目结束回收权限'
  const ugRevoke = await admin.req('/api/secret-grants', { method: 'POST', body: { type: 'USER', targetId: createEmp.json.data.id, grant: false, reason: ugReason } })
  ck('P2-05 取消用户补充授权带真实原因', ugRevoke.status === 200 && JSON.parse(db.prepare("SELECT detail_json FROM audit_logs WHERE action='SECRET_GRANT' ORDER BY id DESC LIMIT 1").get().detail_json).reason === ugReason)

  // ---------- P2-06 5 次错误锁定 → 管理员重置 → 临时密码立即可登录且强制改密 ----------
  const lockAcc = 'a13lock01'
  const lockPwd = 'Lock@Pass2026!'
  const lockCreate = await admin.req('/api/users', { method: 'POST', body: { login_account: lockAcc, name: 'A13锁定用户', password: lockPwd, role_id: empRoleId, dept_id: rootDept } })
  const lockUid = lockCreate.json.data.id
  ck('创建待锁定用户', lockCreate.status === 200 && !!lockUid)
  const bad = makeClient()
  for (let i = 0; i < 5; i++) await bad.req('/api/auth/login', { method: 'POST', body: { account: lockAcc, password: 'Wrong@Pass123!' } })
  const lockedRow = db.prepare('SELECT failed_login_count, locked_until FROM users WHERE id=?').get(lockUid)
  ck('P2-06 连续 5 次错误触发锁定', !!lockedRow.locked_until && new Date(lockedRow.locked_until).getTime() > Date.now(), JSON.stringify(lockedRow))
  const lockedLogin = await bad.req('/api/auth/login', { method: 'POST', body: { account: lockAcc, password: lockPwd } })
  ck('P2-06 锁定期内正确密码也被拒', lockedLogin.status !== 200 && String(lockedLogin.json.message).includes('锁定'))
  const reset = await admin.req(`/api/users/${lockUid}/reset-password`, { method: 'POST' })
  const tempPwd = reset.json.data?.tempPassword
  ck('P2-06 管理员重置密码成功', reset.status === 200 && !!tempPwd)
  const afterReset = db.prepare('SELECT failed_login_count, locked_until, must_change_password FROM users WHERE id=?').get(lockUid)
  ck('P2-06 重置后清空失败计数与锁定截止时间', afterReset.failed_login_count === 0 && afterReset.locked_until === null && afterReset.must_change_password === 1, JSON.stringify(afterReset))
  const listUsers = (await admin.req('/api/users')).json.data
  const rowInList = listUsers.find((u) => u.id === lockUid)
  ck('P2-06 用户列表不再显示锁定中', rowInList && rowInList.locked === false && rowInList.locked_until === null)
  const tempClient = makeClient()
  const tempLogin = await tempClient.req('/api/auth/login', { method: 'POST', body: { account: lockAcc, password: tempPwd } })
  ck('P2-06 临时密码立即登录成功', tempLogin.status === 200, `status=${tempLogin.status}`)
  ck('P2-06 临时密码登录强制改密', tempLogin.json.data?.mustChangePassword === true)
  const forced = await tempClient.req('/api/auth/change-password', { method: 'POST', body: { oldPassword: tempPwd, newPassword: 'Final@Pass2026!', confirmPassword: 'Final@Pass2026!' } })
  ck('P2-06 强制改密成功', forced.status === 200, `status=${forced.status}`)

  // ---------- P3-01 预警级别顺序校验 ----------
  const cfgBefore = (await admin.req('/api/alerts')).json.data
  const toPayload = (rules, extra = {}) => ({ rules: rules.map((r) => ({
    level: r.level, days_before: r.days_before, notify_roles: r.notifyRoles || [],
    repeat_interval_days: r.repeat_interval_days, enabled: !!r.enabled
  })), ...extra })
  const inverted = cfgBefore.rules.map((r) => ({ ...r, days_before: r.level === 'ATTENTION' ? 61 : r.days_before }))
  const invRes = await admin.req('/api/alerts/rules', { method: 'PUT', body: toPayload(inverted) })
  ck('P3-01 关注 61 大于提醒 60 被拒 422', invRes.status === 422 && String(JSON.stringify(invRes.json.data || invRes.json.message)).includes('提醒'), invRes.json.message)
  const cfgAfterInv = (await admin.req('/api/alerts')).json.data
  ck('P3-01 被拒后规则未变更', cfgAfterInv.rules.find((r) => r.level === 'ATTENTION').days_before === 30)
  const equalRes = await admin.req('/api/alerts/rules', { method: 'PUT', body: toPayload(cfgBefore.rules.map((r) => ({ ...r, days_before: r.level === 'WARNING' ? 30 : r.days_before }))) })
  ck('P3-01 相邻级别天数相等被拒', equalRes.status === 422)
  const reversedLevels = cfgBefore.rules.map((r) => ({ ...r, days_before: { REMIND: 7, ATTENTION: 14, WARNING: 30, URGENT: 60, EXPIRED: 0 }[r.level] }))
  const revRes = await admin.req('/api/alerts/rules', { method: 'PUT', body: toPayload(reversedLevels) })
  ck('P3-01 级别语义倒置被拒', revRes.status === 422, revRes.json.message)

  // ---------- P3-02 复核提醒提前天数 366 明确拒绝 ----------
  const over = await admin.req('/api/alerts/rules', { method: 'PUT', body: toPayload(cfgBefore.rules, { reviewDaysBefore: 366 }) })
  ck('P3-02 预警规则接口 366 被拒 422', over.status === 422 && String(JSON.stringify(over.json.data || over.json.message)).includes('1–365'), over.json.message)
  const overCfg = await admin.req('/api/config', { method: 'PUT', body: { changes: [{ key: 'reviewDaysBefore', value: 366 }] } })
  ck('P3-02 系统配置接口 366 被拒 422', overCfg.status === 422 && String(overCfg.json.message).includes('1–365'), overCfg.json.message)
  const cfgAfterOver = (await admin.req('/api/alerts')).json.data
  ck('P3-02 复核提醒提前天数保持 30 未被静默改动', cfgAfterOver.reviewDaysBefore === 30, `value=${cfgAfterOver.reviewDaysBefore}`)

  // ---------- P3-03 审计 CSV 时区与操作对象 ----------
  await admin.req('/api/config', { method: 'PUT', body: { changes: [{ key: 'siteNameZh', value: 'A13审计对象测试站点' }] } })
  const exportRes = await fetch(BASE + '/api/audit/export', { headers: { Cookie: admin.cookie, 'X-Requested-With': 'XMLHttpRequest' } })
  const csvBuf = Buffer.from(await exportRes.arrayBuffer())
  ck('P3-03 CSV 保持 UTF-8 BOM', csvBuf[0] === 0xef && csvBuf[1] === 0xbb && csvBuf[2] === 0xbf)
  const csv = csvBuf.toString('utf8').replace(/^\uFEFF/, '')
  const lines = csv.split('\r\n')
  ck('P3-03 CSV 表头含操作对象', lines[0].includes('"操作对象"'))
  const timeRe = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/
  const dataRows = lines.slice(1).filter(Boolean).map((l) => {
    const cells = l.match(/"((?:[^"]|"")*)"/g)?.map((c) => c.slice(1, -1).replace(/""/g, '"')) || []
    return cells
  })
  ck('P3-03 CSV 全部时间为 Asia/Shanghai YYYY-MM-DD HH:mm:ss', dataRows.length > 0 && dataRows.every((c) => timeRe.test(c[0])), dataRows[0]?.[0] || '')
  ck('P3-03 CSV 操作对象列无空值', dataRows.every((c) => !!String(c[3] || '').trim()))
  const configRows = dataRows.filter((c) => c[2] === '系统配置变更')
  ck('P3-03 配置变更操作对象含中文配置项名', configRows.length > 0 && configRows.every((c) => c[3].includes('站点中文名称')), configRows[0]?.[3] || '')
  const grantRows = dataRows.filter((c) => c[2] === '敏感信息授权' || c[2] === '敏感信息授权变更')
  ck('P3-03 敏感授权操作对象含角色/用户名称', grantRows.length > 0 && grantRows.every((c) => c[3].includes('：')), grantRows.map((r) => r[3]).slice(0, 3).join(' | '))
  const listAudit = (await admin.req('/api/audit?pageSize=100')).json.data.items
  ck('P3-03 审计列表 objectLabel 与 CSV 同源', listAudit.every((r) => !!r.objectLabel && !!r.createdAtLocal), JSON.stringify(listAudit[0]?.objectLabel))
  // 还原配置
  await admin.req('/api/config', { method: 'PUT', body: { changes: [{ key: 'siteNameZh', value: '企业凭证台账管理系统' }] } })

  console.log(`\n==== Alpha 13 后端修复回归：${pass} passed, ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
}

run().catch((e) => { console.error('测试异常：', e.stack); process.exit(1) })
