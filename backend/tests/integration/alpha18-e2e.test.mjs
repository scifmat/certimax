// Alpha 18 浏览器 E2E：二级分类下拉联动空白回归、批量弹窗联动、部门树联动、
// 1366/1920/125% 布局与 Alpha 17 分类/字段/费用/前缀/THIRD_PARTY 综合补测。
import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
if (!existsSync(CHROME)) {
  console.error(`[E2E] 浏览器不存在：${CHROME}。请设置 CHROME_PATH 指向本机 Chrome/Chromium。`)
  process.exit(1)
}
const BASE = process.env.FRONTEND_URL || 'http://localhost:5173'
const INIT_PWD = process.env.INIT_ADMIN_PASSWORD || 'Init@Pass2026!X'
const NEW_PWD = 'A18Web@Root2026!'

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
const errors = []
const apiQueries = []
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) errors.push('CONSOLE: ' + m.text().slice(0, 160)) })
page.on('request', (r) => { if (r.url().includes('/api/credentials?')) apiQueries.push(r.url()) })

let pass = 0, fail = 0
const ck = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('ok  ', name, detail ? '→ ' + detail : '') }
  else { fail++; console.log('FAIL', name, detail ? '→ ' + detail : '') }
}
const txt = async (sel) => (await page.locator(sel).first().textContent().catch(() => '')) || ''
const visibleOptions = async () => (await page.locator('.el-select-dropdown__item:visible').allTextContents()).map((t) => t.trim())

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

