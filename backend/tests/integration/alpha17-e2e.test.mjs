// Alpha 17 浏览器 E2E：前缀移除、IP 分类与分组扩展字段、费用元→分→元展示、
// mfa_enabled 风险提示、key_custody 条件必填、THIRD_PARTY 历史展示与导入页口径。
import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
if (!existsSync(CHROME)) {
  console.error(`[E2E] 浏览器不存在：${CHROME}。请设置 CHROME_PATH 指向本机 Chrome/Chromium。`)
  process.exit(1)
}
const BASE = process.env.FRONTEND_URL || 'http://localhost:5173'
const API = process.env.API_URL || 'http://127.0.0.1:3000'
const INIT_PWD = process.env.INIT_ADMIN_PASSWORD || 'Init@Pass2026!X'
const NEW_PWD = 'A17Web@Root2026!'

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
async function fillLogin(account, pwd) {
  const inputs = page.locator('.cm-login-card input')
  await inputs.nth(0).fill(account)
  await inputs.nth(1).fill(pwd)
  await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
  await page.waitForTimeout(600)
}
const api = async (path, opts = {}) => page.evaluate(async ({ path, opts }) => {
  const res = await fetch('/api' + path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  })
  return { status: res.status, data: await res.json().catch(() => null) }
}, { path, opts })
const openExtTab = async () => {
  await page.locator('.el-tabs__item').nth(1).click()
  await page.waitForTimeout(250)
  return (await page.locator('.el-tabs__content .el-tab-pane:visible').first().innerText().catch(() => '')) || ''
}
const visibleDropdownTexts = async () => page.locator('.el-select-dropdown__item:visible').allTextContents()

