// Alpha 14 浏览器 E2E 回归：公开配置驱动的附件提示、标签重复回车与上限提示、三视口不换行溢出。
import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'
import { readFileSync } from 'node:fs'

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
if (!existsSync(CHROME)) { console.error(`[E2E] 浏览器不存在：${CHROME}`); process.exit(1) }
const FRONT = process.env.FRONTEND_URL || 'http://localhost:5173'
const ADMIN_PWD = process.env.ADMIN_PWD || 'Init@Pass2026!X'
const VERSION = readFileSync(new URL('../../../VERSION', import.meta.url), 'utf8').trim()
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
const errors = []
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
let pass = 0, fail = 0
const ck = (n, c, d = '') => { if (c) { pass++; console.log('ok  ', n, d ? '→ ' + d : '') } else { fail++; console.log('FAIL', n, d ? '→ ' + d : '') } }
const txt = async (s) => (await page.locator(s).first().textContent().catch(() => '')) || ''
const toastTexts = async () => (await page.locator('.el-message').allTextContents()).join(' | ')
async function api(path, options = {}) {
  return page.evaluate(async ({ path, options }) => {
    const res = await fetch('/api' + path, { ...options, headers: { 'X-Requested-With': 'XMLHttpRequest', ...(options.body ? { 'Content-Type': 'application/json' } : {}) } })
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

try {
  await page.goto(FRONT + '/#/login', { waitUntil: 'networkidle' })
  ck('版本徽章与 VERSION 一致', (await page.locator('body').innerText()).includes('v1.0.0 ' + VERSION.replace('1.0.0-', '').replace('-', ' ').replace(/\balpha\.(\d+)/i, (_, n) => 'Alpha ' + Number(n))), VERSION)
  await uiLogin(page, 'admin', ADMIN_PWD)
  const me = (await api('/auth/me')).data
  const cred = await api('/credentials', { method: 'POST', body: JSON.stringify({
    category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A14-E2E-附件提示凭证',
    owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: '2028-01-01'
  }) })
  const credId = cred.data.id

  // ---------- P3-01 附件提示随公开配置联动 ----------
  const hintSel = '.cm-toolbar > span.cm-muted'
  await api('/config', { method: 'PUT', body: JSON.stringify({ changes: [{ key: 'uploadMaxSizeMb', value: 1 }] }) })
  await goto(page, '#/dashboard')
  await goto(page, '#/credentials/' + credId)
  await page.getByRole('tab', { name: '附件' }).click()
  await page.waitForTimeout(450)
  const hint1 = (await txt(hintSel)).replace(/\s+/g, ' ')
  ck('P3-01 1MB 配置后提示显示 单文件 ≤ 1MB', hint1.includes('单文件 ≤ 1MB'), hint1.trim().slice(0, 160))
  await api('/config', { method: 'PUT', body: JSON.stringify({ changes: [{ key: 'allowedFileTypes', value: ['pdf'] }] }) })
  await goto(page, '#/dashboard')
  await goto(page, '#/credentials/' + credId)
  await page.getByRole('tab', { name: '附件' }).click()
  await page.waitForTimeout(450)
  const hint2 = (await txt(hintSel)).replace(/\s+/g, ' ')
  ck('P3-01 允许类型改为 pdf 后提示显示 仅支持 PDF', hint2.includes('仅支持 PDF') && !hint2.includes('JPG'), hint2.trim().slice(0, 160))
  await api('/config', { method: 'PUT', body: JSON.stringify({ changes: [
    { key: 'uploadMaxSizeMb', value: 20 }, { key: 'allowedFileTypes', value: ['pdf', 'jpg', 'png'] }
  ] }) })
  await goto(page, '#/dashboard')
  await goto(page, '#/credentials/' + credId)
  await page.getByRole('tab', { name: '附件' }).click()
  await page.waitForTimeout(450)
  const hint3 = (await txt(hintSel)).replace(/\s+/g, ' ')
  ck('P3-01 恢复默认后提示回到 20MB 与 PDF / JPG / PNG', hint3.includes('单文件 ≤ 20MB') && hint3.includes('PDF / JPG / PNG'), hint3.trim().slice(0, 160))
  const overflow1366 = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)
  ck('P3-01 配套 1366 视口无横向溢出/换行破版', !overflow1366)
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.waitForTimeout(250)
  const overflow1920 = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)
  ck('P3-01 配套 1920 视口无横向溢出/换行破版', !overflow1920)
  await page.setViewportSize({ width: 1366, height: 768 })

  // 普通员工可读公开配置，管理配置 403
  const empRole = (await api('/roles')).data.find((r) => r.code === 'EMPLOYEE')
  const empUser = await api('/users', { method: 'POST', body: JSON.stringify({
    login_account: 'a14e2eemp', name: 'A14E2E普通员工', password: 'Emp@Pass2026!', role_id: empRole.id, dept_id: me.dept.id
  }) })
  const empCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } })
  const empPage = await empCtx.newPage()
  await uiLogin(empPage, 'a14e2eemp', 'Emp@Pass2026!')
  if (empPage.url().includes('change-password')) {
    const inputs = empPage.locator('form input')
    await inputs.nth(0).fill('Emp@Pass2026!')
    await inputs.nth(1).fill('EmpNew@2026!')
    await inputs.nth(2).fill('EmpNew@2026!')
    await empPage.getByRole('button', { name: '确认修改并重新登录' }).click()
    await empPage.waitForTimeout(800)
    await uiLogin(empPage, 'a14e2eemp', 'EmpNew@2026!')
  }
  const empRes = await empPage.evaluate(async () => {
    const r = await fetch('/api/ref/config', { headers: { 'X-Requested-With': 'XMLHttpRequest' } })
    const m = await fetch('/api/config', { headers: { 'X-Requested-With': 'XMLHttpRequest' } })
    return { pub: r.status, pubData: await r.json().catch(() => null), managed: m.status }
  })
  ck('P3-01 普通员工可读公开配置、管理配置仍 403', empRes.pub === 200 && empRes.managed === 403 && Object.keys(empRes.pubData.data || {}).sort().join(',') === 'allowedFileTypes,uploadMaxSizeMb',
    `pub=${empRes.pub} managed=${empRes.managed}`)
  await empCtx.close()

  // ---------- P3-02 / P3-04 标签交互 ----------
  await goto(page, '#/credentials')
  await page.getByRole('button', { name: /新建凭证/ }).click()
  await page.waitForTimeout(550)
  const form = page.locator('.el-drawer:visible').last()
  const field = (label) => form.locator('.el-form-item').filter({ has: page.locator('.el-form-item__label', { hasText: new RegExp('^' + label + '$') }) }).first()
  await field('归属人').locator('.el-select').click(); await page.waitForTimeout(220)
  await page.locator('.el-select-dropdown__item:visible').first().click(); await page.waitForTimeout(200)
  const tagsField = field('标签')
  const tagsInput = tagsField.locator('input').first()
  const tagList = async () => (await tagsField.locator('.el-tag').allTextContents()).map((s) => s.trim())
  const addTag = async (v) => {
    await tagsInput.fill(v); await page.waitForTimeout(180); await tagsInput.press('Enter'); await page.waitForTimeout(220)
  }
  await addTag('qa-a13-valid')
  const beforeDup = await tagList()
  await tagsInput.fill('qa-a13-valid'); await page.waitForTimeout(180); await tagsInput.press('Enter'); await page.waitForTimeout(250)
  const afterDup = await tagList()
  const dupToast = await toastTexts()
  ck('P3-02 重复输入已选标签回车不 toggle-off 且提示「该标签已添加」',
    JSON.stringify(beforeDup) === JSON.stringify(afterDup) && afterDup.includes('qa-a13-valid') && dupToast.includes('该标签已添加'),
    `before=${beforeDup} after=${afterDup} toast=${dupToast}`)

  await addTag('qa-a13-tag-very-long-abcde')
  const afterLong = await tagList()
  const longToast = await toastTexts()
  ck('P2-01 不回归：超长标签提示且原有标签保留', afterLong.includes('qa-a13-valid') && !afterLong.some((t) => t.length > 20) && longToast.includes('单个标签不能超过 20 字符'),
    `tags=${afterLong} toast=${longToast}`)

  for (let i = 1; i <= 9; i++) await addTag('t' + i)
  const ten = await tagList()
  await addTag('t11')
  const after11 = await tagList()
  const limitToast = await toastTexts()
  ck('P3-04 第 11 个标签提示「标签最多 10 个」且总数保持 10', ten.length === 10 && after11.length === 10 && limitToast.includes('标签最多 10 个'),
    `10=${ten.length} after11=${after11.length} toast=${limitToast}`)
  await form.getByRole('button', { name: '取消' }).click()
  await page.waitForTimeout(250)

  // 归档 QA 凭证
  await api(`/credentials/${credId}/archive`, { method: 'POST', body: JSON.stringify({ reason: 'A14 E2E 回归完成归档' }) })
  ck('页面无 JS 异常', errors.length === 0, JSON.stringify(errors))
  console.log(`\n==== Alpha 14 浏览器 E2E 回归：${pass} passed, ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
} catch (e) {
  console.error('测试异常：', e.stack)
  process.exit(1)
} finally { await browser.close() }
