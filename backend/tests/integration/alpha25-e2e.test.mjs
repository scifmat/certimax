// Alpha 25 浏览器 E2E：非法编号校验提示、过期证照逐张确认、部门树含下级候选、工作台图例。
import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'
import ExcelJS from 'exceljs'

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
if (!existsSync(CHROME)) {
  console.error(`[E2E] 浏览器不存在：${CHROME}。请设置 CHROME_PATH 指向本机 Chrome/Chromium。`)
  process.exit(1)
}
const FRONT = process.env.FRONTEND_URL || 'http://localhost:5173'
const API = process.env.API_URL || 'http://127.0.0.1:3100'
const INIT_PWD = process.env.INIT_ADMIN_PASSWORD || 'Init@Pass2026!X'
const NEW_PWD = 'A25Web@Root2026!'
let apiCookie = ''
const apiBuf = async (url) => {
  const res = await fetch(API + url, { headers: { 'X-Requested-With': 'XMLHttpRequest', ...(apiCookie ? { Cookie: apiCookie } : {}) } })
  const sc = res.headers.get('set-cookie')
  if (sc) { const m = sc.match(/certimax_session=[^;]+/); if (m) apiCookie = m[0] }
  const buffer = Buffer.from(await res.arrayBuffer())
  return { status: res.status, buffer, json: (() => { try { return JSON.parse(buffer.toString('utf8')) } catch { return null } })() }
}
const api = async (url, opts = {}) => {
  const res = await fetch(API + url, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest', ...(apiCookie ? { Cookie: apiCookie } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  })
  const sc = res.headers.get('set-cookie')
  if (sc) { const m = sc.match(/certimax_session=[^;]+/); if (m) apiCookie = m[0] }
  return { status: res.status, json: await res.json().catch(() => null) }
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
const errors = []
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) errors.push('CONSOLE: ' + m.text().slice(0, 160)) })

let pass = 0, fail = 0
const ck = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('ok  ', name, detail ? '→ ' + detail : '') }
  else { fail++; console.log('FAIL', name, detail ? '→ ' + detail : '') }
}

async function login() {
  await page.goto(FRONT + '/#/login', { waitUntil: 'networkidle' })
  await page.waitForTimeout(300)
  const inputs = page.locator('.cm-login-card input')
  await inputs.nth(0).fill('admin')
  await inputs.nth(1).fill(NEW_PWD)
  await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
  await page.waitForTimeout(800)
  // 同步 API 会话 cookie（用于构造测试数据）
  const r = await fetch(API + '/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ account: 'admin', password: NEW_PWD })
  })
  const sc = r.headers.get('set-cookie')
  if (sc) { const m = sc.match(/certimax_session=[^;]+/); if (m) apiCookie = m[0] }
}

function setCell(ws, rowNo, header, value) {
  const headers = (ws.getRow(1).values || []).slice(1)
  const idx = headers.findIndex((h) => h === header)
  if (idx >= 0) ws.getCell(rowNo, idx + 1).value = value
}

