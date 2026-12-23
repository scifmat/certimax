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

  // ---------- 部署版 UI 联动回归：用户下拉格式、子部门显示、部门树交互 ----------
  const dAdmin = await api('/departments', { method: 'POST', body: JSON.stringify({ name: '行政人事部', parent_id: me.dept.id, sort_order: 1 }) })
  await api('/departments', { method: 'POST', body: JSON.stringify({ name: '技术部', parent_id: me.dept.id, sort_order: 2 }) })
  await api('/departments', { method: 'POST', body: JSON.stringify({ name: '招聘组', parent_id: dAdmin.data.id, sort_order: 1 }) })
  const dEast = await api('/departments', { method: 'POST', body: JSON.stringify({ name: '华东分公司', parent_id: null, sort_order: 9 }) })
  await api('/departments', { method: 'POST', body: JSON.stringify({ name: '研发组', parent_id: dEast.data.id, sort_order: 1 }) })
  const subDeptId = dAdmin.data?.id
  await api('/users', { method: 'POST', body: JSON.stringify({
    login_account: 'uie2e', name: '赵六', password: 'Strong@Pass2026!',
    role_id: 4, dept_id: subDeptId, employee_no: 'E1001'
  }) })

  const field = (container, label) => container.locator('.el-form-item')
    .filter({ has: page.locator('.el-form-item__label', { hasText: new RegExp('^' + label + '$') }) }).first()
  const treeNode = (popper, name) => popper.locator('.el-tree-node__content')
    .filter({ has: page.locator('.el-select-dropdown__item', { hasText: new RegExp('^' + name + '$') }) }).first()

  // 用户管理：子部门列表显示、编辑回显、创建与筛选
  await goto('#/system/users'); await page.waitForTimeout(600)
  const zhaoRow = page.locator('.el-table__row').filter({ hasText: '赵六' }).first()
  ck('用户列表显示子部门名称', (await zhaoRow.textContent()).includes('行政人事部'), (await zhaoRow.textContent()).slice(0, 100))
  await zhaoRow.getByRole('button', { name: '编辑' }).click(); await page.waitForTimeout(400)
  let uiDlg = page.locator('.el-dialog:visible').last()
  const editDeptText = await field(uiDlg, '所属部门').textContent()
  ck('编辑用户弹窗回显子部门', (editDeptText || '').includes('行政人事部'), (editDeptText || '').slice(0, 80))
  await uiDlg.getByRole('button', { name: '取消' }).click(); await page.waitForTimeout(250)

  await page.getByRole('button', { name: '新建用户' }).click(); await page.waitForTimeout(350)
  uiDlg = page.locator('.el-dialog:visible').last()
  await uiDlg.locator('input').nth(0).fill('李七')
  await uiDlg.locator('input').nth(1).fill('uie2e2')
  await uiDlg.locator('input[type="password"]').first().fill('Strong@Pass2026!')
  await field(uiDlg, '角色').locator('.el-select').click()
  await page.waitForTimeout(200)
  await page.locator('.el-select-dropdown__item:visible').filter({ hasText: '普通员工' }).first().click()
  await field(uiDlg, '所属部门').locator('.el-select').click()
  await page.waitForTimeout(350)
  let popper = page.locator('.cm-dept-tree-popper:visible').last()
  await treeNode(popper, '技术部').locator('.el-select-dropdown__item').click()
  await page.waitForTimeout(250)
  await uiDlg.getByRole('button', { name: '创建' }).click(); await page.waitForTimeout(600)
  const liRow = page.locator('.el-table__row').filter({ hasText: '李七' }).first()
  ck('用户管理选择器可创建子部门用户', (await liRow.textContent()).includes('技术部'), (await liRow.textContent()).slice(0, 100))

  const filterDept = field(page.locator('.cm-filter-card'), '所属部门')
  await filterDept.locator('.el-select').click(); await page.waitForTimeout(350)
  popper = page.locator('.cm-dept-tree-popper:visible').last()
  await treeNode(popper, '行政人事部').locator('.el-select-dropdown__item').click()
  await page.waitForTimeout(350)
  const filteredRows = await page.locator('.el-table__row').allTextContents()
  ck('用户管理可按子部门筛选', filteredRows.length === 1 && filteredRows[0].includes('赵六'), `rows=${filteredRows.length}`)
  await page.locator('.cm-filter-card button').filter({ hasText: '重置' }).click(); await page.waitForTimeout(300)

  // 新建凭证：三类人员下拉统一格式 + 归属部门自动带出 + 部门树本级/手风琴/提示
  await goto('#/credentials'); await page.waitForTimeout(500)
  await page.getByRole('button', { name: /新建凭证/ }).click(); await page.waitForTimeout(800)
  const form = page.locator('.el-drawer:visible').last()
  const ownerField = field(form, '归属人')
  await ownerField.locator('.el-select').click(); await page.waitForTimeout(300)
  const ownerTexts = await page.locator('.el-select-dropdown__item:visible').allTextContents()
  ck('归属人下拉显示姓名（部门）', ownerTexts.some((t) => t.includes('赵六（行政人事部）')), ownerTexts.join(' | ').slice(0, 140))
  ck('归属人下拉无“· —”或空后缀', ownerTexts.every((t) => !/[·•]\s*[—一]/.test(t) && !/（\s*）/.test(t) && !/^\d+$/.test(t.trim())))
  await page.locator('.el-select-dropdown__item:visible').filter({ hasText: '赵六（行政人事部）' }).first().click()
  await page.waitForTimeout(300)
  const credDeptField = field(form, '归属部门')
  ck('选择归属人后归属部门自动带出子部门', (await credDeptField.textContent()).includes('行政人事部'), (await credDeptField.textContent()).slice(0, 90))
  const custField = field(form, '保管人')
  await custField.locator('.el-select').click(); await page.waitForTimeout(300)
  const custTexts = await page.locator('.el-select-dropdown__item:visible').allTextContents()
  ck('保管人下拉显示姓名（部门）且无异常后缀', custTexts.some((t) => t.includes('赵六（行政人事部）')) && custTexts.every((t) => !/[·•]\s*[—一]/.test(t) && !/（\s*）/.test(t)))
  await page.keyboard.press('Escape'); await page.waitForTimeout(200)
  await field(form, '一级分类').locator('.el-select').click()
  await page.waitForTimeout(200)
  await page.locator('.el-select-dropdown__item:visible').filter({ hasText: '平台账号凭据' }).first().click()
  await page.waitForTimeout(250)
  const accField = field(form, '账号责任人')
  await accField.locator('.el-select').click(); await page.waitForTimeout(300)
  const accTexts = await page.locator('.el-select-dropdown__item:visible').allTextContents()
  ck('账号责任人下拉显示姓名（部门）且无异常后缀', accTexts.some((t) => t.includes('赵六（行政人事部）')) && accTexts.every((t) => !/[·•]\s*[—一]/.test(t) && !/（\s*）/.test(t)))
  await page.keyboard.press('Escape'); await page.waitForTimeout(200)

  await page.keyboard.press('Escape'); await page.waitForTimeout(300)
  await form.locator('.el-drawer__title').click(); await page.waitForTimeout(200)
  for (let i = 0; i < 3 && !(await page.locator('.cm-dept-tree-popper:visible').count()); i++) {
    await credDeptField.locator('.el-select__wrapper').click(); await page.waitForTimeout(400)
  }
  popper = page.locator('.cm-dept-tree-popper:visible').last()
  const tipContent = await popper.evaluate((el) => getComputedStyle(el.querySelector('.el-select-dropdown__wrap'), '::before').content)
  ck('部门树下拉含本级/箭头提示', tipContent.includes('点击部门名称选择本级，点击箭头展开下级'), tipContent)
  ck('默认展开首个顶级部门', await treeNode(popper, '行政人事部').locator('.el-select-dropdown__item').isVisible())
  await treeNode(popper, '华东分公司').locator('.el-tree-node__expand-icon').click(); await page.waitForTimeout(350)
  ck('切换展开顶级时其余顶级自动折叠', !(await treeNode(popper, '行政人事部').locator('.el-select-dropdown__item').isVisible()))
  await treeNode(popper, '华东分公司').locator('.el-tree-node__expand-icon').click(); await page.waitForTimeout(300)
  await treeNode(popper, '总部').locator('.el-tree-node__expand-icon').click(); await page.waitForTimeout(300)
  await treeNode(popper, '行政人事部').locator('.el-select-dropdown__item').click(); await page.waitForTimeout(300)
  ck('点击带子级部门名称可选中本级', (await credDeptField.textContent()).includes('行政人事部') && !(await credDeptField.textContent()).includes('招聘组'), (await credDeptField.textContent()).slice(0, 90))
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
  ck('部门树下拉无横向溢出', !overflow)
  await page.keyboard.press('Escape')
  await form.getByRole('button', { name: '取消' }).click(); await page.waitForTimeout(250)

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
