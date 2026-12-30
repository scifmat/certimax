// 前端联调 E2E：走真实后端，验证登录→强制改密→重新登录→工作台→菜单权限闭环。
import { chromium } from 'playwright-core'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { existsSync, readFileSync } from 'node:fs'
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const CANONICAL_VERSION = readFileSync(path.join(ROOT, 'VERSION'), 'utf-8').trim()
const [vCore, vPre] = CANONICAL_VERSION.split('-')
const vPreLabel = vPre ? vPre.split('.').map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join(' ') : ''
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
  ck('登录页标题', (await page.title()) === '登录 · CertiMax 企业凭证管理平台')
  // 品牌接口慢于路由初始化时不覆盖页面标题（CI 竞态回归）
  await page.route('**/api/branding', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600))
    await route.continue()
  })
  await page.reload({ waitUntil: 'networkidle' })
  const delayedTitle = await page.title()
  ck('品牌接口延迟时登录页标题不被覆盖', delayedTitle === '登录 · CertiMax 企业凭证管理平台', delayedTitle)
  await page.unroute('**/api/branding')
  const body = await txt('.cm-login-card')
  const btnTexts = await page.locator('.cm-login-card button').allTextContents()
  ck('无注册/找回入口按钮', !btnTexts.some((t) => /注册|找回/.test(t)), btnTexts.join('|'))
  ck('声明不提供注册/找回', body.includes('不提供用户注册') && body.includes('找回密码'))
  ck('首次使用说明存在', body.includes('首次使用') && body.includes('bootstrap'))

  // 1b. 登录页左侧品牌主视觉与版本、响应式
  ck('左侧三段结构', (await page.locator('.cm-login-top').count()) === 1
    && (await page.locator('.cm-login-pitch').count()) === 1
    && (await page.locator('.cm-login-foot').count()) === 1)
  ck('2×2 玻璃能力卡片', (await page.locator('.cm-login-feature').count()) === 4)
  ck('版本徽章读取单一来源', (await txt('.cm-login-version')).includes(`v${vCore}`) && (vPreLabel ? (await txt('.cm-login-version')).includes(vPreLabel) : true), await txt('.cm-login-version'))
  const versionRightAligned = await page.evaluate(() => {
    const top = document.querySelector('.cm-login-top').getBoundingClientRect()
    const badge = document.querySelector('.cm-login-version').getBoundingClientRect()
    return Math.abs(top.right - badge.right) <= 2
  })
  ck('登录页顶部版本徽章右对齐', versionRightAligned)
  ck('登录页无横向溢出', !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)))
  ck('无外部资源加载', (await page.evaluate(() => [...document.querySelectorAll('img[src],link[href]')]
    .filter((el) => /^https?:\/\//i.test(el.getAttribute('src') || el.getAttribute('href') || '')).length)) === 0)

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

  // 5b. 个人中心最近登录时间（Asia/Shanghai YYYY-MM-DD HH:mm）与刷新后持久性
  const openProfileLastLogin = async () => {
    await page.locator('.cm-user-chip').click()
    await page.getByText('个人中心').click()
    await page.waitForTimeout(300)
    return (await txt('.cm-kv')).replace(/\s+/g, ' ')
  }
  const profileText = await openProfileLastLogin()
  const lastMatch = /最近登录\s*(\d{4}-\d{2}-\d{2} \d{2}:\d{2})/.exec(profileText)
  ck('个人中心显示最近登录时间', !!lastMatch, lastMatch ? lastMatch[1] : profileText.slice(0, 140))
  await page.locator('.el-dialog__headerbtn').first().click()
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForTimeout(400)
  const profileText2 = await openProfileLastLogin()
  ck('刷新后个人中心仍显示最近登录', /最近登录\s*\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(profileText2))
  await page.locator('.el-dialog__headerbtn').first().click()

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
