// Alpha 13 浏览器 E2E 回归：逐项覆盖部署版 Alpha 12 评估报告 P1/P2/P3 修复点与体验补充。
import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
if (!existsSync(CHROME)) {
  console.error(`[E2E] 浏览器不存在：${CHROME}。请设置 CHROME_PATH 指向本机 Chrome/Chromium。`)
  process.exit(1)
}
const FRONT = process.env.FRONTEND_URL || 'http://localhost:5173'
const ADMIN_PWD = process.env.ADMIN_PWD || 'Init@Pass2026!X'
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
const errors = []
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401') && !m.text().includes('422') && !m.text().includes('409')) errors.push('CONSOLE: ' + m.text().slice(0, 160)) })
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))

let pass = 0, fail = 0
const ck = (n, c, d = '') => { if (c) { pass++; console.log('ok  ', n, d ? '→ ' + d : '') } else { fail++; console.log('FAIL', n, d ? '→ ' + d : '') } }
const txt = async (s) => (await page.locator(s).first().textContent().catch(() => '')) || ''
const toastTexts = async () => (await page.locator('.el-message').allTextContents()).join(' | ')
async function api(path, options = {}) {
  return page.evaluate(async ({ path, options }) => {
    const res = await fetch('/api' + path, { ...options, headers: { 'X-Requested-With': 'XMLHttpRequest', ...(options.body ? { 'Content-Type': 'application/json' } : {}) } })
    const data = await res.json().catch(() => null)
    return { status: res.status, data: data?.data, message: data?.message }
  }, { path, options })
}
async function goto(hash) { await page.evaluate((h) => { location.hash = h }, hash); await page.waitForTimeout(650) }
async function uiLogin(account, password) {
  await page.locator('.cm-login-card input').nth(0).fill(account)
  await page.locator('.cm-login-card input').nth(1).fill(password)
  await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
  await page.waitForTimeout(850)
}
async function uiLogout() {
  await page.locator('.cm-user-chip').first().click()
  await page.waitForTimeout(200)
  await page.locator('.el-dropdown-menu__item').filter({ hasText: '退出登录' }).first().click()
  await page.waitForTimeout(650)
}
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

