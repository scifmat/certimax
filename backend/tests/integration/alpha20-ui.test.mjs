// Alpha 20 浏览器 E2E：头像首字母统一规则、系统管理二级菜单图标、顶栏全局搜索接入。
import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
if (!existsSync(CHROME)) {
  console.error(`[E2E] 浏览器不存在：${CHROME}。请设置 CHROME_PATH 指向本机 Chrome/Chromium。`)
  process.exit(1)
}
const FRONT = process.env.FRONTEND_URL || 'http://localhost:5173'
const INIT_PWD = process.env.INIT_ADMIN_PASSWORD || 'Init@Pass2026!X'
const NEW_PWD = 'A20Web@Root2026!'

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) errors.push('CONSOLE: ' + m.text().slice(0, 160)) })

let pass = 0, fail = 0
const ck = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('ok  ', name, detail ? '→ ' + detail : '') }
  else { fail++; console.log('FAIL', name, detail ? '→ ' + detail : '') }
}
const txt = async (sel) => (await page.locator(sel).first().textContent().catch(() => '')) || ''

async function login() {
  await page.goto(FRONT + '/#/login', { waitUntil: 'networkidle' })
  await page.waitForTimeout(400)
  const inputs = page.locator('.cm-login-card input')
  await inputs.nth(0).fill('admin')
  await inputs.nth(1).fill(INIT_PWD)
  await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
  await page.waitForTimeout(600)
  if (page.url().includes('change-password')) {
    const pwds = page.locator('input[type="password"]')
    await pwds.nth(0).fill(INIT_PWD)
    await pwds.nth(1).fill(NEW_PWD)
    await pwds.nth(2).fill(NEW_PWD)
    await page.locator('button').filter({ hasText: '确认修改并重新登录' }).click()
    await page.waitForTimeout(600)
  }
  await inputs.nth(0).fill('admin')
  await inputs.nth(1).fill(NEW_PWD)
  await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
  await page.waitForTimeout(600)
}