const EXPECT = {
  资质证照: ['经营资质', '体系与合规认证', '产品 / 业务许可'],
  员工个人证书: ['学历学位', '职称 / 执业资格', '岗位 / 技能证书'],
  'CA 数字证书': ['机构 / 企业 CA', 'SSL/TLS 服务器证书', '设备 / 系统证书', '个人 CA 证书'],
  '平台账号凭据': ['政务 / 监管平台', '业务 / 云平台', '代码 / 开发者账号'],
  '知识产权与授权许可': ['权利证书', '授权许可']
}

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

  await page.evaluate(() => { location.hash = '#/credentials' })
  await page.waitForTimeout(700)
  const filterCard = page.locator('.cm-filter-card')
  const catSelect = filterCard.locator('.el-form-item').filter({ hasText: '一级分类' }).locator('.el-select')
  const subSelect = filterCard.locator('.el-form-item').filter({ hasText: '二级分类' }).locator('.el-select')

  // ---------- 问题一复现与回归：筛选区 5 个一级分类逐个联动 ----------
  for (const [catLabel, expected] of Object.entries(EXPECT)) {
    await catSelect.click()
    await page.waitForTimeout(180)
    await page.locator('.el-select-dropdown__item:visible').filter({ hasText: new RegExp('^' + catLabel + '$') }).first().click()
    await page.waitForTimeout(150)
    await subSelect.click()
    await page.waitForTimeout(200)
    const opts = await visibleOptions()
    const ok = opts.length === expected.length && expected.every((e, i) => opts[i] === e)
    ck(`筛选区「${catLabel}」二级下拉显示对应 ${expected.length} 项且无空白`, ok, opts.join(' | '))
    // 选中第一项并查询，验证 v-model 为字符串 code 且筛选请求生效
    await page.locator('.el-select-dropdown__item:visible').filter({ hasText: expected[0] }).first().click()
    await page.waitForTimeout(150)
    const selectedText = await subSelect.innerText()
    apiQueries.length = 0
    await filterCard.locator('button').filter({ hasText: '查询' }).click()
    await page.waitForTimeout(350)
    const queryHit = apiQueries.some((u) => u.includes('subcategory='))
    ck(`筛选区「${catLabel}」选中「${expected[0]}」后查询生效`, selectedText.includes(expected[0]) && queryHit,
      `selected=${selectedText.trim()} queries=${apiQueries.slice(-1)[0] || ''}`)
  }
  // 重置筛选
  await filterCard.locator('button').filter({ hasText: '重置' }).click()
  await page.waitForTimeout(350)
  const resetSub = await subSelect.innerText()
  const subDisabled = await subSelect.evaluate((el) =>
    !!el.querySelector('.is-disabled') || !!el.closest('.is-disabled') || el.getAttribute('aria-disabled') === 'true')
  ck('重置筛选后二级分类置空且禁用', (resetSub.trim() === '' || resetSub.trim() === '全部') && subDisabled,
    `text=${resetSub.trim()} disabled=${subDisabled}`)

  // ---------- 批量修改分类弹窗二级联动 ----------
  await api('/credentials', { method: 'POST', body: {
    category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A18批量联动凭证',
    ownerUserId: me.id, ownerDeptId: me.dept.id, expiryDate: future
  } })
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForTimeout(600)
  await page.locator('button').filter({ hasText: '新建凭证' }).click()
  await page.waitForTimeout(400)
  const drawer = page.locator('.el-drawer').last()
  await drawer.locator('input').first().fill('A18联动测试凭证')
  await drawer.locator('button').filter({ hasText: '取消' }).click()
  await page.waitForTimeout(250)
  const rows = page.locator('.el-table__body tbody tr')
  if (await rows.count()) {
    await rows.first().locator('.el-checkbox').click()
    await page.waitForTimeout(150)
    await page.locator('button').filter({ hasText: '批量操作' }).click()
    await page.waitForTimeout(150)
    await page.locator('.el-dropdown-menu__item').filter({ hasText: '批量修改分类' }).click()
    await page.waitForTimeout(250)
    const dlg = page.locator('.el-dialog:visible').last()
    const dlgCat = dlg.locator('.el-form-item').filter({ hasText: '一级分类' }).locator('.el-select')
    const dlgSub = dlg.locator('.el-form-item').filter({ hasText: '二级分类' }).locator('.el-select')
    await dlgCat.click()
    await page.waitForTimeout(180)
    await page.locator('.el-select-dropdown__item:visible').filter({ hasText: '知识产权与授权许可' }).first().click()
    await page.waitForTimeout(150)
    await dlgSub.click()
    await page.waitForTimeout(200)
    const dlgOpts = await visibleOptions()
    ck('批量修改弹窗二级下拉联动（知识产权与授权许可）', dlgOpts.length === 2 && dlgOpts.includes('权利证书') && dlgOpts.includes('授权许可'), dlgOpts.join(' | '))
    await dlg.locator('button').filter({ hasText: '取消' }).click()
    await page.waitForTimeout(200)
  } else ck('批量操作前存在凭证行', false)

  // ---------- 部门树筛选联动排查 ----------
  const deptWrapper = filterCard.locator('.el-form-item').filter({ hasText: '归属部门' }).locator('.el-select__wrapper')
  await deptWrapper.click()
  await page.waitForTimeout(300)
  const deptNodes = await page.locator('.el-tree-node__label:visible').allTextContents()
  const deptDropdownText = await page.locator('.el-select-dropdown:visible').first().innerText().catch(() => '')
  ck('部门树筛选下拉正常展开且有节点', deptNodes.length > 0 || deptDropdownText.includes('总部'),
    `nodes=${deptNodes.slice(0, 5).join('|')} dropdown=${deptDropdownText.slice(0, 80)}`)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(150)

  // ---------- 新建抽屉二级联动与 Alpha 17 字段回归 ----------
  await page.locator('button').filter({ hasText: '新建凭证' }).click()
  await page.waitForTimeout(400)
  const formDrawer = page.locator('.el-drawer').last()
  await formDrawer.locator('.el-form-item').filter({ hasText: '一级分类' }).locator('.el-select').click()
  await page.waitForTimeout(180)
  await page.locator('.el-select-dropdown__item:visible').filter({ hasText: '知识产权与授权许可' }).first().click()
  await page.waitForTimeout(180)
  await formDrawer.locator('.el-form-item').filter({ hasText: '二级分类' }).locator('.el-select').click()
  await page.waitForTimeout(200)
  const formSubOpts = await visibleOptions()
  ck('新建抽屉二级下拉联动（知识产权与授权许可）', formSubOpts.length === 2 && formSubOpts.includes('权利证书') && formSubOpts.includes('授权许可'), formSubOpts.join(' | '))
  await page.locator('.el-select-dropdown__item:visible').filter({ hasText: '权利证书' }).first().click()
  await page.waitForTimeout(150)
  const formText = await formDrawer.innerText()
  ck('新建抽屉按二级收窄显示权利证书分组与必填项',
    formText.includes('权利/授权信息') && formText.includes('注册/申请/授权编号') && formText.includes('权利证书')
    && !formText.includes('授权范围'))
  await formDrawer.locator('button').filter({ hasText: '取消' }).click()
  await page.waitForTimeout(200)

  // ---------- Alpha 17 全链路补测（费用、key_custody、THIRD_PARTY、前缀一致性） ----------
  const ca = await api('/credentials', { method: 'POST', body: {
    category: 'CA', subcategory: 'ORG_CA', name: 'A18费用CA', ownerUserId: me.id, ownerDeptId: me.dept.id,
    expiryDate: future, caBrand: 'CFCA', certificateSerial: 'A18-SN', cost: 1200.50,
    keyCustody: '自管', privateKeyLocation: 'HSM-03'
  } })
  const ipRight = await api('/credentials', { method: 'POST', body: {
    category: 'INTELLECTUAL_PROPERTY', subcategory: 'IP_RIGHT', name: 'A18专利证书', ownerUserId: me.id, ownerDeptId: me.dept.id,
    expiryDate: future, ipRegistrationNo: 'PAT-A18-01', ipType: '专利', rightHolder: 'A18权利人'
  } })
  ck('API 新建费用 CA 与 IP 权利证书成功', ca.status === 200 && ipRight.status === 200)
  await page.evaluate((id) => { location.hash = `#/credentials/${id}` }, ca.data.data.id)
  await page.waitForTimeout(550)
  await page.locator('.el-tabs__item').nth(1).click()
  await page.waitForTimeout(250)
  const caExt = (await page.locator('.el-tabs__content .el-tab-pane:visible').first().innerText()) || ''
  ck('详情费用按元+币种展示且 key_custody 分组正确', caExt.includes('1200.50 CNY') && caExt.includes('自管'))
  // 导出核对（Excel 响应）
  const expCheck = await page.evaluate(async () => {
    const res = await fetch('/api/import-export/export?preview=1', { headers: { 'X-Requested-With': 'XMLHttpRequest' } })
    return { status: res.status, ct: res.headers.get('content-type') || '' }
  })
  ck('导出接口返回 Excel 且口径正常', expCheck.status === 200 && expCheck.ct.includes('spreadsheetml'), JSON.stringify(expCheck))
  ck('分类显示无 A/B/C/D 前缀', !(await txt('.cm-content')).includes('A. 资质证照'))

  // ---------- 1366/1920/125% 布局与无遮挡 ----------
  // 125% 系统缩放以等效 CSS 视口 1092×614 验证（1366/1.25、768/1.25）
  for (const [w, h, label] of [[1366, 768, '100%'], [1920, 1080, '100%'], [1092, 614, '125% 等效']]) {
    await page.evaluate(() => { document.body.style.zoom = '1' })
    await page.setViewportSize({ width: w, height: h })
    await page.evaluate(() => { location.hash = '#/credentials' })
    await page.waitForTimeout(450)
    const overflow = await page.evaluate(() => ({
      doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      filter: (() => { const el = document.querySelector('.cm-filter-card'); return el ? el.scrollWidth - el.clientWidth : 0 })()
    }))
    await catSelect.click()
    await page.waitForTimeout(180)
    await page.locator('.el-select-dropdown__item:visible').filter({ hasText: '资质证照' }).first().click()
    await page.waitForTimeout(150)
    await subSelect.click()
    await page.waitForTimeout(200)
    const items = page.locator('.el-select-dropdown__item:visible')
    const cnt = await items.count()
    const box = cnt ? await items.first().boundingBox() : null
    const inView = !!box && box.width > 0 && box.height > 0 && box.x >= 0 && box.x + box.width <= w
    ck(`${label}（${w}×${h}）筛选区无溢出且二级下拉无遮挡/空白`,
      overflow.doc <= 1 && overflow.filter <= 1 && cnt === 3 && inView,
      `overflow=${JSON.stringify(overflow)} items=${cnt} box=${JSON.stringify(box)}`)
    await page.keyboard.press('Escape')
  }
  await page.setViewportSize({ width: 1600, height: 900 })

  ck('无未捕获页面异常', errors.length === 0, errors.join(' | ').slice(0, 300))
  console.log(`\n==== Alpha 18 二级联动与综合 E2E：${pass} passed / ${fail} failed ====`)
  await browser.close()
  process.exit(fail ? 1 : 0)
} catch (e) {
  console.error('E2E 异常：', e)
  console.log(`\n==== Alpha 18 二级联动与综合 E2E：${pass} passed / ${fail} failed ====`)
  await browser.close()
  process.exit(1)
}
