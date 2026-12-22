// 阶段 4 集成测试：预警级别边界、接收人解析、去重升级、静默、任务锁、通知接口、仪表盘、规则校验。
import { getDb } from '../../src/db/index.js'
import { levelForCredential, resolveRecipients, runAlertComputation, cleanupNotifications } from '../../src/modules/alerts/service.js'
import { executeAlertJob, catchUpIfNeeded, listJobRuns } from '../../src/modules/alerts/jobs.js'
import { config } from '../../src/config/index.js'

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
  let r = await client.req('/api/auth/login', { method: 'POST', body: { account, password } })
  if (r.status === 200 && r.json.data?.mustChangePassword) {
    const np = 'Phase4@Pass2026!'
    await client.req('/api/auth/change-password', { method: 'POST', body: { oldPassword: password, newPassword: np, confirmPassword: np } })
    return await client.req('/api/auth/login', { method: 'POST', body: { account, password: np } })
  }
  return r
}

async function run() {
  const db = getDb()
  const admin = makeClient()
  let r = await loginAndPass(admin, 'admin', INIT_PWD)
  ck('admin 登录', r.status === 200, `status=${r.status}`)
  const me = (await admin.req('/api/auth/me')).json.data
  const rootDept = me.dept.id

  const today = '2026-12-21'
  // ===== 1. 级别判定与边界（纯服务）=====
  const mk = (over = {}) => ({ id: 999, category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION',
    owner_user_id: me.id, owner_dept_id: rootDept, is_long_term: 0, expiry_date: '2027-01-05', lifecycle: 'ACTIVE', ...over })
  ck('到期日当天=0天未过期', levelForCredential(mk({ expiry_date: today }), today)?.days === 0)
  ck('已过期判定', levelForCredential(mk({ expiry_date: '2026-12-20' }), today)?.level === 'EXPIRED')
  ck('长期有效不参与', levelForCredential(mk({ is_long_term: 1, expiry_date: null }), today) === null)
  ck('归档仍算级别(由扫描排除)', levelForCredential(mk({ lifecycle: 'ARCHIVED' }), today) !== null)

  // ===== 2. 接收人解析 =====
  const c = mk({ expiry_date: '2026-12-25' })
  const recipients = resolveRecipients(c, 'URGENT')
  ck('接收人含归属人', recipients.includes(me.id), `count=${recipients.length}`)
  ck('接收人去重', new Set(recipients).size === recipients.length)

  // ===== 3. 建凭证 + 预警计算 =====
  const cred = await admin.req('/api/credentials', { method: 'POST', body: {
    category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: '阶段4预警凭证',
    owner_user_id: me.id, owner_dept_id: rootDept, expiry_date: '2026-12-25', tags: ['预警']
  } })
  const credId = cred.json.data?.id
  ck('创建预警凭证', cred.status === 200, `id=${credId}`)

  // 用基准日期运行计算（紧急级别 7 天）
  const result = runAlertComputation(today)
  ck('预警计算有生成', result.generated > 0, `生成=${result.generated} 扫描=${result.scanned}`)
  const generated = db.prepare('SELECT COUNT(*) n FROM notifications WHERE credential_id = ?').get(credId).n
  ck('通知落库', generated > 0, `count=${generated}`)

  // 去重：同天再跑不重复
  const before = db.prepare('SELECT COUNT(*) n FROM notifications WHERE credential_id = ?').get(credId).n
  runAlertComputation(today)
  const after = db.prepare('SELECT COUNT(*) n FROM notifications WHERE credential_id = ?').get(credId).n
  ck('同天不重复生成', after === before, `${before}->${after}`)

  // ===== 4. 静默 =====
  const future = '2027-01-01'
  r = await admin.req(`/api/credentials/${credId}/silence`, { method: 'POST', body: { until: future, reason: '换证中' } })
  ck('设置静默成功', r.status === 200, `status=${r.status}`)
  const silAudit = db.prepare("SELECT 1 FROM audit_logs WHERE action='CRED_SILENCE_SET' AND target_id=?").get(credId)
  ck('静默写审计', !!silAudit)
  // 静默期内不生成通知
  const beforeSil = db.prepare('SELECT COUNT(*) n FROM notifications WHERE credential_id = ?').get(credId).n
  runAlertComputation(today)
  const afterSil = db.prepare('SELECT COUNT(*) n FROM notifications WHERE credential_id = ?').get(credId).n
  ck('静默期暂停通知', afterSil === beforeSil, `${beforeSil}->${afterSil}`)
  // 静默不影响列表状态
  r = await admin.req(`/api/credentials/${credId}`)
  ck('静默不影响详情状态', r.status === 200 && r.json.data.state && r.json.data.state.display, r.json.data?.state?.display)
  r = await admin.req(`/api/credentials/${credId}/clear-silence`, { method: 'POST', body: {} })
  ck('取消静默', r.status === 200)

  // ===== 5. 手动触发与任务锁 =====
  r = await admin.req('/api/alerts/run', { method: 'POST', body: {} })
  ck('手动触发预警计算', r.status === 200 && (r.json.data.generated !== undefined || r.json.data.skipped), `status=${r.status}`)
  const runs = listJobRuns('alert-computation', 5)
  ck('job_runs 有执行记录', runs.length >= 1, `count=${runs.length}`)
  // 任务锁：直接插一条 RUNNING 再触发应被拒
  try {
    db.prepare("INSERT INTO job_runs (job_name, started_at, status, summary_json, error_message, run_date) VALUES ('alert-computation', ?, 'RUNNING', '{}', '', ?)").run(new Date().toISOString(), today)
    const lockResult = executeAlertJob({ baseDate: today })
    ck('任务锁拒绝重入', lockResult.skipped === true, JSON.stringify(lockResult).slice(0, 80))
    db.prepare("DELETE FROM job_runs WHERE status='RUNNING'").run()
  } catch (e) { ck('任务锁拒绝重入', false, e.message) }
  // 补跑逻辑可验证
  const catchUp = catchUpIfNeeded()
  ck('补跑逻辑可调用', catchUp && typeof catchUp === 'object')

  // ===== 6. 规则校验 =====
  const cfg = (await admin.req('/api/alerts')).json.data
  ck('规则查询五级', cfg.rules.length === 5, cfg.rules.map((r) => r.level).join(','))
  ck('级别ATTENTION修正', cfg.rules.some((r) => r.level === 'ATTENTION') && !cfg.rules.some((r) => r.level === 'NOTICE'))
  // 非法规则（提前天数不递减）应 422
  const badRules = cfg.rules.map((r) => ({ level: r.level, days_before: r.level === 'WARNING' ? 30 : r.days_before, notify_roles: r.notifyRoles, repeat_interval_days: r.repeat_interval_days, enabled: !!r.enabled }))
  r = await admin.req('/api/alerts/rules', { method: 'PUT', body: { rules: badRules } })
  ck('规则校验拒绝不递减', r.status === 422, `status=${r.status}`)

  // ===== 7. 通知接口 =====
  r = await admin.req('/api/notifications/unread-count')
  ck('未读数接口', r.status === 200 && r.json.data.count >= 1, `count=${r.json.data?.count}`)
  r = await admin.req('/api/notifications?level=URGENT')
  ck('通知筛选', r.status === 200 && r.json.data.items.every((n) => n.level === 'URGENT'), `count=${r.json.data?.items?.length}`)
  // 单条已读
  const one = (await admin.req('/api/notifications?pageSize=100')).json.data.items[0]
  r = await admin.req(`/api/notifications/${one.id}/read`, { method: 'POST', body: {} })
  ck('单条已读', r.status === 200)
  // 越权访问他人通知 404：创建一个临时用户并给他插一条通知
  const tmpAcc = 'other' + Date.now().toString().slice(-6)
  const empRoleId = db.prepare("SELECT id FROM roles WHERE code='EMPLOYEE'").get().id
  await admin.req('/api/users', { method: 'POST', body: { login_account: tmpAcc, name: '他人', password: 'Other@Pass2026!', role_id: empRoleId, dept_id: rootDept } })
  const otherUid = db.prepare('SELECT id FROM users WHERE login_account = ?').get(tmpAcc).id
  const oi = db.prepare("INSERT INTO notifications (user_id, type, level, title, body, link_type, is_read, created_at) VALUES (?, 'SYSTEM','INFO','他人通知','x','NONE',0,?)").run(otherUid, new Date().toISOString())
  r = await admin.req(`/api/notifications/${Number(oi.lastInsertRowid)}/read`, { method: 'POST', body: {} })
  ck('越权他人通知404', r.status === 404, `status=${r.status}`)
  // 清理：仅清已读超期
  db.prepare('UPDATE notifications SET created_at = ? WHERE id = ?').run('2020-01-01T00:00:00.000Z', one.id)
  const clr = cleanupNotifications(today)
  ck('清理已读超期通知', clr.deleted >= 1, `deleted=${clr.deleted}`)

  // ===== 8. 仪表盘聚合（三角色口径）=====
  r = await admin.req('/api/dashboard')
  ck('仪表盘聚合接口', r.status === 200 && r.json.data.overview && r.json.data.distribution, `total=${r.json.data?.overview?.total}`)
  const dash = r.json.data
  ck('已归档/长期有效排除', dash.overview.total === dash.category.reduce((s, c) => s + c.value, 0), `total=${dash.overview.total}`)
  ck('到期分布口径', Object.values(dash.distribution).reduce((a, b) => a + b, 0) <= dash.overview.total)
  // 普通员工 / 部门负责人统计口径不同
  const empRole = db.prepare("SELECT id FROM roles WHERE code='EMPLOYEE'").get().id
  const stamp = Date.now().toString().slice(-6)
  const empAcc = 'phase4emp' + stamp
  await admin.req('/api/users', { method: 'POST', body: { login_account: empAcc, name: '员工', password: 'Emp@Pass2026!', role_id: empRole, dept_id: rootDept } })
  const empClient = makeClient(); await loginAndPass(empClient, empAcc, 'Emp@Pass2026!')
  const empDash = await empClient.req('/api/dashboard')
  ck('普通员工仪表盘可见', empDash.status === 200, `status=${empDash.status}`)
  const mgrRole = db.prepare("SELECT id FROM roles WHERE code='DEPT_MANAGER'").get().id
  const mgrAcc = 'phase4mgr' + stamp
  await admin.req('/api/users', { method: 'POST', body: { login_account: mgrAcc, name: '负责人', password: 'Mgr@Pass2026!', role_id: mgrRole, dept_id: rootDept } })
  const mgrClient = makeClient(); await loginAndPass(mgrClient, mgrAcc, 'Mgr@Pass2026!')
  const mgrDash = await mgrClient.req('/api/dashboard')
  ck('部门负责人仪表盘可见', mgrDash.status === 200, `status=${mgrDash.status}`)
  // 员工无 alert:manage
  r = await empClient.req('/api/alerts', { method: 'GET' })
  ck('普通员工预警配置403', r.status === 403, `status=${r.status}`)

  console.log(`\n==== 阶段4后端集成测试：${pass} passed, ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
}

run().catch((e) => { console.error('测试异常：', e.stack); process.exit(1) })
