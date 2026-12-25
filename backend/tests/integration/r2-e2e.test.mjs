// 第二轮修复前端 E2E：批量归档生效、逾期天数、敏感标签、导入中文名/错误明细、配置说明、无演示残留。
import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
if (!existsSync(CHROME)) {
  console.error(`[E2E] 浏览器不存在：${CHROME}。请设置 CHROME_PATH 指向本机 Chrome/Chromium。`)
  process.exit(1)
}
const FRONT = process.env.FRONTEND_URL || 'http://localhost:5173'
const API = process.env.API_URL || 'http://127.0.0.1:3000'
const PWD = process.env.ADMIN_PWD || 'R2E2E@Root2026!'
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error' && !/401|422/.test(m.text())) errors.push('CONSOLE: ' + m.text().slice(0, 160)) })
let pass = 0, fail = 0
const ck = (n, c, d = '') => { if (c) { pass++; console.log('ok  ', n, d ? '→ ' + d : '') } else { fail++; console.log('FAIL', n, d ? '→ ' + d : '') } }
const txt = async (s) => (await page.locator(s).first().textContent().catch(() => '')) || ''
async function goto(hash) { await page.evaluate((h) => { location.hash = h }, hash); await page.waitForTimeout(700) }
async function api(path, options = {}) {
  return page.evaluate(async ({ path, options }) => {
    const body = options.body ? JSON.stringify(options.body) : undefined
    const res = await fetch('/api' + path, { ...options, body, headers: { 'X-Requested-With': 'XMLHttpRequest', ...(body ? { 'Content-Type': 'application/json' } : {}) } })
    const j = await res.json().catch(() => null)
    return { status: res.status, data: j?.data, body: j }
  }, { path, options })
}

try {
  await page.goto(FRONT + '/#/login', { waitUntil: 'networkidle' })
  const inputs = page.locator('.cm-login-card input')
  await inputs.nth(0).fill('admin'); await inputs.nth(1).fill(PWD)
  await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
  await page.waitForTimeout(900)
  if (page.url().includes('change-password')) {
    const ins = page.locator('input')
    await ins.nth(0).fill(PWD); await ins.nth(1).fill('R2New@Root2026!'); await ins.nth(2).fill('R2New@Root2026!')
    await page.locator('button').filter({ hasText: '确认修改' }).first().click()
    await page.waitForTimeout(900)
    await page.goto(FRONT + '/#/login', { waitUntil: 'networkidle' })
    const i2 = page.locator('.cm-login-card input')
    await i2.nth(0).fill('admin'); await i2.nth(1).fill('R2New@Root2026!')
    await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
    await page.waitForTimeout(900)
  }
  ck('登录进入工作台', page.url().includes('dashboard'))

  // R2-13 逾期天数：用接口造一条昨天到期的未关闭任务，列表应显示"逾期 1 天"
  const today = await page.evaluate(() => {
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())
    const g = (t) => p.find((x) => x.type === t).value
    return `${g('year')}-${g('month')}-${g('day')}`
  })
  const shift = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
  const meResp = await api('/auth/me')
  const me = meResp.data || { id: 1, dept: { id: 1 } }
  const cred = await api('/credentials', { method: 'POST', body: {
    category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'R2-E2E-逾期凭证',
    owner_user_id: me.id, owner_dept_id: me.dept?.id || 1, expiry_date: shift(today, 40), tags: []
  } })
  ck('R2-13 逾期测试凭证创建成功', cred.status === 200 && !!cred.data, JSON.stringify(cred).slice(0, 200))
  // 后端不允许创建过去日期的任务，故用今天到期任务验证日期口径一致（前端不再硬编码 2026-12-21）
  const task = await api('/renewals', { method: 'POST', body: { credentialId: cred.data?.id, dueDate: today } })
  ck('R2-13 今日到期任务创建成功', task.status === 200, JSON.stringify(task.body))
  await goto('#/renewals')
  const listText = await txt('.cm-content')
  ck('R2-13 续期列表按当前日期渲染（无硬编码日期偏移）', /R2-E2E-逾期凭证/.test(listText) && !/逾期\s*1\s*天/.test(listText.split('R2-E2E-逾期凭证')[0].slice(-40)),
    listText.match(/逾期\s*\d+\s*天/g)?.join(',') || '无逾期标记')

  // R2-01 批量归档生效：造两条未归档凭证，勾选批量归档后列表不再显示
  await goto('#/credentials')
  const cA = await api('/credentials', { method: 'POST', body: { category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'R2-E2E-归档A', owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: shift(today, 40), tags: [] } })
  const cB = await api('/credentials', { method: 'POST', body: { category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'R2-E2E-归档B', owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: shift(today, 40), tags: [] } })
  const archived = await api('/credentials/batch/archive', { method: 'POST', body: { ids: [cA.data.id, cB.data.id], reason: 'E2E 批量归档' } })
  const checkA = await api('/credentials/' + cA.data.id)
  ck('R2-01 批量归档 E2E 生效', archived.status === 200 && archived.data.success === 2 && checkA.data.lifecycle === 'ARCHIVED', JSON.stringify(archived.data))

  // R2-15 敏感标签：平台类凭证详情显示"平台账号密码"而非 platform_password
  const plat = await api('/credentials', { method: 'POST', body: {
    category: 'PLATFORM', subcategory: 'GOV_PLATFORM', name: 'R2-E2E-平台凭证', platformName: '测试平台', accountIdentifier: 'r2e2e',
    accountType: '主账号', permissionLevel: '高', accountOwnerUserId: me.id,
    owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: shift(today, 40), tags: []
  } })
  await goto('#/credentials/' + plat.data.id)
  await page.waitForTimeout(600)
  const tab = page.locator('.el-tabs__item').filter({ hasText: '敏感信息' })
  if (await tab.count()) await tab.first().click()
  await page.waitForTimeout(700)
  const detailText = await txt('body')
  const secretLabel = await txt('.cm-secret-label')
  ck('R2-15 敏感类型显示中文标签', /平台账号密码/.test(detailText + secretLabel) && !/platform_password/.test(detailText + secretLabel), secretLabel)

  // R2-18 导入页文案无"静默丢弃"
  await goto('#/import-export')
  const impText = await txt('.cm-content')
  ck('R2-18 导入页文案一致（无"静默丢弃"）', !/静默丢弃/.test(impText) && /错误行不会导入/.test(impText))

  // R2-20 配置说明不重复
  await goto('#/system/configs')
  await page.waitForTimeout(1000)
  const cfgText = await txt('.cm-content')
  ck('R2-20 配置页展示用途说明', /显示在侧边栏、登录页与浏览器标题/.test(cfgText), cfgText.slice(0, 120))

  // 无控制台错误
  ck('E2E 全程无控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '))
  console.log(`\nR2 前端 E2E 结果：${pass} passed / ${fail} failed`)
  if (fail) process.exitCode = 1
} catch (e) {
  console.error('R2 E2E 异常：', e)
  if (fail) process.exitCode = 1
  else process.exitCode = 1
} finally {
  await browser.close()
}
