// QA 报告前端回归：P0-01 引用下拉、P1-01 路由守卫、P2-02 选择器、P2-08 铃铛跳转、P2-11 演示入口、P3 占位。
import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
if (!existsSync(CHROME)) {
  console.error(`[E2E] 浏览器不存在：${CHROME}。请设置 CHROME_PATH 指向本机 Chrome/Chromium。`)
  process.exit(1)
}
const FRONT = process.env.FRONTEND_URL || 'http://localhost:5173'
const PWD = process.env.ADMIN_PWD || 'QaE2E@Root2026!'
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const errors = []
let page
async function makePage() {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } })
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
  p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) errors.push('CONSOLE: ' + m.text().slice(0, 160)) })
  await p.goto(FRONT + '/#/login', { waitUntil: 'networkidle' })
  return p
}
let pass = 0, fail = 0
const ck = (n, c, d = '') => { if (c) { pass++; console.log('ok  ', n, d ? '→ ' + d : '') } else { fail++; console.log('FAIL', n, d ? '→ ' + d : '') } }
const txt = async (s) => (await page.locator(s).first().textContent().catch(() => '')) || ''
async function goto(hash) { await page.evaluate((h) => { location.hash = h }, hash); await page.waitForTimeout(700) }
async function login(account, password) {
  const inputs = page.locator('.cm-login-card input')
  await inputs.nth(0).fill(account); await inputs.nth(1).fill(password)
  await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
  await page.waitForTimeout(900)
  if (page.url().includes('change-password')) {
    const np = password.replace('Pass', 'NewPass')
    const ins = page.locator('input')
    await ins.nth(0).fill(password); await ins.nth(1).fill(np); await ins.nth(2).fill(np)
    await page.locator('button').filter({ hasText: '确认修改' }).first().click().catch(async () => {
      await page.locator('button[type=primary]').first().click().catch(() => {})
    })
    await page.waitForTimeout(900)
    // 改密后会话失效，使用新密码重新登录
    await page.goto(FRONT + '/#/login', { waitUntil: 'networkidle' })
    const i2 = page.locator('.cm-login-card input')
    await i2.nth(0).fill(account); await i2.nth(1).fill(np)
    await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
    await page.waitForTimeout(900)
  }
}
async function api(path, options = {}) {
  return page.evaluate(async ({ path, options }) => {
    const res = await fetch('/api' + path, { ...options, headers: { 'X-Requested-With': 'XMLHttpRequest', ...(options.body ? { 'Content-Type': 'application/json' } : {}) } })
    return { status: res.status, data: (await res.json().catch(() => null))?.data }
  }, { path, options })
}

