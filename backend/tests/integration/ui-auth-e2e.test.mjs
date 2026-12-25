// 部署版回归：DeptTreeSelect 宽度/标签、超管敏感查看决策、证书管理员菜单与 403 单次提示、同标签多账号切换。
import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
if (!existsSync(CHROME)) {
  console.error(`[E2E] 浏览器不存在：${CHROME}。请设置 CHROME_PATH 指向本机 Chrome/Chromium。`)
  process.exit(1)
}
const FRONT = process.env.FRONTEND_URL || 'http://localhost:5173'
const ADMIN_PWD = process.env.ADMIN_PWD || 'UiAuth@Root2026!'
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
const errors = []
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401') && !m.text().includes('422')) errors.push('CONSOLE: ' + m.text().slice(0, 160)) })
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))

let pass = 0, fail = 0
const ck = (n, c, d = '') => { if (c) { pass++; console.log('ok  ', n, d ? '→ ' + d : '') } else { fail++; console.log('FAIL', n, d ? '→ ' + d : '') } }
const txt = async (s) => (await page.locator(s).first().textContent().catch(() => '')) || ''
async function api(path, options = {}) {
  return page.evaluate(async ({ path, options }) => {
    const res = await fetch('/api' + path, { ...options, headers: { 'X-Requested-With': 'XMLHttpRequest', ...(options.body ? { 'Content-Type': 'application/json' } : {}) } })
    return { status: res.status, data: (await res.json().catch(() => null))?.data }
  }, { path, options })
}
async function goto(hash) { await page.evaluate((h) => { location.hash = h }, hash); await page.waitForTimeout(700) }
async function uiLogin(account, password) {
  const ins = page.locator('.cm-login-card input')
  await ins.nth(0).fill(account); await ins.nth(1).fill(password)
  await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
  await page.waitForTimeout(900)
}
async function uiLogout() {
  await page.locator('.cm-user-chip').first().click()
  await page.locator('.el-dropdown-menu__item').filter({ hasText: '退出登录' }).first().click()
  await page.waitForTimeout(700)
}
async function switchAccount(account, password) {
  await uiLogout()
  await uiLogin(account, password)
}
async function prepareUser(account, name, roleId, initPwd, nextPwd) {
  await api('/auth/login', { method: 'POST', body: JSON.stringify({ account: 'admin', password: ADMIN_PWD }) })
  await api('/users', { method: 'POST', body: JSON.stringify({ login_account: account, name, password: initPwd, role_id: roleId, dept_id: 1, employee_no: account }) })
  const login = await api('/auth/login', { method: 'POST', body: JSON.stringify({ account, password: initPwd }) })
  const setCookie = await page.evaluate(async () => document.cookie)
  void setCookie
  // 用 fetch 直接改密（服务端设置 Cookie 后同一浏览器上下文生效）
  const changed = await page.evaluate(async ({ initPwd, nextPwd }) => {
    const res = await fetch('/api/auth/change-password', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ oldPassword: initPwd, newPassword: nextPwd, confirmPassword: nextPwd })
    })
    return res.status
  }, { initPwd, nextPwd })
  ck(`准备账号 ${account}`, login.status === 200 && changed === 200, `login=${login.status} change=${changed}`)
}