try {
  await page.goto(BASE + '/#/login', { waitUntil: 'networkidle' })
  await fillLogin('admin', INIT_PWD)
  if (page.url().includes('change-password')) {
    const pwds = page.locator('input[type="password"]')
    await pwds.nth(0).fill(INIT_PWD)
    await pwds.nth(1).fill(NEW_PWD)
    await pwds.nth(2).fill(NEW_PWD)
    await page.locator('button').filter({ hasText: '确认修改并重新登录' }).click()
    await page.waitForTimeout(600)
  }
  await fillLogin('admin', NEW_PWD)
  ck('管理员登录进工作台', page.url().includes('dashboard'), page.url().split('#')[1])

  const me = await page.evaluate(async () => (await (await fetch('/api/auth/me')).json()).data)
  const future = new Date(Date.now() + 200 * 86400000).toISOString().slice(0, 10)
  const base = (category, subcategory, name, extra = {}) => ({ category, subcategory, name,
    ownerUserId: me.id, ownerDeptId: me.dept.id, expiryDate: future, ...extra })

  // ---------- 下拉前缀移除与分类展示 ----------
  await page.evaluate(() => { location.hash = '#/credentials' })
  await page.waitForTimeout(700)
  await page.locator('button').filter({ hasText: '新建凭证' }).click()
  await page.waitForTimeout(500)
  const drawer = page.locator('.el-drawer').last()
  const catSelect = drawer.locator('.el-form-item').filter({ hasText: '一级分类' }).locator('.el-select')
  await catSelect.click()
  await page.waitForTimeout(250)
  const catOpts = await visibleDropdownTexts()
  ck('新建抽屉一级分类无 A/B/C/D 前缀且含新分类',
    catOpts.some((t) => t.trim() === '资质证照') && catOpts.some((t) => t.trim() === '知识产权与授权许可')
    && !catOpts.some((t) => /^[A-D]\./.test(t.trim())), catOpts.join(' | '))
  await page.locator('.el-select-dropdown__item:visible').filter({ hasText: '平台账号凭据' }).first().click()
  await page.waitForTimeout(200)
  const subSelect = drawer.locator('.el-form-item').filter({ hasText: '二级分类' }).locator('.el-select')
  await subSelect.click()
  await page.waitForTimeout(250)
  const subOpts = await visibleDropdownTexts()
  ck('平台账号二级不展示已软废弃的第三方服务账号', !subOpts.some((t) => t.includes('第三方服务账号')), subOpts.join(' | '))
  await drawer.locator('button').filter({ hasText: '取消' }).click()
  await page.waitForTimeout(300)

  // ---------- 费用元→分→元、IP 两类、mfa 风险、key_custody 条件必填 ----------
  const ca = await api('/credentials', { method: 'POST', body: base('CA', 'ORG_CA', 'A17E2E费用CA', {
    caBrand: 'CFCA', certificateSerial: 'A17E2E-SN', cost: 1200.50, keyCustody: '自管', privateKeyLocation: 'HSM-01'
  }) })
  const ip = await api('/credentials', { method: 'POST', body: base('INTELLECTUAL_PROPERTY', 'IP_RIGHT', 'A17E2E商标', {
    ipRegistrationNo: 'TM-E2E-001', ipType: '商标', rightHolder: 'A17E2E权利人', jurisdiction: '中国'
  }) })
  const lic = await api('/credentials', { method: 'POST', body: base('INTELLECTUAL_PROPERTY', 'LICENSE_GRANT', 'A17E2E授权', {
    licensorName: 'E2E许可方', licenseScope: '品牌使用', licenseRegion: '华东'
  }) })
  const plat = await api('/credentials', { method: 'POST', body: base('PLATFORM', 'GOV_PLATFORM', 'A17E2E平台', {
    platformName: 'E2E政务平台', accountIdentifier: 'a17_e2e_acct', accountType: '主账号',
    permissionLevel: '高', accountOwnerUserId: me.id
  }) })
  ck('API 创建四类凭证成功', [ca, ip, lic, plat].every((r) => r.status === 200), [ca, ip, lic, plat].map((r) => r.status).join(','))

  await page.evaluate((id) => { location.hash = `#/credentials/${id}` }, ca.data.data.id)
  await page.waitForTimeout(600)
  const caExt = await openExtTab()
  ck('CA 详情费用按元+币种展示且分组标题可见',
    caExt.includes('1200.50 CNY') && caExt.includes('密钥与口令') && caExt.includes('私钥保管方式')
    && !/cost_cents|private_key_location|ca_brand/.test(caExt), caExt.slice(0, 140))

  await page.evaluate((id) => { location.hash = `#/credentials/${id}` }, ip.data.data.id)
  await page.waitForTimeout(600)
  const ipExt = await openExtTab()
  ck('IP 权利证书详情分组与中文字段标签',
    ipExt.includes('权利证书') && ipExt.includes('注册/申请/授权编号') && ipExt.includes('A17E2E权利人')
    && !/ip_registration_no|right_holder/.test(ipExt), ipExt.slice(0, 140))

  await page.evaluate((id) => { location.hash = `#/credentials/${id}` }, lic.data.data.id)
  await page.waitForTimeout(600)
  const licExt = await openExtTab()
  ck('IP 授权许可详情显示许可方与授权内容', licExt.includes('E2E许可方') && licExt.includes('品牌使用') && licExt.includes('授权范围'))

  await page.evaluate((id) => { location.hash = `#/credentials/${id}` }, plat.data.data.id)
  await page.waitForTimeout(600)
  const platExt = await openExtTab()
  ck('mfa_enabled 非必填且未开启时显示风险提示', platExt.includes('否（未开启 MFA，存在风险）'), platExt.slice(0, 140))

  // ---------- 表单条件必填（key_custody=自管 → private_key_location 必填） ----------
  await page.evaluate((id) => { location.hash = `#/credentials/${id}` }, ca.data.data.id)
  await page.waitForTimeout(500)
  await page.locator('button').filter({ hasText: '编辑' }).first().click()
  await page.waitForTimeout(500)
  const editDrawer = page.locator('.el-drawer').last()
  const isRequired = await editDrawer.locator('.el-form-item__label')
    .filter({ hasText: '私钥 / Key 存放位置' })
    .first()
    .evaluate((el) => el.classList.contains('is-required') || el.closest('.el-form-item')?.classList.contains('is-required'))
  ck('key_custody=自管 时私钥存放位置显示必填标记', isRequired)
  await editDrawer.locator('button').filter({ hasText: '取消' }).click()
  await page.waitForTimeout(250)

  // ---------- 列表、通知与导入页口径一致 ----------
  await page.evaluate(() => { location.hash = '#/credentials' })
  await page.waitForTimeout(600)
  const filterSelect = page.locator('.cm-filter-card .el-form-item').filter({ hasText: '一级分类' }).locator('.el-select')
  await filterSelect.click()
  await page.waitForTimeout(250)
  const filterOpts = await visibleDropdownTexts()
  ck('筛选一级分类下拉无 A/B/C/D 前缀', filterOpts.every((t) => !/^[A-D]\./.test(t.trim())) && filterOpts.some((t) => t.includes('知识产权与授权许可')))
  await page.keyboard.press('Escape')
  const listText = await txt('.cm-content')
  ck('列表分类列无前缀', listText.includes('知识产权与授权许可') && !/A\.\s*资质证照/.test(listText))

  await page.evaluate(() => { location.hash = '#/notifications' })
  await page.waitForTimeout(600)
  const notifText = await txt('.cm-content')
  ck('通知中心无 A/B/C/D 分类前缀', !/分类：[A-D]\./.test(notifText))

  await page.evaluate(() => { location.hash = '#/import-export' })
  await page.waitForTimeout(600)
  const ieText = await txt('.cm-content')
  ck('导入导出页渲染模板导入与导出区块', ieText.includes('模板导入') && ieText.includes('导出 Excel'), ieText.slice(0, 80))

  ck('无未捕获页面异常', errors.length === 0, errors.join(' | ').slice(0, 300))
  console.log(`\n==== Alpha 17 浏览器 E2E：${pass} passed / ${fail} failed ====`)
  await browser.close()
  process.exit(fail ? 1 : 0)
} catch (e) {
  console.error('E2E 异常：', e)
  console.log(`\n==== Alpha 17 浏览器 E2E：${pass} passed / ${fail} failed ====`)
  await browser.close()
  process.exit(1)
}