try {
  await login()
  ck('管理员登录进工作台', page.url().includes('dashboard'), page.url().split('#')[1])

  // ---------- 任务一：头像首字母 ----------
  const avatar = (await txt('.cm-avatar')).trim()
  ck('admin 顶栏头像显示大写 A', avatar === 'A', avatar)
  const initials = await page.evaluate(async () => {
    const m = await import('/src/utils/user-format.js')
    return {
      admin: m.avatarInitial('admin', 'admin'),
      alice: m.avatarInitial('alice', 'alice'),
      zh: m.avatarInitial('张三', 'zhangsan'),
      digit: m.avatarInitial('123', '123'),
      symbol: m.avatarInitial('@bot', '@bot'),
      fallbackAccount: m.avatarInitial('', 'bob'),
      empty: m.avatarInitial('', ''),
      emoji: m.avatarInitial('🙂测试', 'emoji')
    }
  })
  ck('头像首字母规则覆盖英文大写/中文/数字/符号/账号兜底/全空兜底',
    initials.admin === 'A' && initials.alice === 'A' && initials.zh === '张'
    && initials.digit === '1' && initials.symbol === '@' && initials.fallbackAccount === 'B'
    && initials.empty === '?' && initials.emoji === '🙂',
    JSON.stringify(initials))

  // ---------- 任务二：系统管理二级菜单图标 ----------
  const subMenu = page.locator('.el-sub-menu').filter({ hasText: '系统管理' }).first()
  await subMenu.locator('.el-sub-menu__title').click()
  await page.waitForTimeout(300)
  const expectedMenus = ['系统用户管理', '部门信息配置', '角色权限配置', '预警规则配置', '敏感信息授权', '审计日志查看', '数据备份管理', '系统基础配置']
  const subItems = subMenu.locator('.el-menu-item:visible')
  const menuTextNow = await txt('.cm-menu-wrap')
  ck('系统管理 8 个二级菜单名称与数量不变',
    (await subItems.count()) === 8 && expectedMenus.every((n) => menuTextNow.includes(n)))
  const iconCheck = await subItems.evaluateAll((els) => els.map((el) => ({
    label: el.textContent.trim(),
    hasIcon: !!el.querySelector('.el-icon svg'),
    iconBeforeText: (() => {
      const icon = el.querySelector('.el-icon')
      const span = el.querySelector('span')
      return !!icon && !!span && (icon.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    })(),
    clipped: el.scrollWidth > el.clientWidth + 1
  })))
  ck('8 个二级菜单均有适配图标、位于文字左侧且无换行/截断',
    iconCheck.length === 8 && iconCheck.every((x) => x.hasIcon && x.iconBeforeText && !x.clipped),
    JSON.stringify(iconCheck.map((x) => ({ label: x.label, hasIcon: x.hasIcon, clipped: x.clipped }))))

  // 1366/1920 下菜单对齐稳定
  for (const [w, h] of [[1366, 768], [1920, 1080]]) {
    await page.setViewportSize({ width: w, height: h })
    await page.waitForTimeout(250)
    const menuLayout = await subItems.evaluateAll((els) => els.map((el) => ({
      h: Math.round(el.getBoundingClientRect().height),
      x: Math.round(el.getBoundingClientRect().x),
      clipped: el.scrollWidth > el.clientWidth + 1
    })))
    ck(`${w}×${h} 二级菜单图标与文字对齐稳定、无截断`,
      menuLayout.length === 8 && new Set(menuLayout.map((x) => x.h)).size === 1
      && new Set(menuLayout.map((x) => x.x)).size === 1 && menuLayout.every((x) => !x.clipped),
      JSON.stringify(menuLayout.slice(0, 2)))
  }
  await page.setViewportSize({ width: 1600, height: 900 })

  // ---------- 任务三：顶栏全局搜索 ----------
  // 准备一条可检索凭证
  const me = await page.evaluate(async () => (await (await fetch('/api/auth/me')).json()).data)
  const future = new Date(Date.now() + 200 * 86400000).toISOString().slice(0, 10)
  const created = await page.evaluate(async ({ me, future }) => {
    const res = await fetch('/api/credentials', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION',
        name: 'A20GlobalSearch凭证', owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: future })
    })
    return { status: res.status, data: await res.json() }
  }, { me, future })
  ck('准备全局搜索测试凭证', created.status === 200, `id=${created.data?.data?.id}`)

  const searchInput = page.locator('.cm-search input')
  await searchInput.fill('A20GlobalSearch')
  await searchInput.press('Enter')
  await page.waitForTimeout(600)
  ck('Enter 搜索跳转到凭证台账并携带 keyword 且输入框回显',
    page.url().includes('#/credentials?keyword=A20GlobalSearch') && (await searchInput.inputValue()) === 'A20GlobalSearch',
    page.url().split('#')[1])
  const filteredText = await txt('.cm-content')
  ck('列表按关键字过滤命中目标凭证', filteredText.includes('A20GlobalSearch凭证') && !filteredText.includes('企业营业执照'),
    filteredText.slice(0, 120))

  // 点击搜索图标触发（先清空列表筛选但保留输入框）
  await page.goto(FRONT + '/#/dashboard', { waitUntil: 'networkidle' })
  await page.waitForTimeout(400)
  await searchInput.fill('A20GlobalSearch')
  await page.locator('.cm-search-icon').click()
  await page.waitForTimeout(600)
  ck('点击搜索图标同样跳转并过滤', page.url().includes('#/credentials?keyword=A20GlobalSearch') && (await txt('.cm-content')).includes('A20GlobalSearch凭证'))

  // 已在台账页：叠加分类筛选与关键字兼容
  await page.locator('.cm-filter-card .el-form-item').filter({ hasText: '一级分类' }).locator('.el-select').click()
  await page.waitForTimeout(180)
  await page.locator('.el-select-dropdown__item:visible').filter({ hasText: '资质证照' }).first().click()
  await page.waitForTimeout(150)
  await searchInput.fill('A20GlobalSearch')
  await searchInput.press('Enter')
  await page.waitForTimeout(500)
  ck('已选分类筛选与全局关键字兼容', (await txt('.cm-content')).includes('A20GlobalSearch凭证'), page.url().split('#')[1])

  // 清空关键字恢复
  await searchInput.fill('')
  await page.waitForTimeout(500)
  ck('清空关键字移除 URL 参数并恢复列表', !page.url().includes('keyword=') && (await txt('.cm-content')).includes('A20GlobalSearch凭证'))

  // 无结果提示
  await searchInput.fill('A20不存在的凭证XYZ')
  await searchInput.press('Enter')
  await page.waitForTimeout(500)
  ck('无结果时显示空态提示', (await txt('.cm-content')).includes('没有符合条件的凭证'))

  ck('无未捕获页面异常', errors.length === 0, errors.join(' | ').slice(0, 300))
  console.log(`\n==== Alpha 20 界面与交互 E2E：${pass} passed / ${fail} failed ====`)
  await browser.close()
  process.exit(fail ? 1 : 0)
} catch (e) {
  console.error('E2E 异常：', e)
  console.log(`\n==== Alpha 20 界面与交互 E2E：${pass} passed / ${fail} failed ====`)
  await browser.close()
  process.exit(1)
}
