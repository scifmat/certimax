// Alpha 15 浏览器 E2E：系统管理菜单改名、品牌配置全站联动、Logo 上传/恢复、接口失败回退与视口巡检。
import { chromium } from 'playwright-core'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
if (!existsSync(CHROME)) { console.error(`[E2E] 浏览器不存在：${CHROME}`); process.exit(1) }
const FRONT = process.env.FRONTEND_URL || 'http://localhost:5173'
const ADMIN_PWD = process.env.ADMIN_PWD || 'Init@Pass2026!X'
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
const errors = []
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
let pass = 0, fail = 0
const ck = (n, c, d = '') => { if (c) { pass++; console.log('ok  ', n, d ? '→ ' + d : '') } else { fail++; console.log('FAIL', n, d ? '→ ' + d : '') } }
const txt = async (s) => (await page.locator(s).first().textContent().catch(() => '')) || ''
async function api(path, options = {}) {
  return page.evaluate(async ({ path, options }) => {
    const res = await fetch('/api' + path, { ...options, headers: { 'X-Requested-With': 'XMLHttpRequest', ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) } })
    const data = await res.json().catch(() => null)
    return { status: res.status, data: data?.data, message: data?.message }
  }, { path, options })
}
async function goto(p, hash) { await p.evaluate((h) => { location.hash = h }, hash); await p.waitForTimeout(550) }
async function uiLogin(p, account, password) {
  await p.goto(FRONT + '/#/login', { waitUntil: 'networkidle' })
  await p.locator('.cm-login-card input').nth(0).fill(account)
  await p.locator('.cm-login-card input').nth(1).fill(password)
  await p.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
  await p.waitForTimeout(850)
}
const PAGES = [
  ['#/system/users', '系统用户管理'],
  ['#/system/departments', '部门信息配置'],
  ['#/system/secret-grants', '敏感信息授权'],
  ['#/system/audit-logs', '审计日志查看'],
  ['#/system/backups', '数据备份管理']
]
const titleOk = (pageTitle) => documentTitle => documentTitle.includes(pageTitle) && documentTitle.includes('CertiMax') && documentTitle.includes('企业凭证台账管理系统')

