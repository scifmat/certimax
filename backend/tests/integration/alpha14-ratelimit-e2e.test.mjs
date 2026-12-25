// Alpha 14 登录限流浏览器 E2E：429 页面提示含等待秒数、等待后恢复登录（并保留首次强制改密流程）。
import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
if (!existsSync(CHROME)) { console.error(`[E2E] 浏览器不存在：${CHROME}`); process.exit(1) }
const FRONT = process.env.FRONTEND_URL || 'http://localhost:5173'
const INIT_PWD = process.env.INIT_ADMIN_PASSWORD || 'Init@Pass2026!X'
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
let pass = 0, fail = 0
const ck = (n, c, d = '') => { if (c) { pass++; console.log('ok  ', n, d ? '→ ' + d : '') } else { fail++; console.log('FAIL', n, d ? '→ ' + d : '') } }
async function submitLogin(account, password) {
  await page.goto(FRONT + '/#/login', { waitUntil: 'networkidle' })
  await page.locator('.cm-login-card input').nth(0).fill(account)
  await page.locator('.cm-login-card input').nth(1).fill(password)
  await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
  await page.waitForTimeout(700)
}
try {
  // 后端以 CERTIMAX_LOGIN_RATE_LIMIT=1、CERTIMAX_LOGIN_RATE_WINDOW_MS=6000 启动，
  // 首次错误登录正常 401，第二次触发 429；等待窗口重置后正确密码登录可恢复
  await submitLogin('admin', 'Wrong@Pass123!')
  const firstAlert = ((await page.locator('.cm-login-card .el-alert__title').first().textContent().catch(() => '')) || '').trim()
  ck('P3-05 首次错误密码仍提示账号或密码错误（不与限流混淆）', firstAlert.includes('账号或密码错误'), firstAlert)
  await submitLogin('admin', 'Wrong@Pass123!')
  const alertText = ((await page.locator('.cm-login-card .el-alert__title').first().textContent().catch(() => '')) || '').trim()
  const m = alertText.match(/请\s*(\d+)\s*秒后再试/)
  ck('P3-05 登录页 429 提示含等待秒数且不与账号锁定混淆', !!m && !alertText.includes('锁定'), alertText)
  if (m) await page.waitForTimeout(Number(m[1]) * 1000 + 1500)
  await submitLogin('admin', INIT_PWD)
  const afterAlert = ((await page.locator('.cm-login-card .el-alert__title').first().textContent().catch(() => '')) || '').trim()
  ck('P3-05 等待后登录恢复（进入首次强制改密）', page.url().includes('change-password'), `${page.url()} alert=${afterAlert}`)
  console.log(`\n==== Alpha 14 登录限流 E2E 回归：${pass} passed, ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
} catch (e) { console.error('测试异常：', e.stack); process.exit(1) }
finally { await browser.close() }