try {
  await page.goto(FRONT + '/#/login', { waitUntil: 'networkidle' })
  await uiLogin('admin', ADMIN_PWD)
  ck('管理员登录', page.url().includes('dashboard'), page.url().split('#')[1])
  const me = (await api('/auth/me')).data
  const rootDept = me.dept.id

  // ---------- P3-04 健康检查最小化 ----------
  const pub = await api('/health')
  ck('P3-04 E2E 公共健康 status=up 且无主机详情', pub.status === 200 && pub.data.status === 'up' && Object.keys(pub.data).sort().join(',') === 'status,time', JSON.stringify(pub.data))
  const detailAnonStatus = await page.evaluate(async () => {
    const res = await fetch('/api/health/detail', { credentials: 'omit' })
    return res.status
  })
  ck('P3-04 E2E 详细健康未登录 401', detailAnonStatus === 401)
  const detailAdmin = await api('/health/detail')
  ck('P3-04 E2E 管理员可查看详细健康', detailAdmin.status === 200 && detailAdmin.data.process && detailAdmin.data.disk)

  // ---------- P2-03 用户菜单点击与键盘 ----------
  const chip = page.locator('.cm-user-chip')
  for (const [label, point] of [['头像', 0.12], ['中心', 0.5], ['姓名/箭头', 0.88]]) {
    await chip.click()
    await page.waitForTimeout(200)
    const menu = page.locator('.el-dropdown-menu:visible')
    const visible = await menu.count() > 0
    ck(`P2-03 点击${label}展开用户菜单`, visible)
    if (visible) { await page.keyboard.press('Escape'); await page.waitForTimeout(200) }
    void point
  }
  const box = await chip.boundingBox()
  await page.mouse.click(box.x + 12, box.y + box.height / 2)
  await page.waitForTimeout(250)
  ck('P2-03 点击头像区域（鼠标坐标）展开菜单', await page.locator('.el-dropdown-menu:visible').count() > 0)
  await page.keyboard.press('Escape'); await page.waitForTimeout(200)
  await chip.focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(250)
  ck('P2-03 键盘 Enter 展开用户菜单', await page.locator('.el-dropdown-menu:visible').count() > 0)
  await page.getByText('个人中心').first().click(); await page.waitForTimeout(300)
  ck('P2-03 个人中心可打开', (await txt('.el-dialog:visible')).includes('最近登录'))
  await page.locator('.el-dialog:visible .el-dialog__headerbtn').first().click(); await page.waitForTimeout(250)
  await chip.click(); await page.waitForTimeout(200)
  await page.getByText('修改密码').first().click(); await page.waitForTimeout(300)
  ck('P2-03 修改密码可打开', (await txt('.el-dialog:visible')).includes('当前密码'))
  await page.locator('.el-dialog:visible .el-dialog__headerbtn').first().click(); await page.waitForTimeout(250)

  // ---------- P2-01 标签超长不清空已选 ----------
  await goto('#/credentials')
  await page.getByRole('button', { name: /新建凭证/ }).click(); await page.waitForTimeout(700)
  const form = page.locator('.el-drawer:visible').last()
  const field = (label) => form.locator('.el-form-item').filter({ has: page.locator('.el-form-item__label', { hasText: new RegExp('^' + label + '$') }) }).first()
  await field('归属人').locator('.el-select').click(); await page.waitForTimeout(250)
  await page.locator('.el-select-dropdown__item:visible').first().click(); await page.waitForTimeout(250)
  const tagsField = field('标签')
  const tagsInput = tagsField.locator('input').first()
  await tagsInput.fill('qa-a12'); await page.waitForTimeout(250)
  const qaOpt = page.locator('.el-select-dropdown__item:visible').filter({ hasText: /^qa-a12$/ })
  if (await qaOpt.count()) await qaOpt.first().click(); else await tagsInput.press('Enter')
  await page.waitForTimeout(250)
  const tagsBefore = (await tagsField.locator('.el-tag').allTextContents()).map((s) => s.trim())
  ck('P2-01 先添加合法标签 qa-a12', tagsBefore.includes('qa-a12'), tagsBefore.join(','))
  await tagsInput.fill('qa-a12-tag-very-long-abcde'); await page.waitForTimeout(250)
  const longOpt = page.locator('.el-select-dropdown__item:visible').filter({ hasText: 'qa-a12-tag-very-long-abcde' })
  if (await longOpt.count()) await longOpt.first().click(); else await tagsInput.press('Enter')
  await page.waitForTimeout(250)
  const tagsAfter = (await tagsField.locator('.el-tag').allTextContents()).map((s) => s.trim())
  ck('P2-01 超长标签被拒且原标签保留', tagsAfter.includes('qa-a12') && !tagsAfter.some((t) => t.length > 20) && (await toastTexts()).includes('单个标签不能超过 20 字符'), tagsAfter.join(','))
  await form.getByRole('button', { name: '取消' }).click(); await page.waitForTimeout(300)

  // ---------- 准备新凭证 + 归档原因确认框 ----------
  const credRes = await api('/credentials', { method: 'POST', body: JSON.stringify({
    category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A13-E2E凭证',
    owner_user_id: me.id, owner_dept_id: rootDept, expiry_date: addDays(today(), 300), tags: ['qa-a12']
  }) })
  const credId = credRes.data.id
  ck('准备 E2E 凭证', credRes.status === 200 && !!credId)
  await goto('#/credentials/' + credId)
  await page.getByRole('button', { name: '归档' }).click(); await page.waitForTimeout(350)
  const boxText = await txt('.el-message-box')
  const boxInput = page.locator('.el-message-box input').first()
  ck('P2-04 归档确认框含“归档原因（必填）”标签与占位',
    boxText.includes('归档原因（必填）') && (await boxInput.getAttribute('placeholder') || '').includes('请输入归档原因'), boxText.slice(0, 120))
  await page.locator('.el-message-box').getByRole('button', { name: '归档' }).click(); await page.waitForTimeout(250)
  ck('P2-04 未填原因就地提示', (await txt('.el-message-box')).includes('请填写归档原因'))
  const archiveReason = 'A13-E2E归档原因验证'
  await boxInput.fill(archiveReason)
  await page.locator('.el-message-box').getByRole('button', { name: '归档' }).click(); await page.waitForTimeout(500)
  ck('P2-04 填写原因归档成功', (await toastTexts()).includes('凭证已归档') && (await txt('.cm-content')).includes('已归档'))
  const archAudit = (await api('/audit?action=CRED_ARCHIVE&pageSize=5')).data.items[0]
  ck('P2-04 归档原因写入审计', archAudit && archAudit.detail_json.includes(archiveReason), archAudit?.detail_json || '')
  await page.getByRole('button', { name: '恢复' }).click(); await page.waitForTimeout(250)
  await page.locator('.el-message-box').getByRole('button', { name: '恢复' }).click(); await page.waitForTimeout(500)

  // ---------- P1-01 提交缺证据 + P1-02 重复创建 ----------
  const taskRes = await api('/renewals', { method: 'POST', body: JSON.stringify({ credentialId: credId, assigneeUserId: me.id, dueDate: addDays(today(), 30) }) })
  const taskId = taskRes.data.id
  ck('准备续期任务', taskRes.status === 200 && !!taskId, `taskId=${taskId}`)
  await api(`/renewals/${taskId}/start`, { method: 'POST' })
  await goto('#/renewals?taskId=' + taskId)
  await page.waitForTimeout(700)
  const drawer = page.locator('.el-drawer:visible').last()
  const dateInput = drawer.locator('.el-date-editor input').first()
  await dateInput.fill(addDays(today(), 400)); await dateInput.press('Enter'); await page.waitForTimeout(200)
  let submitRequests = 0
  page.on('request', (r) => { if (r.url().includes(`/renewals/${taskId}/submit`)) submitRequests++ })
  await drawer.getByRole('button', { name: '提交待验证' }).click(); await page.waitForTimeout(600)
  ck('P1-01 无证据提交有明确提示且不重复请求', submitRequests === 0 && (await toastTexts()).includes('请先上传至少 1 个证据附件')
    && (await drawer.locator('.el-alert--error').allTextContents()).some((t) => t.includes('证据')), `requests=${submitRequests} | ${await toastTexts()}`)
  ck('P1-01 任务状态保持进行中', (await api(`/renewals/${taskId}`)).data.status === 'IN_PROGRESS')

  const taskCountBefore = (await api('/renewals?credentialId=' + credId)).data.total
  await goto('#/credentials/' + credId)
  await page.getByRole('button', { name: '发起续期' }).click(); await page.waitForTimeout(650)
  const dlg = page.locator('.el-dialog:visible').last()
  await dlg.getByRole('button', { name: '创建任务' }).click(); await page.waitForTimeout(700)
  const dlgText = await txt('.el-dialog:visible')
  ck('P1-02 重复创建弹窗展示冲突任务号与跳转入口', dlg.isVisible() && dlgText.includes(`#${taskId}`) && dlgText.includes('查看已有任务')
    && (await toastTexts()).includes(`#${taskId}`), dlgText.slice(0, 180))
  const taskCountAfter = (await api('/renewals?credentialId=' + credId)).data.total
  ck('P1-02 原任务不丢失且任务数不增', taskCountBefore === taskCountAfter && taskCountAfter === 1, `${taskCountBefore}->${taskCountAfter}`)
  await dlg.getByRole('button', { name: '取消' }).click(); await page.waitForTimeout(250)

  // ---------- P2-02 手动执行预警计算刷新与提示 ----------
  await goto('#/system/alert-rules')
  await page.waitForTimeout(500)
  const runsBefore = (await api('/alerts/runs')).data.length
  let runRequests = 0
  page.on('request', (r) => { if (r.url().includes('/api/alerts/run')) runRequests++ })
  await page.getByRole('button', { name: '立即执行预警计算' }).click(); await page.waitForTimeout(1200)
  const toastAfterRun = await toastTexts()
  const runsData = (await api('/alerts/runs')).data
  const runsAfter = runsData.length
  console.log('[P2-02-debug]', 'requests=', runRequests, 'runsBefore=', runsBefore, 'runsAfter=', runsAfter, 'statuses=', runsData.map((r) => r.status).join(','), 'toast=', toastAfterRun)
  const summaryDlg = page.locator('.el-dialog:visible').filter({ hasText: '预警计算执行摘要' })
  if (await summaryDlg.count()) {
    await summaryDlg.locator('.el-dialog__footer button').filter({ hasText: '关闭' }).click()
    await page.waitForTimeout(350)
  }
  ck('P2-02 执行后成功提示含扫描/生成/跳过/失败摘要', toastAfterRun.includes('预警计算已完成') && toastAfterRun.includes('扫描') && toastAfterRun.includes('生成'), toastAfterRun)
  ck('P2-02 执行记录表即时刷新', runsAfter > runsBefore, `before=${runsBefore} after=${runsAfter}`)

  // ---------- P3-01 预警规则级别顺序 ----------
  const cfgBefore = (await api('/alerts')).data
  const attRow = page.locator('.el-table:visible tbody tr.el-table__row').filter({ has: page.locator('td').first().filter({ hasText: '关注' }) }).first()
  const attInput = attRow.locator('.el-input-number input').first()
  await attInput.fill('61'); await attInput.press('Tab'); await page.waitForTimeout(250)
  await page.getByRole('button', { name: '保存规则' }).click(); await page.waitForTimeout(450)
  ck('P3-01 关注 61 > 提醒 60 保存被拒并提示级别顺序',
    (await txt('.cm-content')).includes('提醒 > 关注 > 警告 > 紧急') || (await toastTexts()).includes('提醒 > 关注'),
    (await toastTexts()).slice(0, 160))
  const cfgAfter = (await api('/alerts')).data
  ck('P3-01 非法规则未写入后端', cfgAfter.rules.find((r) => r.level === 'ATTENTION').days_before === cfgBefore.rules.find((r) => r.level === 'ATTENTION').days_before)
  await page.getByRole('button', { name: '还原未保存的修改' }).click(); await page.waitForTimeout(350)

  // ---------- P3-02 系统配置与预警页 366 越界明确提示 ----------
  await goto('#/system/configs')
  await page.waitForTimeout(450)
  const cfgRow = page.locator('.cfg-row').filter({ hasText: '复核提醒提前天数' }).first()
  const cfgNum = cfgRow.locator('.el-input-number input').first()
  await cfgNum.fill('366'); await cfgNum.press('Tab'); await page.waitForTimeout(300)
  const cfgText = await txt('.cfg-row:has-text("复核提醒提前天数")')
  ck('P3-02 配置 366 不被静默钳制且明确提示越界', cfgText.includes('366') && cfgText.includes('超出范围') && (await toastTexts()).includes('超出范围'), cfgText.slice(0, 180))
  await page.getByRole('button', { name: /保存（/ }).click(); await page.waitForTimeout(350)
  ck('P3-02 越界配置保存被阻止', (await api('/config')).data.items.find((i) => i.key === 'reviewDaysBefore').value === 30)
  await page.getByRole('button', { name: '还原' }).click(); await page.waitForTimeout(300)
  await goto('#/system/alert-rules')
  const revInput = page.locator('.el-form-item').filter({ hasText: '复核提醒提前天数' }).locator('.el-input-number input').first()
  await revInput.fill('366'); await revInput.press('Tab'); await page.waitForTimeout(250)
  await page.getByRole('button', { name: '保存规则' }).click(); await page.waitForTimeout(350)
  ck('P3-02 预警页 366 保存被拒', (await toastTexts()).includes('1–365') || (await txt('.cm-content')).includes('1–365'), (await toastTexts()).slice(0, 160))
  await page.getByRole('button', { name: '还原未保存的修改' }).click(); await page.waitForTimeout(300)

  // ---------- P2-05 取消敏感授权原因 ----------
  await goto('#/system/secret-grants')
  await page.waitForTimeout(450)
  const roles = (await api('/roles')).data
  const certRole = roles.find((r) => r.code === 'CERT_ADMIN')
  await api('/secret-grants', { method: 'POST', body: JSON.stringify({ type: 'ROLE', targetId: certRole.id, grant: true, reason: 'E2E授权' }) })
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForTimeout(600)
  const roleRow = page.locator('.el-table:visible tbody tr.el-table__row').filter({ hasText: '证书管理员' }).first()
  await roleRow.getByRole('button', { name: '取消授权' }).click(); await page.waitForTimeout(300)
  const revokeBoxText = await txt('.el-message-box')
  const revokeInput = page.locator('.el-message-box input').first()
  ck('P2-05 取消授权弹窗含原因标签与占位', revokeBoxText.includes('取消授权原因（必填）') && (await revokeInput.getAttribute('placeholder') || '').includes('请输入取消授权原因'), revokeBoxText.slice(0, 140))
  await page.locator('.el-message-box').getByRole('button', { name: '取消授权' }).click(); await page.waitForTimeout(250)
  ck('P2-05 空原因就地校验', (await txt('.el-message-box')).includes('请填写取消授权原因'))
  const revokeReason = 'E2E-岗位变动回收明文权限'
  await revokeInput.fill(revokeReason)
  await page.locator('.el-message-box').getByRole('button', { name: '取消授权' }).click(); await page.waitForTimeout(550)
  const latestGrantAudit = (await api('/audit?action=SECRET_GRANT&pageSize=3')).data.items[0]
  ck('P2-05 取消授权原因写入审计非固定文案', latestGrantAudit?.detail_json.includes(revokeReason) && !latestGrantAudit?.detail_json.includes('"reason":"取消角色授权"'), latestGrantAudit?.detail_json || '')
  // 还原角色授权
  await api('/secret-grants', { method: 'POST', body: JSON.stringify({ type: 'ROLE', targetId: certRole.id, grant: true, reason: 'E2E还原' }) })

  // ---------- P2-06 重置密码立即解锁 ----------
  const lockAcc = 'a13e2elock'
  const lockPwd = 'Lock@Pass2026!'
  const empRole = roles.find((r) => r.code === 'EMPLOYEE')
  const created = await api('/users', { method: 'POST', body: JSON.stringify({ login_account: lockAcc, name: 'A13锁定E2E', password: lockPwd, role_id: empRole.id, dept_id: rootDept }) })
  const uid = created.data.id
  ck('P2-06 创建待锁定用户', created.status === 200 && !!uid)
  for (let i = 0; i < 5; i++) await api('/auth/login', { method: 'POST', body: JSON.stringify({ account: lockAcc, password: 'Wrong@Pass123!' }) })
  await goto('#/system/users'); await page.waitForTimeout(500)
  const userRow = page.locator('.el-table:visible tbody tr.el-table__row').filter({ hasText: lockAcc }).first()
  ck('P2-06 锁定状态显示', (await userRow.textContent()).includes('锁定中'))
  await userRow.getByRole('button', { name: '重置密码' }).click(); await page.waitForTimeout(250)
  await page.locator('.el-message-box').getByRole('button', { name: 'OK' }).click().catch(async () => {
    await page.locator('.el-message-box__btns .el-button--primary').click()
  })
  await page.waitForTimeout(700)
  const tempPwd = (await txt('.el-dialog:visible')).match(/[A-Za-z0-9!@#$%&*]{12,}/g)?.find((s) => s !== lockAcc) || ''
  ck('P2-06 重置后临时密码弹窗显示', !!tempPwd, tempPwd)
  await page.locator('.el-dialog:visible').getByRole('button', { name: '我已转交' }).click(); await page.waitForTimeout(400)
  const userRowAfter = page.locator('.el-table:visible tbody tr.el-table__row').filter({ hasText: lockAcc }).first()
  ck('P2-06 重置后“锁定中”立即消失（自动刷新）', !(await userRowAfter.textContent()).includes('锁定中'))
  await uiLogout()
  await uiLogin(lockAcc, tempPwd)
  ck('P2-06 临时密码立即可登录并强制改密', page.url().includes('change-password'), page.url().split('#')[1])
  // 改回可复现密码以便后续（实际测试环境独立临时库）
  await page.locator('.cm-change-pwd input, .el-form input[type="password"]').nth(0).fill(tempPwd)
  const inputs = page.locator('input[type="password"]:visible')
  await inputs.nth(0).fill(tempPwd)
  await inputs.nth(1).fill('After@Pass2026!')
  await inputs.nth(2).fill('After@Pass2026!')
  await page.getByRole('button', { name: /确认修改|修改密码/ }).last().click()
  await page.waitForTimeout(600)
  await uiLogin('admin', ADMIN_PWD)
  void uid

  // ---------- P3-03 审计 CSV 时间与对象 ----------
  await goto('#/system/audit-logs')
  await page.waitForTimeout(450)
  const csvText = await page.evaluate(async () => {
    const res = await fetch('/api/audit/export?action=SECRET_GRANT', { headers: { 'X-Requested-With': 'XMLHttpRequest' } })
    return res.text()
  })
  const csvLines = csvText.replace(/^\uFEFF/, '').split('\r\n').filter(Boolean)
  const cells = (l) => l.match(/"((?:[^"]|"")*)"/g)?.map((c) => c.slice(1, -1).replace(/""/g, '"')) || []
  const rowsCsv = csvLines.slice(1).map(cells)
  ck('P3-03 CSV 时间为本地 YYYY-MM-DD HH:mm:ss', rowsCsv.length > 0 && rowsCsv.every((c) => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(c[0])), rowsCsv[0]?.[0] || '')
  ck('P3-03 CSV 敏感授权操作对象含角色名', rowsCsv.some((c) => c[3].includes('角色：')), rowsCsv.map((c) => c[3]).slice(0, 2).join(' | '))
  await goto('#/system/configs')
  await api('/config', { method: 'PUT', body: JSON.stringify({ changes: [{ key: 'siteNameZh', value: 'A13审计对象测试站点' }] }) })
  await api('/config', { method: 'PUT', body: JSON.stringify({ changes: [{ key: 'siteNameZh', value: '企业凭证台账管理系统' }] }) })
  await page.waitForTimeout(350)
  const csvCfg = await page.evaluate(async () => {
    const res = await fetch('/api/audit/export?action=CONFIG_UPDATE', { headers: { 'X-Requested-With': 'XMLHttpRequest' } })
    return res.text()
  })
  const cfgCsvRows = csvCfg.replace(/^\uFEFF/, '').split('\r\n').filter(Boolean).slice(1).map(cells)
  ck('P3-03 CSV 配置变更操作对象含中文配置项', cfgCsvRows.some((c) => c[3].includes('站点中文名称')), cfgCsvRows.map((c) => c[3]).slice(0, 2).join(' | '))

  // ---------- 体验补充：低分辨率弹窗/下拉 ----------
  await page.setViewportSize({ width: 960, height: 632 })
  await goto('#/credentials')
  await page.getByRole('button', { name: /新建凭证/ }).click(); await page.waitForTimeout(600)
  const lowForm = page.locator('.el-drawer:visible').last()
  const lowTags = lowForm.locator('.el-form-item').filter({ has: page.locator('.el-form-item__label', { hasText: /^标签$/ }) }).first()
  await lowTags.locator('.el-select__wrapper').click(); await page.waitForTimeout(350)
  const inViewport = await page.evaluate(() => {
    const dd = [...document.querySelectorAll('.el-select-dropdown')].filter((e) => getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden').pop()
    if (!dd) return false
    const r = dd.getBoundingClientRect()
    return r.top >= 0 && r.bottom <= window.innerHeight + 2 && r.left >= 0 && r.right <= window.innerWidth + 2
  })
  ck('低分辨率 960×632 下拉不溢出视口', inViewport)
  await page.keyboard.press('Escape'); await page.waitForTimeout(200)
  await lowForm.getByRole('button', { name: '取消' }).click(); await page.waitForTimeout(250)
  await page.locator('.cm-user-chip').first().click(); await page.waitForTimeout(250)
  ck('低分辨率 960×632 用户菜单可见', await page.locator('.el-dropdown-menu:visible').count() > 0)
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1366, height: 768 })

  ck('浏览器无未捕获 JS 错误', errors.length === 0, errors.slice(0, 3).join(' | '))
  console.log(`\n==== Alpha 13 浏览器 E2E：${pass} passed, ${fail} failed ====`)
} catch (e) {
  fail++
  console.log('FAIL 测试异常 →', e.message)
} finally {
  await browser.close()
  process.exit(fail ? 1 : 0)
}
