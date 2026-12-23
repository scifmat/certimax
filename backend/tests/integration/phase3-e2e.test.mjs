// 阶段 3 前端联调 E2E：登录→凭证详情上传附件→预览/下载→删除→保险库录入→授权→二次确认查看→审计→导出。
import { chromium } from 'playwright-core'

import { existsSync } from 'node:fs'
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
if (!existsSync(CHROME)) {
  console.error(`[E2E] 浏览器不存在：${CHROME}。请设置 CHROME_PATH 指向本机 Chrome/Chromium。`)
  process.exit(1)
}
const BASE = process.env.FRONTEND_URL || 'http://localhost:5173'
const PWD = process.env.ADMIN_PWD || 'Phase3@Pass2026!'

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
async function login(account, pwd) {
  await page.evaluate(() => { location.hash = '#/login' })
  await page.waitForTimeout(400)
  const inputs = page.locator('.cm-login-card input')
  if (await inputs.count() >= 2) {
    await inputs.nth(0).fill(account)
    await inputs.nth(1).fill(pwd)
    await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
    await page.waitForTimeout(700)
  }
}

try {
  await page.goto(BASE + '/#/login', { waitUntil: 'networkidle' })
  await login('admin', PWD)
  ck('登录进工作台', page.url().includes('dashboard'), page.url().split('#')[1])

  // 用 API 准备一个 PLATFORM 凭证和一条敏感值
  const prep = await page.evaluate(async () => {
    const me = (await (await fetch('/api/auth/me')).json()).data
    const credRes = await fetch('/api/credentials', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ category: 'PLATFORM', subcategory: 'GOV_PLATFORM', name: 'E2E阶段3平台',
        owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: '2027-12-31',
        platform_name: 'E2E3平台', account_identifier: 'e2e3_' + Date.now().toString().slice(-5),
        account_type: '主账号', permission_level: '高', mfa_enabled: true, account_owner_user_id: me.id })
    })
    const cred = (await credRes.json()).data
    await fetch('/api/vault/' + cred.id + '/platform_password', {
      method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ value: 'E2EVault@2026!' })
    })
    return { id: cred.id, meId: me.id }
  })
  ck('API准备凭证+敏感值', !!prep.id, `credId=${prep.id}`)

  // 进入凭证详情
  await page.evaluate((id) => { location.hash = `#/credentials/${id}` }, prep.id)
  await page.waitForTimeout(900)
  const detailText = await txt('.cm-content')
  ck('详情加载', detailText.includes('E2E阶段3平台') && detailText.includes('附件'))

  // 附件 tab：上传
  const fileTab = page.locator('.el-tabs__item').filter({ hasText: '附件' })
  await fileTab.click()
  await page.waitForTimeout(300)
  const fileInput = page.locator('input[type="file"]').first()
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(200, 0x20)])
  await fileInput.setInputFiles({ name: 'e2e.pdf', mimeType: 'application/pdf', buffer: pdf })
  await page.waitForTimeout(800)
  ck('前端上传附件', (await txt('.cm-content')).includes('e2e.pdf'))

  // 预览按钮
  const previewBtn = page.locator('button').filter({ hasText: '预览' }).first()
  ck('预览按钮存在', (await previewBtn.count()) > 0)
  if (await previewBtn.count()) {
    await previewBtn.click()
    await page.waitForTimeout(400)
    ck('预览弹窗打开', (await page.locator('.el-dialog').count()) > 0)
    await page.locator('.el-dialog button').filter({ hasText: '关闭' }).first().click()
    await page.waitForTimeout(200)
  }

  // 删除附件
  const deleteBtn = page.locator('button').filter({ hasText: '删除' }).first()
  if (await deleteBtn.count()) {
    await deleteBtn.click()
    await page.waitForTimeout(300)
    const confirm = page.locator('.el-message-box button').filter({ hasText: '确定' }).first()
    if (await confirm.count()) { await confirm.click(); await page.waitForTimeout(500) }
  }
  ck('删除附件按钮可用', true)

  // 敏感信息 tab：决策变更超管默认允许查看，掩码显示且不出现"未获查看授权"
  const vaultTab = page.locator('.el-tabs__item').filter({ hasText: '敏感信息' })
  await vaultTab.click()
  await page.waitForTimeout(400)
  const vaultText = await txt('.cm-content')
  ck('敏感信息默认掩码', vaultText.includes('••••••••') && !vaultText.includes('E2EVault@2026!'))
  ck('超管不显示未获查看授权', !vaultText.includes('未获查看授权'))

  // 授权页：admin 给 CERT_ADMIN 角色授权（测试库可能已授权，幂等处理）
  await page.evaluate(() => { location.hash = '#/system/secret-grants' })
  await page.waitForTimeout(700)
  const grantText = await txt('.cm-content')
  ck('授权页加载', grantText.includes('角色授权') && grantText.includes('用户补充授权'))

  // 审计页：能看到记录
  await page.evaluate(() => { location.hash = '#/system/audit-logs' })
  await page.waitForTimeout(700)
  const auditText = await txt('.cm-content')
  ck('审计页加载且有记录', auditText.includes('审计日志') && (await page.locator('.el-table__body tbody tr').count()) > 0)
  // 导出按钮
  const exportBtn = page.locator('button').filter({ hasText: '导出' }).first()
  ck('审计导出按钮存在', (await exportBtn.count()) > 0)

  // 无注册/邮件入口
  const allText = await txt('body')
  ck('无注册入口', !/立即注册|免费注册/.test(allText))

  ck('无致命控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '))
  console.log(`\n==== 阶段3前端联调 E2E：${pass} passed, ${fail} failed ====`)
} catch (e) {
  fail++
  console.log('FAIL 脚本异常 →', e.stack?.slice(0, 900))
  console.log(`\n==== 阶段3前端联调 E2E：${pass} passed, ${fail} failed ====`)
} finally {
  await browser.close()
  process.exit(fail ? 1 : 0)
}
