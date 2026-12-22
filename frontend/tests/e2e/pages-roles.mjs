// 浏览器端 E2E 功能测试：驱动系统 Chrome，逐页面/角色/交互验证原型
// 运行前置：先 npm run dev 启动服务；本机需 Chrome；测试依赖 playwright-core：
//   npm install --no-save playwright-core@1.49.1 && cd tests/e2e && node pages-roles.mjs
// 可用环境变量覆盖：CHROME_PATH、BASE_URL
import { chromium } from 'playwright-core'

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173'
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })

let pass = 0, fail = 0
const consoleErrors = []
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push('console: ' + m.text()) })
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message))
const ck = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('ok   ' + name + (detail ? ' → ' + detail : '')) }
  else { fail++; console.log('FAIL ' + name + (detail ? ' → ' + detail : '')) }
}

const S = (fn, arg) => page.evaluate(fn, arg)
// 读取 store 快照（当前用户/权限/可见数据）
const snap = () => S(() => {
  const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia
  const s = pinia._s.get('app')
  return {
    loggedIn: s.isLoggedIn,
    userId: s.currentUserId,
    account: s.currentUser ? s.currentUser.account : null,
    mustChange: s.currentUser ? s.currentUser.mustChangePassword : null,
    canViewSecret: s.canViewSecret,
    visibleCredentials: s.visibleCredentials.length,
    visibleTasks: s.visibleTasks.length,
    unread: s.unreadCount,
    menuPerms: s.currentRole ? s.currentRole.permissions.length : 0
  }
})
async function nav(hash) {
  await page.evaluate((h) => { location.hash = h }, hash)
  await page.waitForTimeout(400)
}
async function text(sel) { return (await page.locator(sel).first().textContent().catch(() => '')) || '' }
async function count(sel) { return page.locator(sel).count() }
// 通过 UI 切换演示账号（顶部下拉）
async function switchAccount(userId) {
  await S((id) => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia
    pinia._s.get('app').switchDemoAccount(id)
  }, userId)
  await page.waitForTimeout(250)
}
async function login(account, password) {
  await nav('#/login')
  await page.locator('.cm-login-card input').nth(0).fill(account)
  await page.locator('.cm-login-card input').nth(1).fill(password)
  await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
  await page.waitForTimeout(500)
}
async function logout() {
  await S(() => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia
    pinia._s.get('app').logout('')
  })
  await nav('#/login')
}

