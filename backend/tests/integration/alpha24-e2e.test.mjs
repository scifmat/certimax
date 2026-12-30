// Alpha 24 浏览器 E2E：导入校验报告区分新增/跳过重复/错误，确认按钮禁用，
// 原样回导不新增，修改后新增成功，文件内重复拦截与批次统计展示。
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
const NEW_PWD = 'A24Web@Root2026!'
let apiCookie = ''
const apiBuf = async (url) => {
  const res = await fetch(API + url, { headers: { 'X-Requested-With': 'XMLHttpRequest', ...(apiCookie ? { Cookie: apiCookie } : {}) } })
  const sc = res.headers.get('set-cookie')
  if (sc) { const m = sc.match(/certimax_session=[^;]+/); if (m) apiCookie = m[0] }
  return { status: res.status, buffer: Buffer.from(await res.arrayBuffer()) }
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, acceptDownloads: true })
const errors = []
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) errors.push('CONSOLE: ' + m.text().slice(0, 160)) })

let pass = 0, fail = 0
const ck = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('ok  ', name, detail ? '→ ' + detail : '') }
  else { fail++; console.log('FAIL', name, detail ? '→ ' + detail : '') }
}
const txt = async (sel) => (await page.locator(sel).first().textContent().catch(() => '')) || ''
const api = async (url, opts = {}) => page.evaluate(async ({ url, opts }) => {
  const res = await fetch(url, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  })
  return { status: res.status, data: await res.json().catch(() => null) }
}, { url, opts })

async function login(account, password, newPwd = '') {
  await page.goto(FRONT + '/#/login', { waitUntil: 'networkidle' })
  await page.waitForTimeout(300)
  const inputs = page.locator('.cm-login-card input')
  await inputs.nth(0).fill(account)
  await inputs.nth(1).fill(password)
  await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
  await page.waitForTimeout(600)
  if (newPwd && page.url().includes('change-password')) {
    const pwds = page.locator('input[type="password"]')
    await pwds.nth(0).fill(password)
    await pwds.nth(1).fill(newPwd)
    await pwds.nth(2).fill(newPwd)
    await page.locator('button').filter({ hasText: '确认修改并重新登录' }).click()
    await page.waitForTimeout(600)
    await inputs.nth(0).fill(account)
    await inputs.nth(1).fill(newPwd)
    await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
    await page.waitForTimeout(600)
  }
}
function setCell(ws, rowNo, header, value) {
  const headers = (ws.getRow(1).values || []).slice(1)
  const idx = headers.findIndex((h) => h === header)
  if (idx >= 0) ws.getCell(rowNo, idx + 1).value = value
}
function getCell(ws, rowNo, header) {
  const headers = (ws.getRow(1).values || []).slice(1)
  const idx = headers.findIndex((h) => h === header)
  return idx >= 0 ? ws.getCell(rowNo, idx + 1).value : null
}
async function uploadViaUI(buffer, fileName) {
  await page.locator('input[type="file"]').setInputFiles({ name: fileName, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer })
  await page.waitForTimeout(900)
}
const stats = () => page.evaluate(() => {
  const cards = [...document.querySelectorAll('.cm-ie-stats .cm-stat')]
  return Object.fromEntries(cards.map((c) => [c.querySelector('.cm-stat-label')?.textContent?.trim() || '', c.querySelector('.cm-stat-value')?.textContent?.trim() || '']))
})