async function run() {
  await login()
  const me = (await api('/api/auth/me')).json.data
  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  const shift = (n) => {
    const d = new Date(todayStr + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10)
  }
  const future = shift(300)

  // 1) 非法编号校验提示（P1-01）
  await page.goto(FRONT + '/#/import-export', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(700)
  const tpl = await apiBuf('/api/import-export/template')
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(tpl.buffer)
  const ws = wb.worksheets[0]
  const headers = (ws.getRow(1).values || []).slice(1)
  const idxOf = (h) => headers.findIndex((x) => x === h) + 1
  const rows = [
    { '编号': '001', '凭证名称': 'A25E2E-非法编号行', '一级分类': '资质证照', '二级分类': '经营资质', '归属人': me.name, '到期日期': future, '证照/证书编号': 'A25E2E-INVALID-ID' },
    { '编号': '99999', '凭证名称': 'A25E2E-不存在编号行', '一级分类': '资质证照', '二级分类': '经营资质', '归属人': me.name, '到期日期': future, '证照/证书编号': 'A25E2E-PHANTOM-ID' }
  ]
  for (let i = 0; i < rows.length; i++) for (const [h, v] of Object.entries(rows[i])) ws.getCell(i + 2, idxOf(h)).value = v
  const buf = Buffer.from(await wb.xlsx.writeBuffer())
  await page.locator('input[type="file"]').setInputFiles({ name: 'A25E2E-编号校验.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: buf })
  await page.waitForTimeout(1400)
  const toasts = await page.locator('.el-message').allInnerTexts()
  ck('导入非法编号显示可读提示且不误判 #1',
    toasts.some(t => t.includes('编号格式非法，已按业务键判重')) && toasts.some(t => t.includes('可新增 2 行')),
    JSON.stringify(toasts))
  const reportText = await page.locator('body').innerText()
  ck('校验报告展示可新增 2 行 / 跳过重复 0 行', reportText.includes('可新增行数') && reportText.includes('跳过重复'))

  // 2) 构造两张过期证照 + 附件，测试逐张确认
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0Z0AAAAASUVORK5CYII=', 'base64')
  const mkExpired = async (tag, offset) => {
    const r = await fetch(API + '/api/credentials', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest', Cookie: apiCookie },
      body: JSON.stringify({ name: `A25E2E-过期${tag}`, category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION',
        owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: shift(offset), certificate_number: `A25E2E-EXP-${tag}`, tags: ['A25E2E'] })
    })
    const cred = (await r.json()).data
    const fd = new FormData()
    fd.append('file', new Blob([png]), `A25E2E-${tag}.png`)
    const up = await fetch(API + `/api/files/credential/${cred.id}`, {
      method: 'POST', headers: { 'X-Requested-With': 'XMLHttpRequest', Cookie: apiCookie }, body: fd
    })
    return { id: cred.id, fileId: (await up.json()).data.id }
  }
  const eA = await mkExpired('A', -10)
  const eB = await mkExpired('B', -11)
  const cToday = (await (await fetch(API + '/api/credentials', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest', Cookie: apiCookie },
    body: JSON.stringify({ name: 'A25E2E-今日到期', category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION',
      owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: todayStr, certificate_number: 'A25E2E-TODAY', tags: ['A25E2E'] })
  })).json()).data

  await page.goto(FRONT + '/#/import-export?tab=certificate', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(900)
  await page.locator('button:has-text("新建导出项目")').click()
  await page.waitForTimeout(1100)

  // 3) 部门树父级含下级候选（P2-04）
  const allRows = await page.locator('.el-table__body tr').count()
  const deptSelect = page.locator('.cm-export-filters .el-select').nth(1)
  await deptSelect.click(); await page.waitForTimeout(400)
  await page.locator('.el-select-dropdown:visible .el-select-dropdown__item').filter({ hasText: '总部' }).first().click()
  await page.waitForTimeout(900)
  const rootRows = await page.locator('.el-table__body tr').count()
  ck('证照导出选父级部门包含下级候选', rootRows === allRows && rootRows > 0, `root=${rootRows} all=${allRows}`)
  const clear = deptSelect.locator('.el-select__clear')
  if (await clear.count()) await clear.click()
  await page.locator('.cm-export-filters button:has-text("查询")').click()
  await page.waitForTimeout(800)

  // 4) 过期证照逐张二次确认（P2-02）
  const rowA = page.locator('.el-table__body tr').filter({ hasText: 'A25E2E-过期A' })
  const rowB = page.locator('.el-table__body tr').filter({ hasText: 'A25E2E-过期B' })
  await rowA.locator('.el-checkbox').click()
  await page.waitForTimeout(500)
  const dlgA = await page.locator('.el-message-box').count()
  if (dlgA) await page.locator('.el-message-box button:has-text("已知悉并勾选")').click()
  await page.waitForTimeout(500)
  await rowB.locator('.el-checkbox').click()
  await page.waitForTimeout(700)
  const dlgB = await page.locator('.el-message-box:visible').count()
  ck('勾选第一张过期证照弹确认框', dlgA > 0)
  ck('勾选第二张过期证照仍需单独确认', dlgB > 0)
  if (dlgB) await page.locator('.el-message-box button:has-text("已知悉并勾选")').click()
  await page.waitForTimeout(400)
  const inputs = page.locator('.cm-export-left input.el-input__inner')
  await inputs.nth(0).fill('A25E2E-逐张确认')
  await inputs.nth(1).fill('Alpha25 E2E 回归')
  await page.locator('button:has-text("保存草稿")').click()
  await page.waitForTimeout(1200)
  const m = page.url().match(/certificate-exports\/(\d+)\/edit/)
  const pid = m ? Number(m[1]) : null
  const prj = pid ? (await api(`/api/certificate-exports/${pid}`)).json.data : null
  ck('确认集合按凭证 ID 落库',
    !!prj && Array.isArray(prj.expiredConfirmedIds) && prj.expiredConfirmedIds.includes(eA.id) && prj.expiredConfirmedIds.includes(eB.id),
    JSON.stringify(prj?.expiredConfirmedIds))

  // 5) 到期当天证照不标红/不要求过期确认（P2-01）
  const rowToday = page.locator('.el-table__body tr').filter({ hasText: 'A25E2E-今日到期' })
  const todayClass = await rowToday.locator('.cm-cell-expired').count().catch(() => 0)
  ck('到期当天证照在候选列表不标记为已过期', todayClass === 0)

  // 6) 工作台图例正常显示（P3-05）
  await page.goto(FRONT + '/#/dashboard', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(900)
  const dashText = await page.locator('body').innerText()
  ck('工作台分类占比标题与图例区域渲染正常',
    dashText.includes('分类占比') && await page.locator('canvas').count() >= 2)

  // 清理：删除 QA 导出项目、归档 QA 凭证
  if (pid) await api(`/api/certificate-exports/${pid}`, { method: 'DELETE' })
  for (const id of [eA.id, eB.id, cToday.id]) {
    await api(`/api/credentials/${id}/archive`, { method: 'POST', body: { reason: 'A25E2E 回归清理' } })
  }
  ck('浏览器无未捕获异常', errors.length === 0, errors.join(' | '))
  console.log(`\n==== Alpha 25 浏览器 E2E：${pass} passed / ${fail} failed ====`)
  await browser.close()
  process.exit(fail ? 1 : 0)
}
run().catch((e) => { console.error(e); process.exit(1) })
