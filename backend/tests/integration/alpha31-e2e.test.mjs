// Alpha 31 浏览器 E2E：部门筛选含下级提示、敏感变更历史、当天可选、饼图与 125% 断点、
// 审计 IP 列横向滚动、越权提示去重与正常接口 403 提示。
import { connectOrLaunchBrowser, createContext, gotoReady, settle, waitAppReady, loginViaApi } from '../helpers/e2e.mjs'
import { makeValidPdf } from '../helpers/pdf.mjs'

const FRONT = process.env.FRONTEND_URL || 'http://localhost:5173'
const API = process.env.API_URL || 'http://127.0.0.1:3100'
const PWD = process.env.ADMIN_PWD || 'A31Web@Root2026!'
const EMP_PWD = 'TplEmp@2026!X'

const browser = await connectOrLaunchBrowser()
let pass = 0, fail = 0
const ck = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('ok  ', name, detail ? '→ ' + detail : '') }
  else { fail++; console.log('FAIL', name, detail ? '→ ' + detail : '') }
}
let mainPage = null
const txt = async (loc, target = mainPage) =>
  (await (typeof loc === 'string' ? target.locator(loc) : loc).first().textContent().catch(() => '')) || ''

async function run() {
  const ctx = await createContext(browser, { viewport: { width: 1366, height: 768 } })
  const page = await ctx.newPage()
  mainPage = page
  const errors = []
  page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
  await gotoReady(page, FRONT + '/#/login')
  await loginViaApi(page, FRONT, 'admin', PWD)
  await gotoReady(page, FRONT + '/#/dashboard')

  const api = async (url, opts = {}) => page.evaluate(async ({ url, opts }) => {
    const res = await fetch(url, {
      method: opts.method || 'GET',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    })
    return { status: res.status, json: await res.json().catch(() => null) }
  }, { url, opts })
  const me = (await api('/api/auth/me')).json.data
  const rootDept = me.dept.id
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  const shift = (n) => {
    const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10)
  }
  const future = shift(300)

  // 构造子树部门与凭证
  const child = (await api('/api/departments', { method: 'POST', body: { name: 'QA31E2E子部门', parent_id: rootDept } })).json.data
  const mk = async (body) => (await api('/api/credentials', { method: 'POST', body: {
    owner_user_id: me.id, owner_dept_id: rootDept, expiry_date: future, ...body
  } })).json.data
  const cRoot = await mk({ name: 'QA31E2E总部资质', category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', certificate_number: 'QA31E2E-R' })
  const cChild = await mk({ name: 'QA31E2E子部门资质', owner_dept_id: child.id, category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', certificate_number: 'QA31E2E-C' })

  // ---------- QA30-01 筛选区「含下级」提示与结果 ----------
  await page.evaluate(() => { location.hash = '#/credentials' })
  await settle(page, 700)
  const header0 = await txt('.cm-content .cm-page-header')
  const totalAll = Number((header0.match(/共\s*(\d+)\s*条/) || [])[1] || 0)
  const deptWrap = page.locator('.cm-filter-card .cm-dept-tree-select').first()
  const placeholder = await deptWrap.locator('.el-select__placeholder').first().textContent().catch(() => '')
  await deptWrap.locator('.el-select__wrapper').click()
  await settle(page, 350)
  const popper = page.locator('.cm-dept-tree-popper:visible').last()
  const tip = await popper.evaluate((el) => getComputedStyle(el.querySelector('.el-select-dropdown__wrap'), '::before').content)
  ck('QA30-01 台账部门筛选提示与占位明确「含下级」',
    tip.includes('筛选含下级') && String(placeholder).includes('含下级'),
    `${tip} / ${placeholder}`)
  const rootNode = popper.locator('.el-select-dropdown__item').filter({ hasText: /^总部$/ }).first()
  await rootNode.click()
  await settle(page, 200)
  await page.locator('.cm-filter-card button').filter({ hasText: '查询' }).click()
  await settle(page, 600)
  const header1 = await txt('.cm-content .cm-page-header')
  const totalDept = Number((header1.match(/共\s*(\d+)\s*条/) || [])[1] || 0)
  ck('QA30-01 界面选总部返回含子部门全部凭证',
    totalAll >= 2 && totalDept === totalAll, `all=${totalAll} dept=${totalDept}`)
  await page.keyboard.press('Escape')
  // 工作台部门点击跳转带 deptId 时，列表筛选自动带出含下级语义
  await page.evaluate((id) => { location.hash = `#/credentials?deptId=${id}` }, rootDept)
  await settle(page, 700)
  await waitAppReady(page)
  const deptFilterText = await txt(page.locator('.cm-filter-card .el-form-item').filter({ hasText: '归属部门' }))
  ck('QA30-01 工作台部门跳转自动应用部门筛选（含下级）', deptFilterText.includes('总部'),
    `url=${page.url()} filter=${deptFilterText.slice(0, 80)} card=${(await txt('.cm-filter-card', mainPage)).slice(0, 80)}`)

  // ---------- QA30-02 敏感字段变更历史界面 ----------
  const plat = await mk({ name: 'QA31E2E敏感变更', category: 'PLATFORM', subcategory: 'BIZ_CLOUD',
    platform_name: 'QA31E2E平台', account_identifier: 'qa31e2e-old', account_type: '主账号',
    account_owner_user_id: me.id, permission_level: '高' })
  await api(`/api/credentials/${plat.id}`, { method: 'PUT', body: { account_identifier: 'qa31e2e-NEW-PLAIN' } })
  await page.evaluate((id) => { location.hash = `#/credentials/${id}` }, plat.id)
  await settle(page, 700)
  await page.locator('.el-tabs__item').filter({ hasText: '变更历史' }).click()
  await settle(page, 600)
  const logsText = await page.locator('.el-tabs__content .el-table:visible').first().innerText().catch(() => '')
  ck('QA30-02 变更历史可见敏感字段占位记录且无明文',
    logsText.includes('敏感信息-账号登录名') && logsText.includes('（已变更）') && !logsText.includes('qa31e2e-NEW-PLAIN'),
    logsText.slice(0, 160))

  // ---------- QA30-03 / 12 工作台饼图与双列断点 ----------
  await page.evaluate(() => { location.hash = '#/dashboard' })
  await settle(page, 800)
  const gridTwo1366 = await page.locator('.cm-dash-grid-wide').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)
  const overflow1366 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  ck('QA30-03/12 1366 下工作台双列且无横向溢出', gridTwo1366 === 2 && !overflow1366, `cols=${gridTwo1366} overflow=${overflow1366}`)
  await page.setViewportSize({ width: 1093, height: 768 })
  await settle(page, 400)
  const gridTwo125 = await page.locator('.cm-dash-grid-wide').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)
  const overflow125 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  ck('QA30-12 125% 等效宽度（1093）仍保持双列且无横向溢出', gridTwo125 === 2 && !overflow125, `cols=${gridTwo125} overflow=${overflow125}`)
  await page.setViewportSize({ width: 1366, height: 768 })
  await settle(page, 300)

  // ---------- QA30-04 续期申报新到期日=当天可选 ----------
  const tCred = await mk({ name: 'QA31E2E续期当天', category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', expiry_date: shift(-1) })
  const task = (await api('/api/renewals', { method: 'POST', body: { credentialId: tCred.id, assigneeUserId: me.id } })).json.data
  await api(`/api/renewals/${task.id}/start`, { method: 'POST' })
  const evStatus = await page.evaluate(async ({ taskId, buf }) => {
    const f = new FormData()
    f.append('file', new Blob([new Uint8Array(buf)], { type: 'application/pdf' }), 'QA31E2E-证据.pdf')
    const r = await fetch(`/api/renewals/${taskId}/files`, { method: 'POST', headers: { 'X-Requested-With': 'XMLHttpRequest' }, body: f })
    return r.status
  }, { taskId: task.id, buf: [...await makeValidPdf()] })
  ck('QA30-04 证据附件上传成功（真实 PDF）', evStatus === 200, `status=${evStatus}`)
  await page.evaluate((id) => { location.hash = `#/renewals?taskId=${id}` }, task.id)
  await settle(page, 800)
  const drawer = page.locator('.el-drawer:visible').last()
  const declForm = drawer.locator('.cm-decl-form')
  ck('QA30-04 任务详情抽屉显示申报表单', (await declForm.count()) > 0)
  await declForm.locator('.el-form-item').filter({ hasText: '新到期日' }).locator('.el-select__wrapper, .el-input__wrapper').first().click()
  await settle(page, 350)
  const todayCell = page.locator('.el-picker-panel:visible .el-date-table td.today').first()
  const todayDisabled = await todayCell.evaluate((el) => el.classList.contains('disabled')).catch(() => null)
  ck('QA30-04 新到期日日期选择器允许选中今天', todayDisabled === false, `todayDisabled=${todayDisabled}`)
  await page.keyboard.press('Escape')

  // ---------- QA30-11 审计日志 IP 列横向滚动 ----------
  await page.evaluate(() => { location.hash = '#/system/audit-logs' })
  await settle(page, 700)
  const wrap = page.locator('.cm-audit-table-wrap')
  const scrollInfo = await wrap.evaluate((el) => ({ overflowX: getComputedStyle(el).overflowX, sw: el.scrollWidth, cw: el.clientWidth }))
  await wrap.evaluate((el) => { el.scrollLeft = el.scrollWidth })
  await settle(page, 200)
  const ipHeaderVisible = await page.locator('.cm-audit-table-wrap th').filter({ hasText: /^IP$/ }).first().isVisible()
  ck('QA30-11 1366 下审计表格可横向滚动查看 IP 列',
    scrollInfo.overflowX === 'auto' && scrollInfo.sw > scrollInfo.cw && ipHeaderVisible,
    JSON.stringify(scrollInfo))
  ck('QA30 E2E 全程无页面运行时异常', errors.length === 0, errors.join(' | '))
  await ctx.close()

  // ---------- QA30-10 越权页不弹重复 toast，但接口 403 仍有提示 ----------
  const empCtx = await createContext(browser, { viewport: { width: 1366, height: 768 } })
  const empPage = await empCtx.newPage()
  await gotoReady(empPage, FRONT + '/#/login')
  await loginViaApi(empPage, FRONT, 'tpl_emp', EMP_PWD)
  await gotoReady(empPage, FRONT + '/#/dashboard')
  await empPage.evaluate(() => { location.hash = '#/system/users' })
  await settle(empPage, 700)
  await waitAppReady(empPage)
  const forbiddenText = await empPage.locator('body').innerText()
  const forbiddenToasts = await empPage.locator('.el-message').allInnerTexts()
  ck('QA30-10 普通员工直达系统页仅显示无权限页、无重复红色 toast',
    forbiddenText.includes('无权限访问该页面') && forbiddenToasts.length === 0,
    `url=${empPage.url()} body=${forbiddenText.slice(0, 120).replace(/\n/g, ' | ')} toasts=${JSON.stringify(forbiddenToasts)}`)
  // 模拟真实应用发起的接口返回 403，验证全局请求拦截器提示未被抑制
  await empPage.route('**/api/notifications/unread-count', (route) => route.fulfill({
    status: 403, contentType: 'application/json',
    body: JSON.stringify({ code: 'FORBIDDEN', message: '无权限：当前角色缺少该操作权限', data: null })
  }))
  await empPage.goto(FRONT + '/#/dashboard', { waitUntil: 'domcontentloaded' })
  await waitAppReady(empPage)
  await settle(empPage, 600)
  const apiToasts = await empPage.locator('.el-message').allInnerTexts()
  ck('QA30-10 正常接口 403 仍给出明确提示',
    apiToasts.some((t) => t.includes('无权限')), JSON.stringify(apiToasts))
  await empCtx.close()

  console.log(`\n==== Alpha 31 浏览器 E2E：${pass} passed / ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
}
run().catch((e) => { console.error(e); process.exit(1) })