try {
  page = await makePage()
  await login('admin', PWD)
  ck('管理员登录', page.url().includes('dashboard'), page.url().split('#')[1])

  // 创建非管理员账号（接口直连）
  const me = await page.evaluate(async () => (await (await fetch('/api/auth/me')).json()).data)
  for (const [account, roleId, name, pwd] of [['qacert', 2, 'QA证书管理员', 'CertE2E@Pass2026!'], ['qamgr', 3, 'QA负责人', 'MgrE2E@Pass2026!']]) {
    await api('/users', { method: 'POST', body: JSON.stringify({ login_account: account, name, password: pwd, role_id: roleId, dept_id: me.dept.id, employee_no: account }) })
  }
  // P0-01 证书管理员凭证表单下拉（独立上下文，避免会话状态残留）
  page = await makePage()
  await login('qacert', 'CertE2E@Pass2026!')
  await goto('#/credentials')
  await page.getByRole('button', { name: /新建凭证/ }).click()
  await page.waitForTimeout(900)
  const dlg = page.locator('.el-drawer:visible').last()
  const formText = await dlg.textContent()
  ck('P0-01 证书管理员可打开凭证表单', formText.includes('凭证名称'), formText.slice(0, 60))
  await dlg.locator('.el-select').first().click(); await page.waitForTimeout(400)
  const ownerOpts = page.locator('.el-select-dropdown__item:visible')
  ck('P0-01 归属人下拉非空', (await ownerOpts.count()) > 0, `options=${await ownerOpts.count()}`)
  const optText = (await ownerOpts.first().textContent()) || ''
  ck('P0-01 下拉显示姓名而非数字ID', /[\u4e00-\u9fa5]/.test(optText), optText.slice(0, 40))
  await page.keyboard.press('Escape')
  await dlg.locator('button').filter({ hasText: '取消' }).first().click().catch(() => {})

  // P2-02 批量转移选择器
  await goto('#/credentials')
  await page.waitForTimeout(500)
  const cb = page.locator('.el-table__row .el-checkbox').first()
  if (await cb.count()) {
    await cb.click(); await page.waitForTimeout(200)
    await page.getByRole('button', { name: /批量操作/ }).click(); await page.waitForTimeout(200)
    const tItem = page.locator('.el-dropdown-menu__item').filter({ hasText: '批量转移责任人' })
    if (await tItem.count()) {
      await tItem.click(); await page.waitForTimeout(600)
      const tDlg = page.locator('.el-dialog:visible').last()
      const numberInputs = await tDlg.locator('.el-input-number').count()
      const selects = await tDlg.locator('.el-select').count()
      ck('P2-02 批量转移使用选择器而非裸ID', numberInputs === 0 && selects >= 3, `number=${numberInputs} select=${selects}`)
      await tDlg.locator('button').filter({ hasText: '取消' }).first().click().catch(() => {})
    }
  }

  // P2-11 用户菜单无演示入口
  const userMenu = page.locator('.cm-user-trigger, .el-dropdown').filter({ hasText: 'QA证书管理员' }).first()
  if (await userMenu.count()) {
    await userMenu.click(); await page.waitForTimeout(300)
    const menuText = await txt('.el-dropdown-menu')
    ck('P2-11 无模拟会话过期入口', !menuText.includes('模拟会话过期'), menuText.slice(0, 60))
    await page.keyboard.press('Escape')
  } else ck('P2-11 用户菜单可定位', false)

  // P1-01 部门负责人可进入导入导出且仅导出区可见
  page = await makePage()
  await login('qamgr', 'MgrE2E@Pass2026!')
  await goto('#/import-export')
  await page.waitForTimeout(700)
  const ieText = await txt('.cm-content')
  ck('P1-01 部门负责人进入导入导出页', !page.url().includes('forbidden'), page.url().split('#')[1])
  ck('P1-01 仅导出区可见', ieText.includes('导出') && !ieText.includes('模板导入'), ieText.slice(0, 70))

  // P2-08 铃铛任务通知跳任务详情（管理员）
  page = await makePage()
  await login('admin', PWD)
  await goto('#/renewals')
  const cred = await api('/credentials', { method: 'POST', body: JSON.stringify({
    category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'QA铃铛任务凭证',
    owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: '2028-01-01', tags: []
  }) })
  const tsk = await api('/renewals', { method: 'POST', body: JSON.stringify({ credentialId: cred.data.id, assigneeUserId: me.id }) })
  ck('准备续期任务通知', tsk.status === 200, `task=${tsk.data?.id}`)
  await page.waitForTimeout(600)
  const bell = page.locator('button[title="站内通知"]')
  if (await bell.count()) {
    await bell.click(); await page.waitForTimeout(400)
    const item = page.locator('.cm-notif-item').filter({ hasText: '续期任务' }).first()
    if (await item.count()) {
      await item.click(); await page.waitForTimeout(900)
      ck('P2-08 铃铛任务通知跳任务详情', page.url().includes('/renewals') && page.url().includes('taskId='), page.url().split('#')[1])
    } else ck('P2-08 铃铛存在续期通知', false)
  }

  // P3 阶段 6 占位页
  await goto('#/system/backups'); await page.waitForTimeout(500)
  ck('阶段6备份页接真实接口', (await txt('.cm-content')).includes('恢复请使用命令行脚本'))
  await goto('#/system/configs'); await page.waitForTimeout(500)
  ck('阶段6配置页接真实接口', (await txt('.cm-content')).includes('固定参数'))
  ck('无控制台错误', errors.length === 0, errors.slice(0, 2).join(' | '))

  console.log(`\nQA 前端回归结果：${pass} passed / ${fail} failed`)
  if (fail) process.exitCode = 1
} catch (e) {
  console.error('E2E 异常：', e.message)
  fail++
  console.log(`\nQA 前端回归结果：${pass} passed / ${fail} failed`)
  process.exitCode = 1
} finally { await browser.close() }
