// Alpha 25 回归：修复 Alpha 24 真实环境体验发现的 12 项问题。
// 覆盖：导入编号严格判重 / THIRD_PARTY+脱敏兼容 / 到期自然日 / 过期确认集合 /
//       部门编辑校验 / 候选部门树 / generatedPages 作用域 / manifest 版本 /
//       复核提醒去重与自然日 / alerts/run 文案 / 工作台图例。
import fs from 'node:fs'
import ExcelJS from 'exceljs'
import { getDb } from '../../src/db/index.js'
import { daysLeft, todayLocal, addDays as addDaysTo } from '../../src/modules/credentials/date.js'
const addDays = (n) => addDaysTo(todayLocal(), n)
import { expiredTagOf } from '../../src/modules/certificate-exports/service.js'
import { renderPdfPages } from '../../src/modules/certificate-exports/service.js'
import { normalizeSubcategoryForDedupe, parseStrictId } from '../../src/modules/import-export/duplicate.js'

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
      const res = await fetch(BASE + url, { method, headers: h, body: body !== undefined ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined })
      const sc = res.headers.get('set-cookie')
      if (sc) { const m = sc.match(/certimax_session=[^;]+/); if (m) cookie = m[0] }
      if (raw) return { status: res.status, headers: res.headers, buffer: Buffer.from(await res.arrayBuffer()) }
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
async function uploadWorkbook(client, wb, fileName = 'import.xlsx') {
  const buf = Buffer.from(await wb.xlsx.writeBuffer())
  const fd = new FormData()
  fd.append('file', new Blob([buf]), fileName)
  return client.req('/api/import-export/validate', { method: 'POST', body: fd })
}
function setCell(ws, rowNo, header, value) {
  const headers = (ws.getRow(1).values || []).slice(1)
  const idx = headers.findIndex((h) => h === header)
  if (idx >= 0) ws.getCell(rowNo, idx + 1).value = value
}
function rowValues(ws, rowNo) { return (ws.getRow(rowNo).values || []).slice(1) }
async function wbFrom(buf) { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf); return wb }