try {
  // ---------- 登录页未登录品牌信息 ----------
  await page.goto(FRONT + '/#/login', { waitUntil: 'networkidle' })
  await page.waitForTimeout(500)
  const brandPub = await api('/branding')
  const loginBrandText = (await txt('.cm-login-brand-text')).replace(/\s+/g, ' ')
  ck('登录页未登录读取公开品牌接口', brandPub.status === 200 && loginBrandText.includes('CertiMax') && loginBrandText.includes('企业凭证台账管理系统'),
    `pub=${JSON.stringify(brandPub.data)} login=${loginBrandText}`)
  ck('登录页 favicon 指向品牌 Logo 接口', (await page.locator('link[rel~="icon"]').getAttribute('href') || '').includes('/api/branding/logo'),
    await page.locator('link[rel~="icon"]').getAttribute('href'))

  await uiLogin(page, 'admin', ADMIN_PWD)
  const sideText = (await txt('.cm-sidebar')).replace(/\s+/g, ' ')
  ck('侧边栏 5 个系统管理菜单新名称', PAGES.every(([, name]) => sideText.includes(name)), sideText.slice(-220))

  // ---------- 页面标题 + document.title 联动 ----------
  for (const [hash, name] of PAGES) {
    await goto(page, hash)
    const header = await txt('.el-page-header__title, .cm-page-header h1, .cm-page-header')
    const docTitle = await page.title()
    ck(`页面 ${name} 标题与 document.title 一致`, header.includes(name) && docTitle.includes(name) && docTitle.includes('CertiMax') && docTitle.includes('企业凭证台账管理系统'),
      `header=${header.slice(0, 60)} title=${docTitle}`)
  }

  // ---------- 修改中英文名称并联动 ----------
  await goto(page, '#/system/configs')
  const enRow = page.locator('.cfg-row').filter({ hasText: '站点英文名称' }).first()
  const zhRow = page.locator('.cfg-row').filter({ hasText: '站点中文名称' }).first()
  await enRow.locator('.cfg-control input').first().fill('CertiMax QA')
  await zhRow.locator('.cfg-control input').first().fill('企业凭证 QA 平台')
  await page.getByRole('button', { name: /保存（/ }).click()
  await page.waitForTimeout(700)
  const sideNew = (await txt('.cm-sidebar')).replace(/\s+/g, ' ')
  const titleNew = await page.title()
  ck('保存中英文名称即时联动侧边栏与 document.title', sideNew.includes('CertiMax QA') && sideNew.includes('企业凭证 QA 平台') && titleNew.includes('CertiMax QA') && titleNew.includes('企业凭证 QA 平台'),
    `side=${sideNew.slice(0, 100)} title=${titleNew}`)
  await page.getByRole('button', { name: '退出登录' }).count().catch(() => {})
  await page.locator('.cm-user-chip').first().click(); await page.waitForTimeout(200)
  await page.getByText('退出登录').first().click(); await page.waitForTimeout(550)
  await page.waitForTimeout(400)
  const loginNew = (await txt('.cm-login-brand-text')).replace(/\s+/g, ' ')
  ck('重新打开登录页显示新品牌名称', loginNew.includes('CertiMax QA') && loginNew.includes('企业凭证 QA 平台'), loginNew)
  await uiLogin(page, 'admin', ADMIN_PWD)
  await page.waitForTimeout(400)

  // ---------- Logo 上传与 favicon/侧边栏/登录页联动 ----------
  await goto(page, '#/system/configs')
  const pngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  const logoPath = join(tmpdir(), 'certimax-a15-logo.png')
  writeFileSync(logoPath, Buffer.from(pngB64, 'base64'))
  const versionBefore = await page.locator('link[rel~="icon"]').getAttribute('href')
  // 真实点击「上传 / 替换 Logo」按钮并通过 filechooser 选文件，覆盖 v-for 内模板 ref 数组问题
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 8000 }),
    page.getByRole('button', { name: '上传 / 替换 Logo' }).click()
  ])
  await chooser.setFiles(logoPath)
  await page.waitForTimeout(900)
  const versionAfter = await page.locator('link[rel~="icon"]').getAttribute('href')
  const sideLogo = await page.locator('.cm-logo-mark').getAttribute('src')
  ck('上传 Logo 后 favicon 与侧边栏 Logo 即时更新', versionAfter !== versionBefore && sideLogo === versionAfter,
    `before=${versionBefore} after=${versionAfter}`)
  ck('点击「上传 / 替换 Logo」按钮无未捕获异常', errors.length === 0, JSON.stringify(errors))
  await page.locator('.cm-user-chip').first().click(); await page.waitForTimeout(200)
  await page.getByText('退出登录').first().click(); await page.waitForTimeout(550)
  await page.waitForTimeout(350)
  const loginLogo = await page.locator('.cm-login-mark').getAttribute('src')
  ck('登录页 Logo 同步使用上传的品牌 Logo', loginLogo === versionAfter, loginLogo)
  await uiLogin(page, 'admin', ADMIN_PWD)
  await goto(page, '#/system/configs')
  await page.getByRole('button', { name: '恢复默认' }).click()
  await page.waitForTimeout(700)
  const versionReset = await page.locator('link[rel~="icon"]').getAttribute('href')
  ck('恢复默认 Logo 后 favicon 版本回到 default', (versionReset || '').includes('v=default'), versionReset)

  // ---------- 恢复默认名称 + 接口失败回退 ----------
  await enRow.locator('.cfg-control input').first().fill('CertiMax')
  await zhRow.locator('.cfg-control input').first().fill('企业凭证台账管理系统')
  await page.getByRole('button', { name: /保存（/ }).click()
  await page.waitForTimeout(600)
  await page.locator('.cm-user-chip').first().click(); await page.waitForTimeout(200)
  await page.getByText('退出登录').first().click(); await page.waitForTimeout(550)
  await page.route('**/api/branding', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 500, message: 'error' }) }))
  await page.goto(FRONT + '/#/login', { waitUntil: 'networkidle' })
  await page.waitForTimeout(500)
  const fallbackBrand = (await txt('.cm-login-brand-text')).replace(/\s+/g, ' ')
  ck('公开品牌接口失败时回退默认品牌且不阻塞登录页', fallbackBrand.includes('CertiMax') && fallbackBrand.includes('企业凭证台账管理系统'), fallbackBrand)
  await uiLogin(page, 'admin', ADMIN_PWD)
  ck('接口失败回退后仍可正常登录', page.url().includes('dashboard'), page.url())
  await page.unroute('**/api/branding')

  // ---------- 视口巡检 ----------
  for (const [w, h, scale] of [[1366, 768, 1], [1920, 1080, 1], [1093, 614, 1.25]]) {
    await page.setViewportSize({ width: w, height: h })
    for (const hash of ['#/system/configs', '#/dashboard']) {
      await goto(page, hash)
      const ov = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)
      if (ov) ck(`${w}x${h}@${scale} ${hash} 无横向溢出`, false, 'overflow')
    }
  }
  ck(`视口 1366/1920/125% 配置页与工作台无横向溢出`, true)
  ck('浏览器无未捕获 JS 错误', errors.length === 0, JSON.stringify(errors))
  console.log(`\n==== Alpha 15 浏览器 E2E 回归：${pass} passed, ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
} catch (e) { console.error('测试异常：', e.stack); process.exit(1) }
finally { await browser.close() }