try {
  await page.goto(FRONT + '/#/login', { waitUntil: 'networkidle' })
  await uiLogin('admin', ADMIN_PWD)
  ck('管理员登录', page.url().includes('dashboard'), page.url().split('#')[1])

  // ---------- 一、超管敏感信息查看决策 ----------
  const meAdmin = await api('/auth/me')
  ck('超管 /me canViewSecret=true', meAdmin.status === 200 && meAdmin.data?.canViewSecret === true)
  const cred = await api('/credentials', { method: 'POST', body: JSON.stringify({
    category: 'PLATFORM', subcategory: 'BIZ_CLOUD', name: 'UI回归平台账号',
    platform_name: 'UI测试平台', account_identifier: 'ui_test_account', account_type: '主账号',
    permission_level: '高', account_owner_user_id: meAdmin.data.id, is_long_term: true,
    owner_user_id: meAdmin.data.id, owner_dept_id: meAdmin.data.dept.id, tags: ['初始标签']
  }) })
  const credId = cred.data?.id
  ck('准备平台账号凭证', cred.status === 200 && !!credId, `id=${credId}`)
  await api('/vault/' + credId + '/platform_password', { method: 'PUT', body: JSON.stringify({ value: 'UiSecret@2026!' }) })
  await goto('#/credentials/' + credId)
  const vaultTag = page.locator('.el-tabs__item').filter({ hasText: '敏感信息' })
  if (await vaultTag.count()) { await vaultTag.click(); await page.waitForTimeout(400) }
  const detailText = await txt('.cm-content')
  ck('超管详情无“未获查看授权”', !detailText.includes('未获查看授权'))
  const viewBtn = page.locator('button').filter({ hasText: /^查看$/ }).first()
  if (await viewBtn.count()) {
    await viewBtn.click(); await page.waitForTimeout(300)
    await page.locator('.el-dialog:visible input[type="password"]').first().fill(ADMIN_PWD)
    await page.locator('.el-dialog:visible button').filter({ hasText: '确认查看' }).first().click()
    await page.waitForTimeout(500)
  }
  const plainView = await page.evaluate(async () => (await (await fetch('/api/audit?action=SECRET_VIEW&pageSize=5')).json()).data?.items || [])
  ck('超管查看明文写审计', plainView.some((a) => a.result === 'SUCCESS' && a.actor_account === 'admin'))

  // ---------- 二、DeptTreeSelect 宽度与标签输入 ----------
  await goto('#/credentials')
  await page.getByRole('button', { name: /新建凭证/ }).click(); await page.waitForTimeout(800)
  const form = page.locator('.el-drawer:visible').last()
  const field = (container, label) => container.locator('.el-form-item')
    .filter({ has: page.locator('.el-form-item__label', { hasText: new RegExp('^' + label + '$') }) }).first()
  const deptWidth = async () => page.evaluate(() => {
    const drawer = [...document.querySelectorAll('.el-drawer')].filter((e) => getComputedStyle(e).display !== 'none').pop()
    const sel = drawer?.querySelector('.cm-dept-tree-select')
    return sel ? Math.round(sel.getBoundingClientRect().width) : 0
  })
  ck('DeptTreeSelect 触发框撑满表单', (await deptWidth()) >= 400, `width=${await deptWidth()}`)
  const ownerField = field(form, '归属人')
  await ownerField.locator('.el-select').click(); await page.waitForTimeout(300)
  await page.locator('.el-select-dropdown__item:visible').first().click(); await page.waitForTimeout(300)
  const deptField = field(form, '归属部门')
  const deptText = (await deptField.textContent()) || ''
  ck('选中归属人后部门名可见且宽度不塌缩', deptText.includes('总部') && (await deptWidth()) >= 400, `${deptText.slice(0, 40)} width=${await deptWidth()}`)
  await deptField.locator('.el-select__wrapper').click(); await page.waitForTimeout(400)
  const popper = page.locator('.cm-dept-tree-popper:visible').last()
  const tip = await popper.evaluate((el) => getComputedStyle(el.querySelector('.el-select-dropdown__wrap'), '::before').content)
  const popperW = await popper.evaluate((el) => Math.round(el.getBoundingClientRect().width))
  ck('部门树下拉提示与宽度正常', tip.includes('点击部门名称选择本级') && popperW >= 240 && popperW <= 460, `popperW=${popperW}`)
  await page.keyboard.press('Escape'); await page.waitForTimeout(250)

  const tagsField = field(form, '标签')
  await tagsField.locator('.el-select__wrapper').click(); await page.waitForTimeout(300)
  const tagsEmpty = await txt('.el-select-dropdown:visible .el-select-dropdown__empty')
  ck('标签空数据文案为创建提示', tagsEmpty.includes('输入内容后按回车创建新标签') || (await tagsField.textContent()).includes('输入后回车添加'), tagsEmpty)
  const committedTags = async () => (await tagsField.locator('.el-tag').allTextContents()).map((s) => s.trim())
  await tagsField.locator('input').first().fill('自动化新标签'); await page.waitForTimeout(250)
  const createOpt = page.locator('.el-select-dropdown__item:visible').filter({ hasText: /^自动化新标签$/ })
  if (await createOpt.count()) await createOpt.first().click(); else await tagsField.locator('input').first().press('Enter')
  await page.waitForTimeout(250)
  ck('标签输入回车可创建', (await committedTags()).includes('自动化新标签'), (await committedTags()).join(','))
  // 已有标签可选（来自现有凭证的「初始标签」）
  await tagsField.locator('.el-select__wrapper').click(); await page.waitForTimeout(250)
  const existingTag = page.locator('.el-select-dropdown__item:visible').filter({ hasText: /^初始标签$/ })
  if (await existingTag.count()) {
    await existingTag.first().click(); await page.waitForTimeout(250)
    ck('已有标签可选择', (await committedTags()).includes('初始标签'), (await committedTags()).join(','))
  } else ck('已有标签可选择', false)
  await tagsField.locator('input').first().fill('超长标签一二三四五六七八九十甲乙丙丁戊己庚辛'); await page.waitForTimeout(250)
  const longOpt = page.locator('.el-select-dropdown__item:visible').filter({ hasText: '超长标签一二三四五六七八九十甲乙丙丁戊己庚辛' })
  if (await longOpt.count()) await longOpt.first().click(); else await tagsField.locator('input').first().press('Enter')
  await page.waitForTimeout(250)
  const afterTags = await committedTags()
  ck('超长标签被拒绝且不影响已选', !afterTags.some((t) => t.length > 20) && afterTags.includes('自动化新标签') && afterTags.includes('初始标签')
    && (await page.locator('.el-message--warning').allTextContents()).some((t) => t.includes('单个标签不能超过 20 字符')), afterTags.join(','))
  await page.keyboard.press('Escape'); await page.waitForTimeout(250)
  await form.getByRole('button', { name: '取消' }).click(); await page.waitForTimeout(300)

  // ---------- 三、授权 CERT_ADMIN 后菜单/403 与敏感查看 ----------
  const roles = (await api('/roles')).data || []
  const certRole = roles.find((r) => r.code === 'CERT_ADMIN')
  await api('/secret-grants', { method: 'POST', body: JSON.stringify({ type: 'ROLE', targetId: certRole.id, grant: true, reason: 'UI回归授权' }) })
  const rolesAfter = (await api('/roles')).data || []
  const certAfter = rolesAfter.find((r) => r.code === 'CERT_ADMIN')
  ck('授权仅写入 secret:view', (certAfter.permissions || []).includes('secret:view') && !(certAfter.permissions || []).includes('secret:grant') && !(certAfter.permissions || []).includes('user:manage'))

  // 复现场景：角色权限配置不渲染空的「系统管理」分组，顶部提示给出正确入口引导
  await goto('#/system/roles')
  await page.locator('.role-item').filter({ hasText: '证书管理员' }).first().click()
  await page.waitForTimeout(400)
  const groupTitles = await page.locator('.perm-group-title').allTextContents()
  const selectableLabels = await page.locator('.perm-group .el-checkbox-group .el-checkbox').allTextContents()
  const alertText = await txt('.cm-card .el-alert')
  ck('角色权限配置不渲染空的系统管理分组', !groupTitles.includes('系统管理') && groupTitles.length > 0, groupTitles.join('|'))
  ck('系统管理权限不出现在可勾选项中', !selectableLabels.some((t) => /系统用户管理|部门信息配置|角色权限配置|预警规则配置|敏感信息查看授权管理|审计日志查看|数据备份管理|系统基础配置/.test(t)), `count=${selectableLabels.length}`)
  ck('顶部提示含敏感信息查看入口引导', alertText.includes('系统管理权限仅系统管理员可用') && alertText.includes('敏感信息授权'))
  const illegalSave = await api('/roles/' + certRole.id, { method: 'PUT', body: JSON.stringify({
    name: '证书管理员', description: '', data_scope: 'ALL', permissions: ['dashboard:view', 'secret:grant']
  }) })
  ck('接口拒绝把 secret:grant 分配给证书管理员', illegalSave.status === 422, `status=${illegalSave.status}`)

  await prepareUser('uicert', 'UI证书管理员', 2, 'Init@Cert2026!', 'Strong@Pass2026!')
  await prepareUser('uimgr', 'UI部门负责人', 3, 'Init@Mgr2026!', 'Strong@Pass2026!')
  await prepareUser('uiemp', 'UI普通员工', 4, 'Init@Emp2026!', 'Strong@Pass2026!')

  await switchAccount('uicert', 'Strong@Pass2026!')
  ck('切换至证书管理员', (await txt('.cm-user-chip')).includes('UI证书管理员'))
  const sideText = await txt('.cm-sidebar')
  ck('证书管理员无系统管理菜单', !sideText.includes('系统管理') && !sideText.includes('敏感信息授权'), sideText.slice(0, 120))
  await goto('#/system/secret-grants')
  ck('直访授权页被守卫拦截到无权限页', page.url().includes('forbidden'), page.url().split('#')[1])
  const forbiddenToasts = await page.locator('.el-message').filter({ hasText: '无权限：当前角色缺少该操作权限' }).count()
  ck('403 无权限提示只出现一次', forbiddenToasts <= 1, `toasts=${forbiddenToasts}`)
  await goto('#/credentials/' + credId)
  const certVaultTab = page.locator('.el-tabs__item').filter({ hasText: '敏感信息' })
  if (await certVaultTab.count()) { await certVaultTab.click(); await page.waitForTimeout(350) }
  ck('授权后证书管理员不显示“未获查看授权”', !(await txt('.cm-content')).includes('未获查看授权'))
  const certViewBtn = page.locator('button').filter({ hasText: /^查看$/ }).first()
  if (await certViewBtn.count()) {
    await certViewBtn.click(); await page.waitForTimeout(300)
    await page.locator('.el-dialog:visible input[type="password"]').first().fill('Strong@Pass2026!')
    await page.locator('.el-dialog:visible button').filter({ hasText: '确认查看' }).first().click()
    await page.waitForTimeout(500)
    ck('证书管理员授权后可查看明文', (await txt('.cm-content')).includes('UiSecret@2026!'))
  } else ck('证书管理员授权后可查看明文', false)

  // ---------- 四、同标签多轮账号切换（含三轮以上） ----------
  const checks = [
    ['uimgr', 'Strong@Pass2026!', 'UI部门负责人', false],
    ['uiemp', 'Strong@Pass2026!', 'UI普通员工', false],
    ['admin', ADMIN_PWD, '系统管理员', true]
  ]
  for (const [account, pwd, expectedName, hasSystem] of checks) {
    await switchAccount(account, pwd)
    const me = await api('/auth/me')
    const chip = await txt('.cm-user-chip')
    const sidebar = await txt('.cm-sidebar')
    ck(`切换 ${account} 身份与菜单一致`, chip.includes(expectedName) && me.data?.account === account && sidebar.includes('系统管理') === hasSystem, `chip=${chip.slice(0, 30)} sys=${sidebar.includes('系统管理')}`)
  }
  await goto('#/system/users')
  ck('切回超管可访问系统管理', !page.url().includes('forbidden') && (await txt('.cm-content')).includes('新建用户'))
  await goto('#/system/secret-grants')
  ck('切回超管可访问授权页', !page.url().includes('forbidden') && (await txt('.cm-content')).includes('角色授权'))

  // ---------- 五、响应式与控制台 ----------
  for (const [w, h, dsf] of [[1366, 768, 1], [1920, 1080, 1], [1366, 768, 1.25]]) {
    await page.setViewportSize({ width: w, height: h })
    await page.waitForTimeout(200)
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    ck(`视口 ${w}x${h}@${dsf} 无横向溢出`, !over)
  }
  ck('无控制台未捕获错误', errors.length === 0, errors.slice(0, 3).join(' | '))

  console.log(`\nUI 联动回归结果：${pass} passed / ${fail} failed`)
  if (fail) process.exitCode = 1
} catch (e) {
  fail++
  console.error('E2E 异常：', e.stack)
  console.error('DEBUG URL', page.url(), 'BODY', (await txt('body')).slice(0, 300), 'ERRORS', errors.slice(0, 5))
  console.log(`\nUI 联动回归结果：${pass} passed / ${fail} failed`)
  process.exitCode = 1
} finally {
  await browser.close()
}
