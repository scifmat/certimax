// 前端联调 E2E：走真实后端，验证登录→强制改密→重新登录→工作台→菜单权限闭环。
import { chromium } from 'playwright-core'

import { existsSync } from 'node:fs'
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
if (!existsSync(CHROME)) {
  console.error(`[E2E] 浏览器不存在：${CHROME}。请设置 CHROME_PATH 指向本机 Chrome/Chromium。`)
  process.exit(1)
}
const BASE = process.env.FRONTEND_URL || 'http://localhost:5173'
const INIT_PWD = process.env.INIT_ADMIN_PASSWORD || 'Init@Pass2026!X'
const NEW_PWD = 'NewP@ssw0rd2026'

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
const errors = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', (e) => errors.push(e.message))

let pass = 0, fail = 0
const ck = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('ok  ', name, detail ? '→ ' + detail : '') }
  else { fail++; console.log('FAIL', name, detail ? '→ ' + detail : '') }
}
const txt = async (sel) => (await page.locator(sel).first().textContent().catch(() => '')) || ''

try {
  await page.goto(BASE + '/#/login', { waitUntil: 'networkidle' })

  // 1. 登录页无演示账号表格、无注册入口
  ck('登录页标题', (await page.title()).includes('企业凭证台账管理系统'))
  const body = await txt('.cm-login-card')
  const btnTexts = await page.locator('.cm-login-card button').allTextContents()
  ck('无注册/找回入口按钮', !btnTexts.some((t) => /注册|找回/.test(t)), btnTexts.join('|'))
  ck('声明不提供注册/找回', body.includes('不提供用户注册') && body.includes('找回密码'))
  ck('首次使用说明存在', body.includes('首次使用') && body.includes('bootstrap'))

  // 2. 用初始密码登录 → 强制跳改密页
  const inputs = page.locator('.cm-login-card input')
  await inputs.nth(0).fill('admin')
  await inputs.nth(1).fill(INIT_PWD)
  await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
  await page.waitForTimeout(700)
  ck('初始密码登录后跳改密页', page.url().includes('change-password'), page.url().split('#')[1])

  // 3. 改密页完成改密
  const pwds = page.locator('input[type="password"]')
  await pwds.nth(0).fill(INIT_PWD)
  await pwds.nth(1).fill(NEW_PWD)
  await pwds.nth(2).fill(NEW_PWD)
  await page.locator('button').filter({ hasText: '确认修改并重新登录' }).click()
  await page.waitForTimeout(700)
  ck('改密后跳登录页', page.url().includes('#/login'), page.url().split('#')[1])

  // 4. 用新密码登录 → 进入工作台
  const inputs2 = page.locator('.cm-login-card input')
  await inputs2.nth(0).fill('admin')
  await inputs2.nth(1).fill(NEW_PWD)
  await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
  await page.waitForTimeout(900)
  ck('新密码登录进入工作台', page.url().includes('#/dashboard'), page.url().split('#')[1])

  // 5. 顶栏显示真实用户，侧边栏按权限显示菜单
  const chip = await txt('.cm-user-chip')
  ck('顶栏显示管理员', chip.includes('admin') || chip.includes('系统管理员'), chip)
  const menus = await page.locator('.cm-menu-wrap .el-menu-item').allTextContents()
  ck('系统管理员看到系统管理菜单', menus.some((m) => m.includes('系统管理')) || (await txt('.cm-menu-wrap')).includes('系统管理'))
  ck('工作台渲染', (await txt('.cm-content')).length > 50)

  // 6. 访问用户管理（真实后端接口）
  await page.evaluate(() => { location.hash = '#/system/users' })
  await page.waitForTimeout(600)
  const userPage = await txt('.cm-content')
  ck('用户管理页渲染', userPage.length > 30 && !page.url().includes('forbidden'), `len=${userPage.length}`)

  // 7. 无控制台错误
  ck('无控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '))

  console.log(`\n==== 前端联调 E2E：${pass} passed, ${fail} failed ====`)
} catch (e) {
  fail++
  console.log('FAIL 脚本异常 →', e.stack)
} finally {
  await browser.close()
  process.exit(fail ? 1 : 0)
}
