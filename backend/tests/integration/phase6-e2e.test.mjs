// 阶段 6 前端 E2E：登录 → 备份管理（触发/下载/校验/删除）→ 系统配置保存并见审计 → 无 Web 恢复入口。
import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
if (!existsSync(CHROME)) {
  console.error(`[E2E] 浏览器不存在：${CHROME}。请设置 CHROME_PATH 指向本机 Chrome/Chromium。`)
  process.exit(1)
}
const FRONT = process.env.FRONTEND_URL || 'http://localhost:5173'
const PWD = process.env.ADMIN_PWD || 'Phase6@Root2026!'
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, acceptDownloads: true })
const errors = []
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) errors.push('CONSOLE: ' + m.text().slice(0, 160)) })
let pass = 0, fail = 0
const ck = (n, c, d = '') => { if (c) { pass++; console.log('ok  ', n, d ? '→ ' + d : '') } else { fail++; console.log('FAIL', n, d ? '→ ' + d : '') } }
const txt = async (s) => (await page.locator(s).first().textContent().catch(() => '')) || ''
async function goto(hash) { await page.evaluate((h) => { location.hash = h }, hash); await page.waitForTimeout(800) }

try {
  await page.goto(FRONT + '/#/login', { waitUntil: 'networkidle' })
  const inputs = page.locator('.cm-login-card input')
  await inputs.nth(0).fill('admin'); await inputs.nth(1).fill(PWD)
  await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
  await page.waitForTimeout(900)
  ck('登录进入工作台', page.url().includes('dashboard'))
  if (page.url().includes('change-password')) {
    const ins = page.locator('input')
    await ins.nth(0).fill(PWD); await ins.nth(1).fill('Phase6New@Root2026!'); await ins.nth(2).fill('Phase6New@Root2026!')
    await page.locator('button').filter({ hasText: '确认修改' }).first().click()
    await page.waitForTimeout(900)
    await page.goto(FRONT + '/#/login', { waitUntil: 'networkidle' })
    const i2 = page.locator('.cm-login-card input')
    await i2.nth(0).fill('admin'); await i2.nth(1).fill('Phase6New@Root2026!')
    await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
    await page.waitForTimeout(900)
  }

  // 备份管理
  await goto('#/system/backups')
  const backupText = await txt('.cm-content')
  ck('备份页显示真实说明', backupText.includes('恢复请使用命令行脚本') && backupText.includes('保留策略'))
  ck('无 Web 恢复按钮', (await page.locator('button').filter({ hasText: /^恢复|一键恢复|立即恢复|开始恢复/ }).count()) === 0)
  const createBtn = page.getByRole('button', { name: /立即备份/ })
  ck('立即备份按钮存在', (await createBtn.count()) > 0)
  await createBtn.click()
  await page.waitForTimeout(1800)
  const rows = page.locator('.el-table__row')
  ck('备份记录出现', (await rows.count()) >= 1, `rows=${await rows.count()}`)
  const firstRow = rows.first()
  const dlBtn = firstRow.getByRole('button', { name: '下载' })
  ck('下载按钮可用', await dlBtn.isEnabled())
  const dlPromise = page.waitForEvent('download', { timeout: 15000 }).catch(() => null)
  await dlBtn.click()
  const download = await dlPromise
  ck('下载备份文件', !!download && /\.zip/.test(download.suggestedFilename()), download?.suggestedFilename())
  await firstRow.getByRole('button', { name: '校验' }).click()
  await page.waitForTimeout(900)
  ck('校验通过提示', (await txt('body')).includes('校验通过'))
  await firstRow.getByRole('button', { name: '删除' }).click()
  await page.waitForTimeout(400)
  await page.locator('.el-message-box button').filter({ hasText: '确定' }).first().click().catch(() => {})
  await page.waitForTimeout(1000)
  ck('删除后记录减少', (await rows.count()) === 0 || (await txt('body')).includes('备份已删除'))

  // 系统配置
  await goto('#/system/configs')
  const cfgText = await txt('.cm-content')
  ck('配置页显示可编辑项与固定项', cfgText.includes('单文件上传上限') && cfgText.includes('固定参数'))
  const inputsCfg = page.locator('.el-input input')
  const siteInput = page.locator('.cfg-row').filter({ hasText: '站点中文名称' }).locator('input').first()
  const oldValue = await siteInput.inputValue()
  await siteInput.fill(oldValue + ' E2E')
  await page.waitForTimeout(300)
  const saveBtn = page.getByRole('button', { name: /保存/ })
  ck('保存按钮启用', await saveBtn.isEnabled())
  await saveBtn.click()
  await page.waitForTimeout(1000)
  ck('配置保存成功提示', (await txt('body')).includes('已保存'))

  // 审计可见
  await goto('#/system/audit-logs')
  await page.waitForTimeout(800)
  const auditText = await txt('.cm-content')
  ck('审计页可见配置与备份动作', /系统配置变更|创建备份|校验备份|删除备份/.test(auditText), auditText.slice(0, 100))
  ck('无控制台错误', errors.length === 0, errors.slice(0, 2).join(' | '))

  console.log(`\n阶段 6 前端 E2E 结果：${pass} passed / ${fail} failed`)
  if (fail) process.exitCode = 1
} catch (e) {
  console.error('E2E 异常：', e.message)
  fail++
  console.log(`\n阶段 6 前端 E2E 结果：${pass} passed / ${fail} failed`)
  process.exitCode = 1
} finally { await browser.close() }