try {
  // ========== 阶段 1：登录页 ==========
  await page.goto(BASE + '/#/login', { waitUntil: 'networkidle' })
  ck('登录页标题', (await page.title()).includes('CertiMax'))
  ck('登录页 H1', (await text('.cm-login-card h1')) === '登录')
  ck('演示账号 4 行', (await count('.cm-login-demo tbody tr')) === 4)
  const loginBtns = await page.locator('.cm-login-card button').allTextContents()
  ck('登录页无注册/找回密码入口', !loginBtns.some((t) => /注册|找回/.test(t)), loginBtns.join('|'))
  const bodyTxt = await text('.cm-login-card')
  ck('登录页声明不提供注册/找回', bodyTxt.includes('不提供用户注册') && bodyTxt.includes('找回密码'))

  await login('zhou', 'wrongpwd')
  ck('错误密码被拒', (await text('.el-alert__title')).includes('账号或密码错误'))
  await login('gao', 'Certi@2026')
  ck('停用账号被拒', (await text('.el-alert__title')).includes('停用'))
  await login('xu', 'Certi@2026')
  ck('锁定账号被拒', (await text('.el-alert__title')).includes('锁定'))

  // ========== 阶段 2：zhou 登录（证书管理员，id=2）==========
  await login('zhou', 'Certi@2026')
  let sp = await snap()
  ck('zhou 登录进入工作台', page.url().includes('#/dashboard'))
  ck('zhou 账户正确', sp.account === 'zhou' && sp.loggedIn)
  ck('zhou 可见 38 条凭证', sp.visibleCredentials === 38, String(sp.visibleCredentials))
  ck('顶部显示当前用户周雅琴', (await text('.cm-user-chip')).includes('周雅琴'))
  const menuTexts = await page.locator('.cm-menu-wrap .el-menu-item').allTextContents()
  ck('zhou 菜单无系统管理', !menuTexts.some((t) => /系统管理/.test(t)), menuTexts.join('|'))
  ck('zhou 菜单含核心业务', ['工作台', '凭证台账', '续期任务', '通知中心', '导入导出'].every((t) => menuTexts.some((m) => m.includes(t))))

  // ========== 阶段 3：路由遍历（zhou 有权限）==========
  const zhouRoutes = [
    ['#/dashboard', '概览'], ['#/credentials', '凭证'], ['#/renewals', '续期'],
    ['#/notifications', '通知'], ['#/import-export', '导入']
  ]
  for (const [hash] of zhouRoutes) {
    const before = consoleErrors.length
    await nav(hash)
    const content = await text('.cm-content')
    ck(`路由 ${hash} 正常渲染`, content.length > 10 && !page.url().endsWith('forbidden'), `长度=${content.length}`)
    ck(`路由 ${hash} 无报错`, consoleErrors.length === before, consoleErrors.slice(before).join(' | '))
  }

  // ========== 阶段 4：工作台图表 ==========
  await nav('#/dashboard')
  await page.waitForTimeout(800)
  ck('工作台 ECharts 图表渲染', (await count('.cm-content canvas')) >= 2, `canvas=${await count('.cm-content canvas')}`)

  // ========== 阶段 5：数据范围差异（用 store 精确断言 + UI 渲染）==========
  await switchAccount(4) // chen 部门负责人
  sp = await snap()
  ck('chen 账户正确', sp.account === 'chen', sp.account)
  ck('chen 可见 13 条凭证', sp.visibleCredentials === 13, String(sp.visibleCredentials))
  ck('chen 有敏感信息授权', sp.canViewSecret === true)
  await nav('#/credentials')
  ck('chen 台账页正常渲染', (await text('.cm-content')).length > 100)

  await switchAccount(7) // wang 普通员工
  sp = await snap()
  ck('wang 账户正确', sp.account === 'wang', sp.account)
  ck('wang 可见 5 条凭证', sp.visibleCredentials === 5, String(sp.visibleCredentials))
  ck('wang 无敏感信息授权', sp.canViewSecret === false)
  await nav('#/credentials')
  ck('wang 台账页正常渲染', (await text('.cm-content')).length > 100)
  const canCreateWang = await page.locator('.cm-content button').filter({ hasText: '新建' }).count()
  ck('wang 无新建凭证按钮', canCreateWang === 0)

  // ========== 阶段 6：敏感信息保险库（wang 无权限，viewSecret 抛错）==========
  const st = await S(() => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia
    const s = pinia._s.get('app')
    let denied = false, msg = ''
    try { s.viewSecret(401, 'PLATFORM_PASSWORD', 'Certi@2026') } catch (e) { denied = /授权|权限/.test(e.message); msg = e.message }
    return { denied, msg }
  })
  ck('wang 敏感信息查看被拒', st.denied, st.msg)

  // ========== 阶段 7：admin 首次登录强制改密（UI 完整流程）==========
  await logout()
  await login('admin', 'Admin@2026!')
  ck('admin 首次登录跳改密页', page.url().includes('change-password'), page.url().split('#')[1])
  sp = await snap()
  ck('admin 处于强制改密状态', sp.loggedIn && sp.mustChange === true)
  ck('改密页有确认按钮', (await count('button')) >= 2)
  // 用 placeholder 精确定位改密页三个密码框
  await page.locator('input[placeholder="请输入当前密码"]').fill('Admin@2026!')
  await page.locator('input[placeholder="请输入新密码"]').fill('Xw7#Kp2!mQz')
  await page.locator('input[placeholder="请再次输入新密码"]').fill('Xw7#Kp2!mQz')
  await page.locator('button').filter({ hasText: '确认修改并重新登录' }).click()
  await page.waitForTimeout(700)
  ck('改密后回到登录页', page.url().includes('#/login'), page.url().split('#')[1])
  await login('admin', 'Xw7#Kp2!mQz')
  sp = await snap()
  ck('admin 新密码登录成功', sp.account === 'admin' && !sp.mustChange && page.url().includes('#/dashboard'))

  // ========== 阶段 8：系统管理 8 个子页面（admin）==========
  const adminRoutes = [
    ['#/system/users', '用户'], ['#/system/departments', '部门'], ['#/system/roles', '角色'],
    ['#/system/alert-rules', '预警'], ['#/system/secret-grants', '敏感'], ['#/system/audit-logs', '审计'],
    ['#/system/backups', '备份'], ['#/system/configs', '系统']
  ]
  for (const [hash] of adminRoutes) {
    const before = consoleErrors.length
    await nav(hash)
    const content = await text('.cm-content')
    ck(`路由 ${hash} 正常渲染`, content.length > 20 && !page.url().includes('forbidden'), `长度=${content.length}`)
    ck(`路由 ${hash} 无报错`, consoleErrors.length === before, consoleErrors.slice(before).join(' | '))
  }

  // ========== 阶段 9：预警计算交互 ==========
  await nav('#/system/alert-rules')
  const beforeAlert = consoleErrors.length
  const runJobBtn = page.locator('button').filter({ hasText: '立即执行预警计算' })
  if (await runJobBtn.count()) {
    await runJobBtn.click()
    await page.waitForTimeout(400)
    const jobDialog = await text('.el-dialog')
    ck('预警计算执行并弹结果', /扫描|生成|跳过/.test(jobDialog), jobDialog.slice(0, 80))
  } else ck('预警计算按钮存在', false)
  ck('预警计算无报错', consoleErrors.length === beforeAlert, consoleErrors.slice(beforeAlert).join(' | '))

  // ========== 阶段 10：角色权限配置 - 系统管理员锁定 ==========
  await nav('#/system/roles')
  const roleTxt = await text('.cm-content')
  ck('角色权限页含权限矩阵/数据范围', /数据范围|权限/.test(roleTxt))

  // ========== 阶段 11：导入导出交互（zhou）==========
  await switchAccount(2)
  await nav('#/import-export')
  const beforeImp = consoleErrors.length
  const sampleBtn = page.locator('button').filter({ hasText: '生成示例数据' })
  if (await sampleBtn.count()) {
    await sampleBtn.click()
    await page.waitForTimeout(700)
    const report = await text('.cm-content')
    ck('生成示例数据并出校验报告', /校验|错误|成功|通过|导入/.test(report))
  } else ck('示例数据按钮存在', false)
  ck('导入导出无报错', consoleErrors.length === beforeImp, consoleErrors.slice(beforeImp).join(' | '))

  // ========== 阶段 12：通知中心 ==========
  await nav('#/notifications')
  const beforeNotif = consoleErrors.length
  ck('通知中心正常渲染', (await text('.cm-content')).length > 20)
  ck('通知中心无报错', consoleErrors.length === beforeNotif, consoleErrors.slice(beforeNotif).join(' | '))

  // ========== 阶段 13：续期任务页 ==========
  await nav('#/renewals')
  const beforeRen = consoleErrors.length
  ck('续期任务页正常渲染', (await text('.cm-content')).length > 20)
  ck('续期任务页无报错', consoleErrors.length === beforeRen, consoleErrors.slice(beforeRen).join(' | '))

  // ========== 阶段 14：凭证详情多标签 ==========
  await nav('#/credentials/401')
  const beforeDetail = consoleErrors.length
  const detailTxt = await text('.cm-content')
  ck('凭证详情正常渲染', detailTxt.length > 30 && /基本信息/.test(detailTxt))
  ck('凭证详情无报错', consoleErrors.length === beforeDetail, consoleErrors.slice(beforeDetail).join(' | '))

  // ========== 阶段 15：会话过期 ==========
  await S(() => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia
    pinia._s.get('app').simulateSessionExpired()
  })
  await nav('#/dashboard')
  await page.waitForTimeout(300)
  ck('会话过期跳登录页', page.url().includes('#/login'))

  // ========== 阶段 16：全局控制台错误汇总 ==========
  ck('全流程无控制台错误', consoleErrors.length === 0, consoleErrors.slice(0, 8).join(' | '))

} catch (e) {
  fail++
  console.log('FAIL 脚本异常 → ' + e.stack)
} finally {
  console.log(`\n==== E2E 结果：${pass} passed, ${fail} failed ====`)
  await browser.close()
  process.exit(fail ? 1 : 0)
}