try {
  await login('admin', INIT_PWD, NEW_PWD)
  await login('admin', NEW_PWD)
  ck('管理员登录', page.url().includes('dashboard'))
  const me = (await api('/api/auth/me')).data.data
  const future = new Date(Date.now() + 400 * 86400000).toISOString().slice(0, 10)
  const created = (await api('/api/credentials', { method: 'POST', body: {
    category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A24E2E资质',
    owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: future, certificate_number: 'A24E2E-CERT-001'
  } })).data.data
  const created2 = (await api('/api/credentials', { method: 'POST', body: {
    category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A24E2E资质2',
    owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: future, certificate_number: 'A24E2E-CERT-002'
  } })).data.data
  ck('准备测试凭证（2 条）', !!created?.id && !!created2?.id)

  await page.goto(FRONT + '/#/import-export', { waitUntil: 'networkidle' })
  await page.waitForTimeout(600)
  const loginRes = await fetch(API + '/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ account: 'admin', password: NEW_PWD })
  })
  const loginCookie = loginRes.headers.get('set-cookie')?.match(/certimax_session=[^;]+/)?.[0]
  apiCookie = loginCookie || ''
  const tplRes = await apiBuf('/api/import-export/template')
  const tplWb = new ExcelJS.Workbook(); await tplWb.xlsx.load(tplRes.buffer)
  const headers = (tplWb.worksheets[0].getRow(1).values || []).slice(1)
  ck('模板含可选「编号」列', headers.includes('编号'))

  const expRes = await apiBuf('/api/import-export/export')
  const expBuf = expRes.buffer
  const expWb = new ExcelJS.Workbook(); await expWb.xlsx.load(expBuf)
  const beforeCount = (await api('/api/credentials?page=1&pageSize=1')).data.data.total

  // 1) 原样回导：全部跳过重复，确认按钮禁用
  await uploadViaUI(expBuf, '原样回导.xlsx')
  const s1 = await stats()
  const confirmDisabled = await page.locator('.cm-ie-confirm button').filter({ hasText: '确认导入' }).isDisabled()
  const detailText = await txt('.cm-ie-sub') + ' ' + await txt('.cm-export-left') + ' ' + await txt('.cm-ie-page')
  ck('原样回导报告：可新增 0、跳过重复=总行数、确认按钮禁用',
    s1['可新增行数'] === '0' && Number(s1['跳过重复']) > 0 && s1['错误行数'] === '0' && confirmDisabled,
    JSON.stringify(s1))
  ck('未导入明细显示「跳过重复」与「重复：已存在凭证 #」原因',
    detailText.includes('跳过重复') && detailText.includes('重复：已存在凭证 #'))
  const errBtn = page.locator('.cm-ie-block button').filter({ hasText: '下载错误明细' })
  ck('跳过重复时错误明细下载按钮可用', await errBtn.isEnabled())
  const [errDl] = await Promise.all([page.waitForEvent('download'), errBtn.click()])
  ck('错误明细下载成功', (await errDl.suggestedFilename()).includes('导入错误明细'))
  const afterValidate = (await api('/api/credentials?page=1&pageSize=1')).data.data.total
  ck('校验阶段不写库', afterValidate === beforeCount, `${beforeCount}->${afterValidate}`)

  // 2) 修改一行编号/名称/证照编号后导入：新增 1 条，其余跳过
  const ws2 = new ExcelJS.Workbook(); await ws2.xlsx.load(expBuf)
  const sheet2 = ws2.worksheets[0]
  let targetRow = -1
  for (let i = 2; i <= sheet2.rowCount; i++) {
    if (String(getCell(sheet2, i, '证照/证书编号')) === 'A24E2E-CERT-001') { targetRow = i; break }
  }
  ck('导出文件可定位目标行', targetRow > 0, `row=${targetRow}`)
  setCell(sheet2, targetRow, '编号', '')
  setCell(sheet2, targetRow, '证照/证书编号', 'A24E2E-CERT-NEW')
  setCell(sheet2, targetRow, '凭证名称', 'A24E2E改名新增')
  setCell(sheet2, targetRow, '到期日期', new Date(Date.now() + 600 * 86400000).toISOString().slice(0, 10))
  await uploadViaUI(Buffer.from(await ws2.xlsx.writeBuffer()), '部分修改.xlsx')
  const s2 = await stats()
  ck('修改后报告区分新增 1 / 跳过重复 / 错误 0',
    s2['可新增行数'] === '1' && Number(s2['跳过重复']) > 0 && s2['错误行数'] === '0', JSON.stringify(s2))
  await page.locator('.cm-ie-confirm button').filter({ hasText: '确认导入' }).click()
  await page.waitForTimeout(800)
  const doneText = await txt('.cm-ie-done')
  const afterConfirm = (await api('/api/credentials?page=1&pageSize=1')).data.data.total
  ck('确认导入只新增 1 条并展示统计',
    doneText.includes('已成功新增') && doneText.includes('跳过重复') && afterConfirm === beforeCount + 1,
    `${doneText.slice(0, 120)} total=${afterConfirm}`)
  const batchText = await txt('.cm-content')
  ck('批次历史展示新增/跳过重复/错误列',
    batchText.includes('跳过重复') && batchText.includes('错误') && batchText.includes('部分修改.xlsx'))

  // 3) 文件内复制同一行：报告显示文件内重复且确认禁用
  const ws3 = new ExcelJS.Workbook(); await ws3.xlsx.load(expBuf)
  const sheet3 = ws3.worksheets[0]
  for (let i = 2; i <= sheet3.rowCount; i++) setCell(sheet3, i, '编号', '')
  sheet3.addRow((sheet3.getRow(2).values || []).slice(1))
  await uploadViaUI(Buffer.from(await ws3.xlsx.writeBuffer()), '文件内重复.xlsx')
  const s3 = await stats()
  const text3 = await txt('.cm-ie-page')
  ck('文件内重复被识别并拦截（确认禁用）',
    Number(s3['跳过重复']) >= 1 && s3['可新增行数'] === '0'
    && text3.includes('文件内第') && await page.locator('.cm-ie-confirm button').filter({ hasText: '确认导入' }).isDisabled(),
    JSON.stringify(s3))

  // 4) 合法新文件 + 错误行：统计与错误明细下载
  const ws4 = new ExcelJS.Workbook()
  const s4 = ws4.addWorksheet('凭证导入')
  s4.columns = headers.map((h) => ({ header: h, key: h, width: 18 }))
  const rootName = (await api('/api/ref/departments/tree')).data.data[0].name
  const row4 = (name, certNo, extra = {}) => ({
    '凭证名称': name, '一级分类': '资质证照', '二级分类': '经营资质',
    '归属人': me.name, '归属部门': rootName,
    '到期日期': future, '长期有效': '否', '证照/证书编号': certNo, ...extra
  })
  s4.addRow(row4('A24E2E合法新增', 'A24E2E-NEW-001'))
  s4.addRow({ ...row4('A24E2E错误行', 'A24E2E-BAD-001'), '到期日期': 'bad-date' })
  await uploadViaUI(Buffer.from(await ws4.xlsx.writeBuffer()), '合法与错误.xlsx')
  const s4Stats = await stats()
  ck('合法新增与错误行统计准确', s4Stats['可新增行数'] === '1' && s4Stats['错误行数'] === '1' && s4Stats['跳过重复'] === '0', JSON.stringify(s4Stats))
  await page.locator('.cm-ie-confirm button').filter({ hasText: '确认导入' }).click()
  await page.waitForTimeout(800)
  ck('合法新文件确认导入成功', (await api('/api/credentials?page=1&pageSize=1')).data.data.total === beforeCount + 2)
  ck('全程无未捕获页面异常', errors.length === 0, errors.join(' | ').slice(0, 200))

  console.log(`\n==== Alpha 24 导入去重 E2E：${pass} passed / ${fail} failed ====`)
  await browser.close()
  process.exit(fail ? 1 : 0)
} catch (e) {
  console.error('E2E 异常：', e)
  console.log(`\n==== Alpha 24 导入去重 E2E：${pass} passed / ${fail} failed ====`)
  await browser.close()
  process.exit(1)
}
