// 第二轮测试修复回归（R2-01 ~ R2-20）。
// 前置：独立数据目录后端已启动（由 run-all.mjs 分配独立端口/目录，CERTIMAX_DISABLE_JOBS=1）。
// 覆盖：批量归档真实生效、恢复解压竞态、加密备份、预警五级、备份失败路径、部门删除 409、
//       归属人姓名搜索、批量分类清空、详情离职标记、敏感变更记录、中文文件名、错误明细保留、
//       前端动态日期、本地日期口径、敏感类型中文标签、重复任务提示、RUNNING 清理、导入文案、死代码、配置说明。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'
import JSZip from 'jszip'
import ExcelJS from 'exceljs'

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000'
const INIT_PWD = process.env.INIT_ADMIN_PASSWORD || 'Init@Pass2026!'
const ADMIN_PWD = process.env.ADMIN_PWD || 'R2Fix@Root2026!'
const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const FRONT_ROOT = path.resolve(backendRoot, '..', 'frontend')

let pass = 0, fail = 0
const ck = (n, c, d = '') => { if (c) { pass++; console.log('ok  ', n, d ? '→ ' + d : '') } else { fail++; console.log('FAIL', n, d ? '→ ' + d : '') } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function client() {
  let cookie = ''
  return {
    get cookie() { return cookie },
    async req(p, { method = 'GET', body, headers = {} } = {}) {
      const h = { 'X-Requested-With': 'XMLHttpRequest', ...headers }
      if (body !== undefined) h['Content-Type'] = 'application/json'
      if (cookie) h.Cookie = cookie
      const r = await fetch(BASE + p, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined })
      const sc = r.headers.get('set-cookie')
      if (sc) { const m = sc.match(/certimax_session=([^;]+)/); if (m) cookie = `certimax_session=${m[1]}` }
      const text = await r.text()
      let data = null
      try { data = JSON.parse(text) } catch {}
      return { status: r.status, data: data?.data, body: data, raw: text }
    }
  }
}
async function login(c, account, password, newPwd) {
  let r = await c.req('/api/auth/login', { method: 'POST', body: { account, password } })
  if (r.status === 200 && newPwd) {
    const me = await (await fetch(BASE + '/api/auth/me', { headers: { Cookie: c.cookie } })).json()
    if (me.data?.mustChangePassword) {
      await c.req('/api/auth/change-password', { method: 'POST', body: { oldPassword: password, newPassword: newPwd, confirmPassword: newPwd } })
      r = await c.req('/api/auth/login', { method: 'POST', body: { account, password: newPwd } })
    }
  }
  return r
}
function todayShanghai() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())
  const g = (t) => parts.find((p) => p.type === t).value
  return `${g('year')}-${g('month')}-${g('day')}`
}
function addDays(s, n) { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

async function run() {
  const admin = client()
  ck('admin 登录/改密', (await login(admin, 'admin', INIT_PWD, ADMIN_PWD)).status === 200)
  const me = (await (await fetch(BASE + '/api/auth/me', { headers: { Cookie: admin.cookie } })).json()).data
  const dataDir = process.env.CERTIMAX_DATA_DIR ? path.resolve(backendRoot, process.env.CERTIMAX_DATA_DIR) : path.join(backendRoot, 'data')
  const db = new Database(path.join(dataDir, 'certimax.db'))

  const mkCred = async (over = {}) => {
    const r = await admin.req('/api/credentials', { method: 'POST', body: {
      category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: `R2凭证-${crypto.randomUUID().slice(0, 6)}`,
      owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: addDays(todayShanghai(), 30), tags: [], ...over
    } })
    return r.data
  }

  // ---------- R2-01 批量归档真实生效 + 整批拒绝 ----------
  const c1 = await mkCred(), c2 = await mkCred()
  const bar = await admin.req('/api/credentials/batch/archive', { method: 'POST', body: { ids: [c1.id, c2.id], reason: 'R2 批量归档' } })
  ck('R2-01 批量归档返回真实成功数', bar.status === 200 && bar.data.success === 2, JSON.stringify(bar.data))
  ck('R2-01 批量归档真实写入 lifecycle', db.prepare('SELECT lifecycle FROM credentials WHERE id IN (?,?)').all(c1.id, c2.id).every((r) => r.lifecycle === 'ARCHIVED'))
  ck('R2-01 批量归档逐条写变更历史', db.prepare("SELECT COUNT(*) n FROM change_logs WHERE credential_id IN (?,?) AND field_name='生命周期' AND new_value='已归档'").get(c1.id, c2.id).n === 2)
  ck('R2-01 批量归档写审计', !!db.prepare("SELECT 1 FROM audit_logs WHERE action='CRED_BATCH' AND detail_json LIKE '%批量归档%'").get())

  // 含未关闭任务 → 整批拒绝
  const c3 = await mkCred(), c4 = await mkCred()
  await admin.req('/api/renewals', { method: 'POST', body: { credentialId: c3.id, dueDate: addDays(todayShanghai(), 5) } })
  const bar2 = await admin.req('/api/credentials/batch/archive', { method: 'POST', body: { ids: [c3.id, c4.id], reason: 'R2 整批拒绝' } })
  ck('R2-01 含未关闭任务整批拒绝 409', bar2.status === 409 && /未关闭/.test(bar2.body?.message || ''), JSON.stringify(bar2.body))
  ck('R2-01 整批拒绝后两条均未归档', db.prepare('SELECT lifecycle FROM credentials WHERE id IN (?,?)').all(c3.id, c4.id).every((r) => r.lifecycle === 'ACTIVE'))
  // 含已归档 → 整批拒绝
  const bar3 = await admin.req('/api/credentials/batch/archive', { method: 'POST', body: { ids: [c1.id, c4.id], reason: 'R2 已归档拒绝' } })
  ck('R2-01 含已归档整批拒绝并列出原因', bar3.status === 409 && /已归档/.test(bar3.body?.message || ''), JSON.stringify(bar3.body))

  // ---------- R2-06 删除存在凭证的部门 409 ----------
  // 新建一个无用户部门，再建一条归属该部门的凭证，验证删除被 409 拒绝
  const dept6 = await admin.req('/api/departments', { method: 'POST', body: { name: `R2部门-${crypto.randomUUID().slice(0, 5)}`, parent_id: null } })
  const c6 = await mkCred({ owner_dept_id: dept6.data.id })
  const delDept = await admin.req(`/api/departments/${dept6.data.id}`, { method: 'DELETE' })
  ck('R2-06 删除含凭证部门返回 409 而非 500', c6 && delDept.status === 409 && /凭证/.test(delDept.body?.message || ''), JSON.stringify(delDept.body))

  // ---------- R2-07 归属人姓名搜索 ----------
  // 创建名为"赵六"的用户并作为归属人
  const uZhao = await admin.req('/api/users', { method: 'POST', body: {
    login_account: 'r2zhao', name: '赵六', password: 'Zhao6@Pass2026!', role_id: 4, dept_id: me.dept.id, employee_no: 'R2Z001'
  } })
  if (uZhao.status === 200) {
    const cZhao = await mkCred({ owner_user_id: uZhao.data.id, name: 'R2归属人搜索凭证' })
    const s1 = await admin.req('/api/credentials?keyword=' + encodeURIComponent('赵六') + '&lifecycle=')
    ck('R2-07 搜"赵六"命中归属人凭证', s1.status === 200 && s1.data.items.some((x) => x.id === cZhao.id), `total=${s1.data?.total}`)
  } else ck('R2-07 创建赵六用户', false, JSON.stringify(uZhao.body))

  // ---------- R2-08 批量改分类清空不适用扩展字段（alpha.17 补齐新分类必填校验） ----------
  const c8 = await mkCred({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', certificate_number: '91310000MA1K3XYZ12', original_location: '档案柜 A-3' })
  const beatBad = await admin.req('/api/credentials/batch/edit', { method: 'POST', body: { ids: [c8.id], category: 'PLATFORM', subcategory: 'GOV_PLATFORM' } })
  const row8Bad = db.prepare('SELECT category,certificate_number FROM credentials WHERE id=?').get(c8.id)
  ck('R2-08 批量改分类缺新分类必填被拒且整批未改', beatBad.status === 422 && row8Bad.category === 'QUALIFICATION', JSON.stringify(beatBad.body))
  const beat = await admin.req('/api/credentials/batch/edit', { method: 'POST', body: {
    ids: [c8.id], category: 'PLATFORM', subcategory: 'GOV_PLATFORM',
    platform_name: 'R2批量平台', account_identifier: 'r2_batch_acct', account_type: '主账号',
    permission_level: '高', account_owner_user_id: me.id
  } })
  const row8 = db.prepare('SELECT category,certificate_number,original_location FROM credentials WHERE id=?').get(c8.id)
  ck('R2-08 批量改分类成功', beat.status === 200, JSON.stringify(beat.body))
  ck('R2-08 清空不适用扩展字段', row8.category === 'PLATFORM' && row8.certificate_number === null && row8.original_location === null, JSON.stringify(row8))
  ck('R2-08 清空字段写变更历史', !!db.prepare('SELECT 1 FROM change_logs WHERE credential_id=? AND field_name IN (?,?) AND new_value=?').get(c8.id, '证照编号', '原件存放位置', '（空）'))

  // ---------- R2-09 详情归属人离职标记 ----------
  const uLi = await admin.req('/api/users', { method: 'POST', body: {
    login_account: 'r2li', name: '李四', password: 'Li4@Pass2026!', role_id: 4, dept_id: me.dept.id, employee_no: 'R2L001'
  } })
  if (uLi.status === 200) {
    const c9 = await mkCred({ owner_user_id: uLi.data.id })
    await admin.req(`/api/users/${uLi.data.id}/status`, { method: 'POST', body: { employmentStatus: 'LEFT' } })
    const det = await admin.req(`/api/credentials/${c9.id}`)
    ck('R2-09 详情返回归属人状态且 ownerInactive=true', det.status === 200 && det.data.state.ownerInactive === true && det.data.owner_employment === 'LEFT',
      JSON.stringify({ s: det.data?.state?.ownerInactive, e: det.data?.owner_employment }))
  } else ck('R2-09 创建李四用户', false, JSON.stringify(uLi.body))

  // ---------- R2-10 敏感信息"已变更"记录可查且无明文 ----------
  // 直接插入一条敏感变更记录（vault 写入同源），验证接口不再过滤
  const c10 = await mkCred()
  db.prepare(`INSERT INTO change_logs (credential_id,field_name,old_value,new_value,changed_by,change_source,changed_at)
    VALUES (?,?,?,?,?,?,?)`).run(c10.id, '敏感信息-平台账号密码', '（已变更）', '（已变更）', me.id, 'MANUAL', new Date().toISOString())
  const logs10 = await admin.req(`/api/credentials/${c10.id}/change-logs`)
  ck('R2-10 敏感变更记录出现在接口', logs10.status === 200 && logs10.data.some((l) => l.field_name === '敏感信息-平台账号密码'))
  ck('R2-10 敏感变更记录不含明文', !JSON.stringify(logs10.data).includes('SuperSecret123'))

  // ---------- R2-11 中文文件名 ----------
  const wb11 = new ExcelJS.Workbook(); const ws11 = wb11.addWorksheet('导入')
  ws11.addRow(['凭证名称', '一级分类', '二级分类', '归属人', '到期日期'])
  ws11.addRow(['R2中文名凭证', '资质证照', '经营资质', '系统管理员', addDays(todayShanghai(), 60)])
  const buf11 = Buffer.from(await wb11.xlsx.writeBuffer())
  const fd11 = new FormData()
  fd11.append('file', new Blob([buf11], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), '导入测试.xlsx')
  const up11 = await fetch(BASE + '/api/import-export/validate', { method: 'POST', headers: { Cookie: admin.cookie, 'X-Requested-With': 'XMLHttpRequest' }, body: fd11 })
  const up11j = await up11.json()
  ck('R2-11 中文文件名导入校验成功', up11.status === 200, JSON.stringify(up11j).slice(0, 120))
  ck('R2-11 批次文件名为中文（非乱码）', /导入测试\.xlsx/.test(up11j.data?.fileName || ''), up11j.data?.fileName)

  // ---------- R2-12 确认导入后错误明细仍可下载 ----------
  // 造一个含错误行的 Excel：第 2 行归属人不存在 → 错误行
  const wb12 = new ExcelJS.Workbook(); const ws12 = wb12.addWorksheet('导入')
  ws12.addRow(['凭证名称', '一级分类', '二级分类', '归属人', '到期日期'])
  ws12.addRow(['R2错误明细凭证', '资质证照', '经营资质', '系统管理员', addDays(todayShanghai(), 60)])
  ws12.addRow(['R2错误行', '资质证照', '经营资质', '不存在的用户XYZ', addDays(todayShanghai(), 60)])
  const buf12 = Buffer.from(await wb12.xlsx.writeBuffer())
  const fd12 = new FormData()
  fd12.append('file', new Blob([buf12], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), '错误明细测试.xlsx')
  const up12 = await fetch(BASE + '/api/import-export/validate', { method: 'POST', headers: { Cookie: admin.cookie, 'X-Requested-With': 'XMLHttpRequest' }, body: fd12 })
  const up12j = await up12.json()
  ck('R2-12 校验产生错误行', up12j.data?.errorCount >= 1, JSON.stringify(up12j.data).slice(0, 160))
  const batch12 = up12j.data?.batchId
  // 暂存阶段错误明细可下载
  const errStaging = await fetch(BASE + `/api/import-export/errors/staging/${batch12}`, { headers: { Cookie: admin.cookie, 'X-Requested-With': 'XMLHttpRequest' } })
  ck('R2-12 暂存错误明细可下载', errStaging.status === 200, `status=${errStaging.status}`)
  // 确认导入
  const conf12 = await admin.req('/api/import-export/confirm', { method: 'POST', body: { batchId: batch12 } })
  ck('R2-12 确认导入成功', conf12.status === 200, JSON.stringify(conf12.body).slice(0, 120))
  // 找到该批次的 id（按文件名）
  const batchRow = db.prepare('SELECT id, error_file_path FROM import_batches WHERE file_name=? ORDER BY id DESC LIMIT 1').get('错误明细测试.xlsx')
  ck('R2-12 确认后批次保留错误明细路径', !!batchRow?.error_file_path, JSON.stringify(batchRow))
  const errAfter = await fetch(BASE + `/api/import-export/errors/${batchRow?.id}`, { headers: { Cookie: admin.cookie, 'X-Requested-With': 'XMLHttpRequest' } })
  ck('R2-12 确认导入后错误明细仍可下载（非 404）', errAfter.status === 200, `status=${errAfter.status}`)
  ck('R2-12 错误明细文件名无双扩展名', !/\.xlsx\.xlsx/.test(batchRow?.error_file_path || ''), batchRow?.error_file_path)

  // ---------- R2-16 重复创建续期任务友好提示 ----------
  const c16 = await mkCred()
  await admin.req('/api/renewals', { method: 'POST', body: { credentialId: c16.id, dueDate: addDays(todayShanghai(), 5) } })
  const dup16 = await admin.req('/api/renewals', { method: 'POST', body: { credentialId: c16.id, dueDate: addDays(todayShanghai(), 6) } })
  ck('R2-16 重复创建返回 409 且含任务编号', dup16.status === 409 && /未关闭(?:续期)?任务\s*#\d+/.test(dup16.body?.message || ''), JSON.stringify(dup16.body))

  // ---------- R2-17 RUNNING 备份清理（直接调用恢复函数，等价于启动路径） ----------
  const bkId = db.prepare(`INSERT INTO backups (file_name,file_size,sha256,trigger_type,status,error_message,created_by,created_at,deleted_at)
    VALUES (?,0,'','manual','RUNNING','',?,?,NULL)`).run(`r2-stale-${crypto.randomUUID().slice(0, 6)}.zip`, me.id, new Date().toISOString()).lastInsertRowid
  const stub = spawnSync(process.execPath, ['-e', `
    import('./src/config/index.js').then(async ({config}) => {
      const { recoverInterruptedBackups } = await import('./src/modules/backup/service.js')
      const n = recoverInterruptedBackups()
      console.log('RECOVERED=' + n)
      const { closeDb } = await import('./src/db/index.js'); closeDb()
    })`], { cwd: backendRoot, env: { ...process.env, CERTIMAX_DATA_DIR: dataDir, CERTIMAX_DISABLE_JOBS: '1' }, encoding: 'utf-8' })
  ck('R2-17 启动时清理残留 RUNNING 记录', /RECOVERED=1/.test(stub.stdout || ''), (stub.stdout || stub.stderr || '').slice(-120))
  ck('R2-17 残留记录变 FAILED 且写 error_message', (() => { const r = db.prepare('SELECT status,error_message FROM backups WHERE id=?').get(bkId); return r.status === 'FAILED' && r.error_message.includes('重启') })())

  // ---------- R2-20 配置说明不重复 ----------
  const cfg = (await admin.req('/api/config')).data
  const site = cfg.items.find((i) => i.key === 'siteNameZh')
  ck('R2-20 站点中文名称 description 与 label 不重复', site && site.description !== site.label && site.description.length > 4, JSON.stringify(site))

  // ---------- R2-05 备份目录不可写 → FAILED + 通知 + 审计 + 可理解错误（API 路径） ----------
  const backupsDir = path.join(dataDir, 'backups')
  if (fs.existsSync(backupsDir)) fs.rmSync(backupsDir, { recursive: true, force: true })
  fs.writeFileSync(backupsDir, 'block') // 目录路径被同名文件占用，mkdirSync 抛错
  const fail5 = await admin.req('/api/backups', { method: 'POST' })
  ck('R2-05 备份目录不可写返回 500 业务错误', fail5.status === 500)
  ck('R2-05 错误为可理解业务错误（非裸 500）', /备份失败/.test(fail5.body?.message || ''), JSON.stringify(fail5.body))
  ck('R2-05 写 FAILED 记录', !!db.prepare("SELECT 1 FROM backups WHERE status='FAILED'").get())
  ck('R2-05 写审计', !!db.prepare("SELECT 1 FROM audit_logs WHERE action='BACKUP_CREATE' AND result='FAIL'").get())
  ck('R2-05 写系统通知给管理员', !!db.prepare("SELECT 1 FROM notifications WHERE title='备份失败'").get())
  fs.rmSync(backupsDir, { force: true }); fs.mkdirSync(backupsDir, { recursive: true }) // 恢复目录

  // ---------- R2-04 预警五级边界（直接调用纯服务，传 baseDate） ----------
  const svc = await import('../../src/modules/alerts/service.js')
  const base = todayShanghai()
  const ruleList = db.prepare('SELECT * FROM alert_rules WHERE enabled=1').all()
  const levels = { 60: 'REMIND', 30: 'ATTENTION', 14: 'WARNING', 7: 'URGENT', 0: 'URGENT', [-1]: 'EXPIRED' }
  for (const [n, expect] of Object.entries(levels)) {
    const days = Number(n)
    const fake = { is_long_term: 0, expiry_date: addDays(base, days) }
    const got = svc.levelForCredential(fake, base, ruleList)
    ck(`R2-04 ${days} 天判定为 ${expect}`, got?.level === expect, JSON.stringify(got))
  }

  // ---------- R2-14 后端业务日期使用 Asia/Shanghai（静态检查） ----------
  const dashboardSrc = fs.readFileSync(path.join(backendRoot, 'src/modules/dashboard/routes.js'), 'utf-8')
  const alertsSrc = fs.readFileSync(path.join(backendRoot, 'src/modules/alerts/service.js'), 'utf-8')
  ck('R2-14 dashboard 使用 todayLocal', /todayLocal\(\)/.test(dashboardSrc) && !/new Date\(\)\.toISOString\(\)\.slice\(0, 10\)/.test(dashboardSrc))
  ck('R2-14 alerts 使用 todayLocal', /todayLocal\(\)/.test(alertsSrc) && !/nowISO\(\)\.slice\(0, 10\)/.test(alertsSrc))

  // ---------- 前端相关静态检查（R2-13/15/18/19/20） ----------
  const fDate = fs.readFileSync(path.join(FRONT_ROOT, 'src/utils/date.js'), 'utf-8')
  ck('R2-13 前端 date.js 无硬编码 TODAY', !/TODAY\s*=\s*'2026-12-21'/.test(fDate) && /todayLocal\(\)/.test(fDate))
  const allVue = []
  const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); const st = fs.statSync(p); if (st.isDirectory()) walk(p); else if (/\.(vue|js)$/.test(f)) allVue.push(p) } }
  walk(path.join(FRONT_ROOT, 'src'))
  const todayRefs = allVue.filter((p) => { const s = fs.readFileSync(p, 'utf-8'); return /\bTODAY\b/.test(s) })
  ck('R2-13 前端无残留 TODAY 引用', todayRefs.length === 0, todayRefs.map((p) => path.basename(p)).join(','))
  const fConst = fs.readFileSync(path.join(FRONT_ROOT, 'src/utils/constants.js'), 'utf-8')
  ck('R2-15 SECRET_TYPES 含小写键', /platform_password:\s*'平台账号密码'/.test(fConst))
  const fImp = fs.readFileSync(path.join(FRONT_ROOT, 'src/views/import-export/ImportExport.vue'), 'utf-8')
  ck('R2-18 导入页无"静默丢弃"文案', !/静默丢弃/.test(fImp))
  ck('R2-19 buildMockFile 已移除', !/export async function buildMockFile/.test(fs.readFileSync(path.join(FRONT_ROOT, 'src/utils/mockFile.js'), 'utf-8')))
  ck('R2-19 alerts.js 已删除', !fs.existsSync(path.join(FRONT_ROOT, 'src/utils/alerts.js')))
  const cfgConst = fs.readFileSync(path.join(backendRoot, 'src/config/constants.js'), 'utf-8')
  ck('R2-20 默认配置 description 为用途说明', /站点名称'[^\n]*显示/.test(cfgConst) || cfgConst.includes("description: '显示在登录页与页面标题'"))

  // ---------- R2-02 / R2-03 / R2-05 独立临时目录脚本演练 ----------
  await standaloneScripts(backendRoot)

  db.close()
  console.log(`\nR2 修复回归测试结果：${pass} passed / ${fail} failed`)
  if (fail) process.exitCode = 1
}

async function standaloneScripts(backendRoot) {
  // R2-02：30 个附件备份→恢复→30 个完整；缺失附件非 0 退出
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'certimax-r2-'))
  const env = { ...process.env,
    CERTIMAX_DATA_DIR: path.join(tmp, 'data'), CERTIMAX_BOOTSTRAP_DIR: path.join(tmp, 'bootstrap'),
    CERTIMAX_LOG_DIR: path.join(tmp, 'logs'), CERTIMAX_DISABLE_JOBS: '1', CERTIMAX_ADMIN_PASSWORD: 'R2Init@Pass2026!' }
  const init = spawnSync(process.execPath, ['scripts/init-admin.js'], { cwd: backendRoot, env, encoding: 'utf-8' })
  ck('R2-02 恢复演练库初始化', init.status === 0, init.stderr?.slice(-120))
  const dataDir = path.join(tmp, 'data')
  const dbFile = path.join(dataDir, 'certimax.db')
  const uploads = path.join(dataDir, 'uploads'); fs.mkdirSync(uploads, { recursive: true })
  // 写入 30 个附件文件 + 30 条 credential_files 记录
  const dbw = new Database(dbFile)
  const now = new Date().toISOString()
  const cidInfo = dbw.prepare(`INSERT INTO credentials (category,subcategory,name,owner_user_id,owner_dept_id,lifecycle,is_long_term,tags,cost_currency,created_by,created_at,updated_by,updated_at)
    VALUES ('QUALIFICATION','BIZ_QUALIFICATION','R2附件凭证',1,1,'ACTIVE',0,'[]','CNY',1,?,1,?)`).run(now, now)
  const cid = Number(cidInfo.lastInsertRowid)
  const insF = dbw.prepare(`INSERT INTO credential_files (credential_id,file_name,stored_name,file_path,file_type,file_size,sha256,uploaded_by,created_at,deleted_at)
    VALUES (?,?,?,?,?,?,?,?,?,NULL)`)
  for (let i = 0; i < 30; i++) {
    const rel = `r2/${i}.pdf`; fs.mkdirSync(path.join(uploads, 'r2'), { recursive: true })
    fs.writeFileSync(path.join(uploads, rel), `attachment-${i}`)
    insF.run(cid, `附件${i}.pdf`, 'stored'+i, rel, 'pdf', 12, '', 1, now)
  }
  dbw.close()
  const bk = spawnSync(process.execPath, ['scripts/backup.js'], { cwd: backendRoot, env, encoding: 'utf-8' })
  ck('R2-02 备份脚本成功', bk.status === 0, bk.stdout?.slice(-120))
  const bkFile = (bk.stdout || '').match(/成功：(\S+?\.zip(?:\.enc)?)/)?.[1]
  // 删除部分附件模拟恢复前状态
  fs.rmSync(path.join(uploads, 'r2'), { recursive: true, force: true })
  const rs = spawnSync(process.execPath, ['scripts/restore.js', bkFile, '--confirmed-stopped'], { cwd: backendRoot, env, encoding: 'utf-8' })
  ck('R2-02 恢复脚本退出码 0（附件齐全）', rs.status === 0, (rs.stdout + rs.stderr).slice(-200))
  const restoredFiles = fs.readdirSync(path.join(uploads, 'r2')).filter((f) => f.endsWith('.pdf'))
  ck('R2-02 恢复后 30 个附件完整', restoredFiles.length === 30, `files=${restoredFiles.length}`)

  // 模拟缺失：构造一个数据库引用但包内无文件的备份 → 恢复应非 0 退出
  const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'certimax-r2-miss-'))
  const env2 = { ...env, CERTIMAX_DATA_DIR: path.join(tmp2, 'data'), CERTIMAX_BOOTSTRAP_DIR: path.join(tmp2, 'bootstrap') }
  const init2 = spawnSync(process.execPath, ['scripts/init-admin.js'], { cwd: backendRoot, env: env2, encoding: 'utf-8' })
  const dbFile2 = path.join(env2.CERTIMAX_DATA_DIR, 'certimax.db')
  const dbw2 = new Database(dbFile2)
  const now2 = new Date().toISOString()
  const cid2 = Number(dbw2.prepare(`INSERT INTO credentials (category,subcategory,name,owner_user_id,owner_dept_id,lifecycle,is_long_term,tags,cost_currency,created_by,created_at,updated_by,updated_at)
    VALUES ('QUALIFICATION','BIZ_QUALIFICATION','R2缺失附件',1,1,'ACTIVE',0,'[]','CNY',1,?,1,?)`).run(now2, now2).lastInsertRowid)
  dbw2.prepare(`INSERT INTO credential_files (credential_id,file_name,stored_name,file_path,file_type,file_size,sha256,uploaded_by,created_at,deleted_at)
    VALUES (?,?,?,?,?,?,?,?,?,NULL)`).run(cid2, 'missing.pdf', 'stored-m', 'r2/missing.pdf', 'pdf', 12, '', 1, now2)
  dbw2.close()
  const bk2 = spawnSync(process.execPath, ['scripts/backup.js'], { cwd: backendRoot, env: env2, encoding: 'utf-8' })
  const bkFile2 = (bk2.stdout || '').match(/成功：(\S+?\.zip(?:\.enc)?)/)?.[1]
  const rs2 = spawnSync(process.execPath, ['scripts/restore.js', path.join(env2.CERTIMAX_DATA_DIR, 'backups', bkFile2), '--confirmed-stopped', '--no-record'],
    { cwd: backendRoot, env: env2, encoding: 'utf-8' })
  ck('R2-02 缺失附件恢复非 0 退出', rs2.status !== 0, `exit=${rs2.status}`)
  ck('R2-02 缺失附件列出清单', /缺失附件清单/.test((rs2.stdout || '') + (rs2.stderr || '')))

  // R2-03：加密备份端到端（独立环境设置口令）
  const tmp3 = fs.mkdtempSync(path.join(os.tmpdir(), 'certimax-r2-enc-'))
  const env3 = { ...env, CERTIMAX_DATA_DIR: path.join(tmp3, 'data'), CERTIMAX_BOOTSTRAP_DIR: path.join(tmp3, 'bootstrap'),
    CERTIMAX_BACKUP_PASSPHRASE: 'Bak@Pass2026' }
  const init3 = spawnSync(process.execPath, ['scripts/init-admin.js'], { cwd: backendRoot, env: env3, encoding: 'utf-8' })
  const dbFile3 = path.join(env3.CERTIMAX_DATA_DIR, 'certimax.db')
  const dbw3 = new Database(dbFile3); const n3 = new Date().toISOString()
  dbw3.prepare(`INSERT INTO credentials (category,subcategory,name,owner_user_id,owner_dept_id,lifecycle,is_long_term,tags,cost_currency,created_by,created_at,updated_by,updated_at)
    VALUES ('QUALIFICATION','BIZ_QUALIFICATION','R2加密凭证',1,1,'ACTIVE',0,'[]','CNY',1,?,1,?)`).run(n3, n3); dbw3.close()
  const bk3 = spawnSync(process.execPath, ['scripts/backup.js'], { cwd: backendRoot, env: env3, encoding: 'utf-8' })
  ck('R2-03 加密备份成功', bk3.status === 0, bk3.stdout?.slice(-160))
  const encFile = (bk3.stdout || '').match(/成功：(\S+?\.zip\.enc)/)?.[1]
  const encPath = path.join(env3.CERTIMAX_DATA_DIR, 'backups', encFile || '')
  if (encFile && fs.existsSync(encPath)) {
    const head = fs.readFileSync(encPath).subarray(0, 6).toString('ascii')
    const whole = fs.readFileSync(encPath)
    ck('R2-03 备份文件为 CMBAK1 密文非明文', head === 'CMBAK1' && !whole.includes(Buffer.from('SQLite format 3')))
    // 校验值记录存在
    const verifyDb = new Database(dbFile3, { readonly: true })
    ck('R2-03 加密备份写 SUCCESS 记录', !!verifyDb.prepare("SELECT 1 FROM backups WHERE file_name=? AND status='SUCCESS'").get(encFile))
    verifyDb.close()
    // 解密恢复
    const rs3 = spawnSync(process.execPath, ['scripts/restore.js', encPath, '--confirmed-stopped'], { cwd: backendRoot, env: env3, encoding: 'utf-8' })
    ck('R2-03 加密备份用同口令恢复成功', rs3.status === 0, (rs3.stdout + rs3.stderr).slice(-200))
    const restored3 = new Database(dbFile3, { readonly: true })
    ck('R2-03 恢复后数据一致', !!restored3.prepare("SELECT 1 FROM credentials WHERE name='R2加密凭证'").get())
    ck('R2-03 恢复写 BACKUP_RESTORE 审计', !!restored3.prepare("SELECT 1 FROM audit_logs WHERE action='BACKUP_RESTORE'").get())
    restored3.close()
  } else ck('R2-03 生成 .enc 文件', false, bk3.stdout?.slice(-200))

  for (const d of [tmp, tmp2, tmp3]) { try { fs.rmSync(d, { recursive: true, force: true }) } catch {} }
}

run().catch((e) => { console.error('R2 测试异常：', e); process.exit(1) })