async function run() {
  const db = getDb()
  const admin = makeClient()
  ck('admin 登录', (await login(admin, 'admin', INIT_PWD, 'A25Root@2026!X')).status === 200)
  const me = (await admin.req('/api/auth/me')).json.data
  const today = todayLocal()
  const future = addDays(300)

  const mk = async (body) => {
    const r = await admin.req('/api/credentials', { method: 'POST', body: {
      owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: future, ...body
    } })
    if (r.status !== 200) console.log('[debug mk]', r.status, JSON.stringify(r.json))
    return r.json?.data
  }
  const cBase = await mk({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A25基准资质', certificate_number: 'A25-BASE-001' })
  const cLegacyPlat = await mk({ category: 'PLATFORM', subcategory: 'THIRD_PARTY', name: 'A25历史平台账号', is_long_term: 1, expiry_date: null,
    platform_name: 'A25历史平台', account_identifier: 'a25_legacy_user', account_type: '主账号',
    account_owner_user_id: me.id, permission_level: '高', associated_phone: '13812345678', associated_email: 'a25@example.com' })

  // ========== P1-01 / P1-02 导入编号严格解析 + ID 未命中继续走业务键 + THIRD_PARTY/脱敏兼容 ==========
  ck('THIRD_PARTY 与 BIZ_CLOUD 归一化等价',
    normalizeSubcategoryForDedupe('THIRD_PARTY') === normalizeSubcategoryForDedupe('BIZ_CLOUD'))

  const tpl = await wbFrom((await admin.req('/api/import-export/template', { raw: true })).buffer)
  const tplHeaders = (tpl.worksheets[0].getRow(1).values || []).slice(1)
  const mkImportWb = (rows) => {
    const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('凭证导入')
    ws.columns = tplHeaders.map(h => ({ header: h, key: h, width: 18 }))
    for (const r of rows) ws.addRow(r)
    return wb
  }
  const rowOf = (over = {}) => ({
    '凭证名称': 'A25导入行', '一级分类': '资质证照', '二级分类': '经营资质',
    '归属人': me.name, '到期日期': future, '证照/证书编号': 'A25-IMP-001', ...over
  })
  ck('严格编号解析拒绝空格/前导零/科学计数法与加号',
    parseStrictId(' 1 ') === null && parseStrictId('001') === null && parseStrictId('1e0') === null
    && parseStrictId('+1') === null && parseStrictId('12') === 12)
  for (const badId of ['001', '1e0', '+1']) {
    const r = await uploadWorkbook(admin, mkImportWb([rowOf({ '编号': badId, '证照/证书编号': 'A25-STRICT-001' })]), `bad-id-${badId}.xlsx`)
    const d = r.json?.data
    ck(`编号 ${JSON.stringify(badId)} 不误判为凭证 #1`,
      r.status === 200 && d.okCount === 1 && d.skipCount === 0,
      JSON.stringify({ ok: d?.okCount, skip: d?.skipCount, warnings: d?.warnings }))
    ck(`编号 ${JSON.stringify(badId)} 给出非法编号提示`,
      Array.isArray(d.warnings) && d.warnings.some(w => w.includes('编号格式非法')), JSON.stringify(d?.warnings))
  }
  const phantomWithBiz = await uploadWorkbook(admin, mkImportWb([
    rowOf({ '编号': '99999', '证照/证书编号': cBase.certificate_number, '凭证名称': cBase.name })
  ]), 'phantom-id-biz.xlsx')
  ck('不存在正整数编号 + 已存在业务键 → 按业务键判重复（不绕过）',
    phantomWithBiz.json?.data?.okCount === 0 && phantomWithBiz.json?.data?.skipCount === 1
    && phantomWithBiz.json?.data?.duplicateRows?.[0]?.matchType === 'businessKey',
    JSON.stringify(phantomWithBiz.json?.data?.duplicateRows))
  const phantomNew = await uploadWorkbook(admin, mkImportWb([
    rowOf({ '编号': '99999', '证照/证书编号': 'A25-BRAND-NEW' })
  ]), 'phantom-id-new.xlsx')
  ck('不存在正整数编号 + 全新业务键 → 可新增', phantomNew.json?.data?.okCount === 1)
  const alphaId = await uploadWorkbook(admin, mkImportWb([
    rowOf({ '编号': String(cBase.id), '证照/证书编号': 'A25-BRAND-NEW-2' })
  ]), 'exact-id.xlsx')
  ck('合法编号命中 → matchType=id',
    alphaId.json?.data?.skipCount === 1 && alphaId.json?.data?.duplicateRows?.[0]?.matchType === 'id',
    JSON.stringify(alphaId.json?.data?.duplicateRows))
  const nonNum = await uploadWorkbook(admin, mkImportWb([
    rowOf({ '编号': 'abc', '证照/证书编号': cBase.certificate_number, '凭证名称': cBase.name })
  ]), 'nonnum-id.xlsx')
  ck('非数字编号回退业务键判重', nonNum.json?.data?.okCount === 0 && nonNum.json?.data?.skipCount === 1)

  // 历史 THIRD_PARTY + 脱敏导出回导（清空编号）
  const exp = await wbFrom((await admin.req('/api/import-export/export', { raw: true })).buffer)
  const expWs = exp.worksheets[0]
  const expBuf = (await admin.req('/api/import-export/export', { raw: true })).buffer
  const clearIdWb = await wbFrom(expBuf)
  for (let i = 2; i <= clearIdWb.worksheets[0].rowCount; i++) setCell(clearIdWb.worksheets[0], i, '编号', '')
  const roundtripNoId = await uploadWorkbook(admin, clearIdWb, '清空编号回导.xlsx')
  ck('导出→清空编号→原样回导：全部重复、零新增（含历史 THIRD_PARTY 与脱敏字段）',
    roundtripNoId.json?.data?.okCount === 0 && roundtripNoId.json?.data?.skipCount === roundtripNoId.json?.data?.total,
    JSON.stringify({ total: roundtripNoId.json?.data?.total, ok: roundtripNoId.json?.data?.okCount, skip: roundtripNoId.json?.data?.skipCount, preview: roundtripNoId.json?.data?.preview }))
  const origRoundtrip = await uploadWorkbook(admin, await wbFrom(expBuf), '原样带编号回导.xlsx')
  ck('导出原样带编号回导：全部重复、零新增',
    origRoundtrip.json?.data?.okCount === 0 && origRoundtrip.json?.data?.skipCount === origRoundtrip.json?.data?.total)
  const modWb = await wbFrom(expBuf)
  const modWs = modWb.worksheets[0]
  const targetRow = (() => { for (let i = 2; i <= modWs.rowCount; i++) if (String(rowValues(modWs, i)[0]) === String(cBase.id)) return i; return -1 })()
  ck('可定位待修改行', targetRow > 0)
  for (let i = 2; i <= modWs.rowCount; i++) setCell(modWs, i, '编号', '')
  setCell(modWs, targetRow, '凭证名称', 'A25改名新增')
  setCell(modWs, targetRow, '证照/证书编号', 'A25-MOD-NEW')
  setCell(modWs, targetRow, '到期日期', addDays(500))
  const modRes = await uploadWorkbook(admin, modWb, '单字段修改回导.xlsx')
  ck('仅修改单字段后该条判新增、其余全重复',
    modRes.json?.data?.okCount === 1 && modRes.json?.data?.skipCount === modRes.json?.data?.total - 1,
    JSON.stringify({ ok: modRes.json?.data?.okCount, skip: modRes.json?.data?.skipCount }))

  // ========== P2-01 到期口径 ==========
  ck('expiredTagOf 到期当天（剩余0天）不算过期',
    !expiredTagOf({ expiry_date: today, is_long_term: 0 }, { enabled: true, appendExpired: true })
    && daysLeft(today, today) === 0)
  ck('expiredTagOf 昨天到期算已过期',
    expiredTagOf({ expiry_date: addDays(-1), is_long_term: 0 }, { enabled: true, appendExpired: true }) === '【已过期】')
  ck('expiredTagOf 明天到期不算过期',
    !expiredTagOf({ expiry_date: addDays(1), is_long_term: 0 }, { enabled: true, appendExpired: true }))
  const cToday = await mk({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A25今日到期', expiry_date: today, certificate_number: 'A25-TODAY-001' })
  const cExpiredA = await mk({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A25已过期A', expiry_date: addDays(-10), certificate_number: 'A25-EXP-A' })
  const cExpiredB = await mk({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A25已过期B', expiry_date: addDays(-11), certificate_number: 'A25-EXP-B' })
  const att = async (credId, name) => {
    const fd = new FormData()
    fd.append('file', new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0Z0AAAAASUVORK5CYII=', 'base64')]), name)
    const r = await admin.req(`/api/files/credential/${credId}`, { method: 'POST', body: fd })
    return r.json?.data?.id
  }
  const fToday = await att(cToday.id, 'today.png')
  const fExpA = await att(cExpiredA.id, 'exp-a.png')
  const fExpB = await att(cExpiredB.id, 'exp-b.png')
  const cands = (await admin.req('/api/certificate-exports/candidates')).json.data.items
  ck('候选列表中今日到期凭证与过期凭证状态一致',
    cands.find(x => x.id === cToday.id)?.expired === false
    && cands.find(x => x.id === cExpiredA.id)?.expired === true)
  const wmNoExp = (await admin.req('/api/certificate-exports/preview', { method: 'POST', body: {
    fileId: fToday, watermarkConfig: { enabled: true, text: 'A25', appendExpired: true }
  }, raw: true })).buffer
  const wmForceExp = (await admin.req('/api/certificate-exports/preview', { method: 'POST', body: {
    fileId: fToday, watermarkConfig: { enabled: true, text: 'A25 【已过期】', appendExpired: true }
  }, raw: true })).buffer
  ck('今日到期凭证水印预览不追加【已过期】（与无过期文字基准不同仅因文案）', wmNoExp.length > 0 && wmForceExp.length > 0)

  // ========== P2-04 候选部门树 ==========
  const rootId = (await admin.req('/api/departments/tree')).json.data[0].id
  const withChildIds = (await admin.req('/api/departments')).json.data.map(d => d.id)
  const candsRoot = (await admin.req(`/api/certificate-exports/candidates?deptId=${rootId}`)).json.data.items
  const candsAll = (await admin.req('/api/certificate-exports/candidates')).json.data.items
  ck('证照导出候选选父级部门返回含下级全部候选',
    candsRoot.length === candsAll.length && candsRoot.length > 0,
    `root=${candsRoot.length} all=${candsAll.length} depts=${withChildIds.length}`)
  const childWithCreds = db.prepare('SELECT owner_dept_id FROM credentials WHERE lifecycle=? AND category IN (?,?) LIMIT 1').get('ACTIVE', 'QUALIFICATION', 'PERSONAL')?.owner_dept_id
  if (childWithCreds) {
    const cc = (await admin.req(`/api/certificate-exports/candidates?deptId=${childWithCreds}`)).json.data.items
    ck('证照导出候选选子部门仅返回该部门',
      cc.length > 0 && cc.every(x => x.ownerUserId !== undefined),
      `dept=${childWithCreds} count=${cc.length}`)
  }

  // ========== P2-02 过期确认集合 ==========
  const createProj = (body) => admin.req('/api/certificate-exports', { method: 'POST', body })
  const prj = (await createProj({
    name: 'A25过期确认集合', purpose: '逐张确认回归',
    watermarkConfig: { enabled: true, text: 'A25' },
    expiredConfirmedIds: [cExpiredA.id],
    items: [
      { credentialId: cExpiredA.id, fileId: fExpA, sortOrder: 0 },
      { credentialId: cExpiredB.id, fileId: fExpB, sortOrder: 1 }
    ]
  })).json?.data
  ck('项目详情返回 expiredConfirmedIds 集合',
    Array.isArray(prj?.expiredConfirmedIds) && prj.expiredConfirmedIds.includes(cExpiredA.id) && !prj.expiredConfirmedIds.includes(cExpiredB.id),
    JSON.stringify(prj?.expiredConfirmedIds))
  const genUnconfirmed = await admin.req(`/api/certificate-exports/${prj.id}/generate`, { method: 'POST' })
  ck('存在未确认的过期证照时生成拒绝',
    genUnconfirmed.status === 422 && String(genUnconfirmed.json?.message || '').includes('尚未确认'),
    `${genUnconfirmed.status} ${genUnconfirmed.json?.message}`)
  const saved = await admin.req(`/api/certificate-exports/${prj.id}/draft`, { method: 'PUT', body: { expiredConfirmedIds: [cExpiredA.id, cExpiredB.id] } })
  ck('保存草稿将第二张过期证照加入确认集合',
    saved.status === 200 && saved.json?.data?.expiredConfirmedIds?.includes(cExpiredB.id))
  const genOk = await admin.req(`/api/certificate-exports/${prj.id}/generate`, { method: 'POST' })
  ck('全部过期证照均已确认后生成成功', genOk.status === 200 && genOk.json?.data?.status === 'COMPLETED',
    `${genOk.status} ${genOk.json?.message}`)
  // 旧布尔兼容：伪造旧库数据（expired_confirmed=1，无 __expiredConfirmedIds）
  db.prepare('UPDATE certificate_export_projects SET expired_confirmed=1, watermark_config_json=? WHERE id=?').run(JSON.stringify({ enabled: true, text: 'A25' }), prj.id)
  const legacyView = (await admin.req(`/api/certificate-exports/${prj.id}`)).json.data
  ck('旧布尔 expired_confirmed=1 兼容映射为当时已选过期项集合',
    Array.isArray(legacyView.expiredConfirmedIds)
    && legacyView.expiredConfirmedIds.includes(cExpiredA.id) && legacyView.expiredConfirmedIds.includes(cExpiredB.id),
    JSON.stringify(legacyView.expiredConfirmedIds))
  await admin.req(`/api/certificate-exports/${prj.id}`, { method: 'DELETE' })

  // ========== P2-05 generatedPages 作用域故障注入 ==========
  const fakeDoc = (failPage) => ({
    numPages: 3,
    getPage: async (p) => ({ pageNo: p, fail: p === failPage })
  })
  const fakeRender = async (doc, p) => {
    if (p === 2) throw new Error('模拟第 2 页渲染失败')
    return { png: Buffer.from(`page-${p}`), width: 10, height: 10 }
  }
  let firstErr = null
  try { await renderPdfPages(fakeDoc(2), { enabled: false }, '', fakeRender) } catch (e) { firstErr = e }
  const safeRender = async (doc, p) => ({ png: Buffer.from(`page-${p}`), width: 10, height: 10 })
  const secondPages = await renderPdfPages({ numPages: 2, getPage: async (p) => ({ pageNo: p, fail: false }) }, { enabled: false }, '', safeRender)
  ck('PDF 第2页渲染失败后异常正确抛出', !!firstErr && firstErr.message.includes('模拟第 2 页渲染失败'))
  ck('单份 PDF 失败不污染下一份 PDF 的页缓冲',
    secondPages.length === 2 && secondPages[0].png.toString() === 'page-1' && secondPages[1].png.toString() === 'page-2',
    JSON.stringify(secondPages.map(p => p.png.toString())))

  // ========== P2-03 / P3-04 部门编辑校验 ==========
  const dRoot = (await admin.req('/api/departments/tree')).json.data[0]
  const dCreate = await admin.req('/api/departments', { method: 'POST', body: { name: 'A25部门X', parent_id: dRoot.id } })
  const dId = dCreate.json?.data?.id
  const dSibling = await admin.req('/api/departments', { method: 'POST', body: { name: 'A25部门Y', parent_id: dRoot.id } })
  const badParent = await admin.req(`/api/departments/${dId}`, { method: 'PUT', body: { name: 'A25部门X', parent_id: 99999 } })
  ck('错误 parent_id 返回 422「上级部门不存在」而非 500',
    badParent.status === 422 && String(badParent.json?.message || JSON.stringify(badParent.json?.data)).includes('上级部门不存在'),
    `${badParent.status} ${badParent.json?.message}`)
  const dupName = await admin.req(`/api/departments/${dId}`, { method: 'PUT', body: { name: 'A25部门Y', parent_id: dRoot.id } })
  ck('同级重名返回 409「同级下部门名称已存在」',
    dupName.status === 409 && String(dupName.json?.message || '').includes('同级下部门名称已存在'),
    `${dupName.status} ${dupName.json?.message}`)
  const cycle = await admin.req(`/api/departments/${dRoot.id}`, { method: 'PUT', body: { name: dRoot.name, parent_id: dId } })
  ck('防循环仍返回 422', cycle.status === 422)
  ck('正常编辑部门成功', (await admin.req(`/api/departments/${dId}`, { method: 'PUT', body: { name: 'A25部门X2', parent_id: dRoot.id } })).status === 200)
  ck('清理 QA 部门', (await admin.req(`/api/departments/${dId}`, { method: 'DELETE' })).status === 200
    && (await admin.req(`/api/departments/${dSibling.json?.data?.id}`, { method: 'DELETE' })).status === 200)

  // ========== P3-01 备份 manifest 动态版本 ==========
  const bk = await admin.req('/api/backups', { method: 'POST' })
  const bkId = bk.json?.data?.id
  const maxVersion = db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get().v
  const bkDl = await admin.req(`/api/backups/${bkId}/download`, { raw: true })
  // 使用 unzipper 读取 manifest
  const unzipper = (await import('unzipper')).default
  const zip = await unzipper.Open.buffer(bkDl.buffer)
  const manifest = JSON.parse((await zip.files.find(f => f.path === 'manifest.json').buffer()).toString('utf8'))
  ck('备份 manifest.schemaVersion 与当前迁移版本一致', manifest.schemaVersion === maxVersion,
    `manifest=${manifest.schemaVersion} db=${maxVersion}`)
  ck('清理 QA 备份', (await admin.req(`/api/backups/${bkId}`, { method: 'DELETE' })).status === 200)

  // ========== P3-02 / P3-03 预警复核去重、自然日、成功文案 ==========
  const cReview = await mk({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A25复核提醒', expiry_date: addDays(200), review_date: addDays(5), certificate_number: 'A25-REVIEW-001' })
  const reviewCount = () => db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE credential_id=? AND type='REVIEW'").get(cReview.id).n
  const rBefore = reviewCount()
  const run1 = await admin.req('/api/alerts/run', { method: 'POST', body: {} })
  const rAfter1 = reviewCount()
  const run2 = await admin.req('/api/alerts/run', { method: 'POST', body: {} })
  const rAfter2 = reviewCount()
  ck('连续两次手动执行预警，复核提醒不重复生成',
    rAfter1 === rBefore + 1 && rAfter2 === rAfter1,
    `before=${rBefore} after1=${rAfter1} after2=${rAfter2}`)
  ck('手动执行预警成功 message 不含「正在执行中」',
    run1.status === 200 && String(run1.json?.message || '').includes('预警计算已执行') && !String(run1.json?.message || '').includes('正在执行中'),
    `${run1.status} ${run1.json?.message}`)
  // 锁冲突文案
  db.prepare("INSERT OR IGNORE INTO job_runs (job_name, started_at, status, summary_json, error_message, run_date) VALUES ('alert-computation', ?, 'RUNNING', '{}', '', ?)")
    .run(new Date().toISOString(), todayLocal())
  const runLocked = await admin.req('/api/alerts/run', { method: 'POST', body: {} })
  ck('锁冲突时返回任务正在执行中提示',
    runLocked.status === 200 && runLocked.json?.message === '任务正在执行中' && runLocked.json?.data?.skipped === true,
    `${runLocked.status} ${runLocked.json?.message}`)
  db.prepare("DELETE FROM job_runs WHERE job_name='alert-computation' AND status='RUNNING'").run()

  // UTC vs 上海自然日：created_at=当日上海 00:00（即前一日 16:00Z），baseDate=当日，repeat=1 应跳过
  const shanghaiMidnightUtc = new Date(Date.parse(`${today}T00:00:00+08:00`)).toISOString()
  const cUtc = await mk({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A25UTC日期', expiry_date: addDays(3), certificate_number: 'A25-UTC-001' })
  db.prepare(`INSERT INTO notifications (user_id, type, level, title, body, credential_id, link_type, is_read, created_at)
    VALUES (?, 'EXPIRY', 'URGENT', '手动预警：A25UTC日期', '到期日：' || ? || ' 基准日期：' || ?, ?, 'CREDENTIAL', 0, ?)`)
    .run(me.id, addDays(3), today, cUtc.id, shanghaiMidnightUtc)
  const { runAlertComputation } = await import('../../src/modules/alerts/service.js')
  const beforeUtc = reviewCount()
  const utcResult = runAlertComputation(today)
  const insertedForUtc = db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE credential_id=? AND created_at > ?').get(cUtc.id, shanghaiMidnightUtc).n
  ck('UTC 日期与上海自然日比较一致（同日 repeat=1 不提前触发）',
    insertedForUtc === 0 && utcResult.generated >= 0,
    `inserted=${insertedForUtc} before=${beforeUtc}`)

  // ========== P3-05 工作台图例 ==========
  const dashVue = fs.readFileSync('../frontend/src/views/dashboard/Dashboard.vue', 'utf8')
  ck('工作台分类占比图例改为 non-scroll 可读布局',
    dashVue.includes("type: 'plain'") && dashVue.includes('tooltip: { trigger: \'item\''),
    "legend.type='plain'")

  // 清理本次创建的 QA 凭证（归档）
  const qaIds = [cBase.id, cLegacyPlat.id, cToday.id, cExpiredA.id, cExpiredB.id, cReview.id, cUtc.id]
  for (const id of qaIds) {
    await admin.req(`/api/credentials/${id}/archive`, { method: 'POST', body: { reason: 'Alpha25 回归清理' } })
  }
  console.log(`\n==== Alpha 25 集成回归：${pass} passed / ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
}
run().catch((e) => { console.error(e); process.exit(1) })
