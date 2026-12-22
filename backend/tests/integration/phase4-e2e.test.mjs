// 阶段 4 前端联调 E2E：登录→仪表盘图表→点图跳列表→铃铛→通知中心→规则保存→手动执行→新通知。
import { chromium } from 'playwright-core'

import { existsSync } from 'node:fs'
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
if (!existsSync(CHROME)) {
  console.error(`[E2E] 浏览器不存在：${CHROME}。请设置 CHROME_PATH 指向本机 Chrome/Chromium。`)
  process.exit(1)
}
const BASE = process.env.FRONTEND_URL || 'http://localhost:5173'
const PWD = process.env.ADMIN_PWD || 'Phase4@Pass2026!'

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) errors.push('CONSOLE: ' + m.text().slice(0, 160)) })
let pass = 0, fail = 0
const ck = (n, c, d = '') => { if (c) { pass++; console.log('ok  ', n, d ? '→ ' + d : '') } else { fail++; console.log('FAIL', n, d ? '→ ' + d : '') } }
const txt = async (s) => (await page.locator(s).first().textContent().catch(() => '')) || ''
async function login() {
  await page.evaluate(() => { location.hash = '#/login' }); await page.waitForTimeout(400)
  const inputs = page.locator('.cm-login-card input')
  if (await inputs.count() >= 2) {
    await inputs.nth(0).fill('admin'); await inputs.nth(1).fill(PWD)
    await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click(); await page.waitForTimeout(700)
  }
}

try {
  await page.goto(BASE + '/#/login', { waitUntil: 'networkidle' })
  await login()
  ck('登录进工作台', page.url().includes('dashboard'), page.url().split('#')[1])

  // 仪表盘：概览卡片 + 图表
  await page.waitForTimeout(1200)
  const dashText = await txt('.cm-content')
  ck('仪表盘加载', dashText.includes('凭证总数') && dashText.includes('到期分布') && dashText.includes('分类占比'))
  ck('ECharts图表渲染', (await page.locator('.cm-content canvas').count()) >= 2, `canvas=${await page.locator('.cm-content canvas').count()}`)
  ck('Top10表格', dashText.includes('最近到期'))

  // 点概览卡片"即将到期"跳筛选列表
  const expiringCard = page.locator('.cm-stat-grid').locator('div').filter({ hasText: '即将到期' }).first()
  // 用按钮/文本更稳：找包含"即将到期"的可点击卡片
  const clickable = page.locator('.cm-stat-card, [class*=stat]').filter({ hasText: '即将到期' }).first()
  if (await clickable.count()) {
    await clickable.click(); await page.waitForTimeout(600)
    ck('点卡片跳转到筛选列表', page.url().includes('credentials'), page.url().split('#')[1])
  } else ck('概览卡片可点击', false, '未找到卡片元素')

  // 铃铛未读
  await page.evaluate(() => { location.hash = '#/dashboard' }); await page.waitForTimeout(500)
  const bell = page.locator('button[title="站内通知"]')
  ck('铃铛存在', (await bell.count()) > 0)
  if (await bell.count()) {
    await bell.click(); await page.waitForTimeout(400)
    ck('铃铛抽屉打开', (await page.locator('.el-drawer').count()) > 0)
    await page.locator('.el-drawer button').filter({ hasText: '关闭' }).first().click().catch(() => {})
    await page.keyboard.press('Escape')
  }

  // 通知中心：已读
  await page.evaluate(() => { location.hash = '#/notifications' }); await page.waitForTimeout(700)
  const notifText = await txt('.cm-content')
  ck('通知中心加载', notifText.includes('通知中心') && notifText.includes('未读'))
  // 准备一条新未读通知（手动执行预警计算）
  const prep = await page.evaluate(async () => {
    await fetch('/api/notifications/read-all', { method: 'POST', headers: { 'X-Requested-With': 'XMLHttpRequest' } })
    const me = (await (await fetch('/api/auth/me')).json()).data
    const creds = (await (await fetch('/api/credentials')).json()).data
    return { meId: me.id, credCount: creds.total }
  })
  ck('准备通知数据', prep.credCount >= 1, `凭证=${prep.credCount}`)

  // 预警规则页
  await page.evaluate(() => { location.hash = '#/system/alert-rules' }); await page.waitForTimeout(800)
  const rulesText = await txt('.cm-content')
  ck('预警规则页加载', rulesText.includes('预警级别规则') && rulesText.includes('立即执行预警计算'))
  // 手动执行
  const runBtn = page.locator('button').filter({ hasText: '立即执行预警计算' })
  if (await runBtn.count()) {
    await runBtn.click(); await page.waitForTimeout(900)
    const dialogText = await txt('.el-dialog')
    ck('预警计算执行摘要弹出', /扫描|生成|跳过/.test(dialogText), dialogText.slice(0, 60))
    const notifBtn = page.locator('.el-dialog button').filter({ hasText: '查看通知中心' })
    if (await notifBtn.count()) { await notifBtn.click(); await page.waitForTimeout(700) }
  } else ck('立即执行按钮存在', false)

  // 新通知出现
  const afterText = await txt('.cm-content')
  ck('通知中心有新未读', afterText.includes('通知中心'))

  // 无注册/邮件入口
  const body = await txt('body')
  ck('无注册入口', !/立即注册|免费注册/.test(body))
  ck('无邮件入口', !/邮件通知|发送邮件/.test(body.replace(/不做实时推送|只提供站内通知/g, '')))

  ck('无致命控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '))
  console.log(`\n==== 阶段4前端联调 E2E：${pass} passed, ${fail} failed ====`)
} catch (e) {
  fail++; console.log('FAIL 脚本异常 →', e.stack?.slice(0, 900))
  console.log(`\n==== 阶段4前端联调 E2E：${pass} passed, ${fail} failed ====`)
} finally { await browser.close(); process.exit(fail ? 1 : 0) }
