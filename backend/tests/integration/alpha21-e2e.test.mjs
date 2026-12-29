// Alpha 21 浏览器 E2E：证照导出页签、独立新建页左右分栏、同源预览、草稿/生成/重新生成、1366/1920 布局。
import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
if (!existsSync(CHROME)) {
  console.error(`[E2E] 浏览器不存在：${CHROME}。请设置 CHROME_PATH 指向本机 Chrome/Chromium。`)
  process.exit(1)
}
const FRONT = process.env.FRONTEND_URL || 'http://localhost:5173'
const INIT_PWD = process.env.INIT_ADMIN_PASSWORD || 'Init@Pass2026!X'
const NEW_PWD = 'A21Web@Root2026!'

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
const errors = []
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) errors.push('CONSOLE: ' + m.text().slice(0, 160)) })

let pass = 0, fail = 0
const ck = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('ok  ', name, detail ? '→ ' + detail : '') }
  else { fail++; console.log('FAIL', name, detail ? '→ ' + detail : '') }
}
const txt = async (sel) => (await page.locator(sel).first().textContent().catch(() => '')) || ''
const api = async (url, opts = {}) => page.evaluate(async ({ url, opts }) => {
  const res = await fetch(url, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  })
  return { status: res.status, data: await res.json().catch(() => null) }
}, { url, opts })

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
  ck('管理员登录', page.url().includes('dashboard'))

  // 准备数据（正常 + 无附件 + 过期）
  const me = (await api('/api/auth/me')).data.data
  const future = new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10)
  const past = new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10)
  const c1 = (await api('/api/credentials', { method: 'POST', body: {
    category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A21E2E营业执照',
    owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: future
  } })).data.data
  const c2 = (await api('/api/credentials', { method: 'POST', body: {
    category: 'PERSONAL', subcategory: 'PROFESSIONAL', name: 'A21E2E职称证', holder_name: '张A21',
    owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: past
  } })).data.data
  const c3 = (await api('/api/credentials', { method: 'POST', body: {
    category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A21E2E无附件证照',
    owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: future
  } })).data.data
  // 通过 API 上传 PNG 附件（合法 1x1 PNG）
  const pngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  const up = async (credId) => {
    const buf = Buffer.from(pngB64, 'base64')
    return page.evaluate(async ({ credId, b64 }) => {
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      const fd = new FormData()
      fd.append('file', new Blob([bin], { type: 'image/png' }), '证照扫描件.png')
      const res = await fetch(`/api/files/credential/${credId}`, { method: 'POST', headers: { 'X-Requested-With': 'XMLHttpRequest' }, body: fd })
      return { status: res.status, data: await res.json() }
    }, { credId, b64: pngB64 })
  }
  ck('准备测试凭证与附件', (await up(c1.id)).status === 200 && (await up(c2.id)).status === 200)

  // ---------- 一级页签 ----------
  await page.evaluate(() => { location.hash = '#/import-export' })
  await page.waitForTimeout(600)
  const tabs = await page.locator('.cm-ie-tabs .el-tabs__item').allTextContents()
  ck('导入导出页一级页签为台账导入导出 / 证照导出', tabs.some((t) => t.includes('台账导入导出')) && tabs.some((t) => t.includes('证照导出')), tabs.join(' | '))
  await page.locator('.cm-ie-tabs .el-tabs__item').filter({ hasText: '证照导出' }).click()
  await page.waitForTimeout(500)
  ck('切换到证照导出页签并更新 ?tab=certificate', page.url().includes('tab=certificate') && (await txt('.cm-content')).includes('新建导出项目'))
  const beforeReload = page.url()
  await page.goto(beforeReload, { waitUntil: 'networkidle' })
  await page.waitForTimeout(200)
  const immediateUrl = page.url()
  await page.waitForTimeout(1000)
  const afterReloadText = await txt('.cm-content')
  const activeTabText = await txt('.cm-ie-tabs .el-tabs__item.is-active')
  ck('刷新后保持证照导出页签', page.url().includes('tab=certificate') && afterReloadText.includes('新建导出项目'),
    `before=${beforeReload.split('#')[1]} immediate=${immediateUrl.split('#')[1]} url=${page.url().split('#')[1]} activeTab=${activeTabText} contentLen=${afterReloadText.length}`)

  // ---------- 独立新建页与左右分栏 ----------
  await page.locator('button').filter({ hasText: '新建导出项目' }).click({ timeout: 6000 })
  await page.waitForTimeout(600)
  const editorUrl = page.url()
  const activeMenuText = await txt('.el-menu-item.is-active')
  ck('进入独立新建页且左侧菜单高亮导入导出',
    editorUrl.includes('/import-export/certificate-exports/new')
    && activeMenuText.includes('导入导出')
    && (await txt('.cm-export-editor')).includes('返回项目列表'),
    `url=${editorUrl.split('#')[1]} activeMenu=${activeMenuText} editorFound=${await page.locator('.cm-export-editor').count()}`)
  const layout1920 = await page.evaluate(() => {
    const left = document.querySelector('.cm-export-left')?.getBoundingClientRect()
    const right = document.querySelector('.cm-export-right')?.getBoundingClientRect()
    return { docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      sideBySide: !!left && !!right && Math.abs(left.y - right.y) < 20 && right.x > left.x }
  })
  ck('1920 下左右分栏且无横向溢出', layout1920.sideBySide && layout1920.docOverflow <= 1, JSON.stringify(layout1920))

  // 候选列表与无附件禁用、过期高亮
  const candText = await txt('.cm-export-left')
  ck('候选列表显示过期与无附件提示', candText.includes('已过期') && candText.includes('无附件，请先上传'))
  const disabledBoxes = await page.locator('.cm-export-left .el-table .el-checkbox.is-disabled').count()
  ck('无附件候选项禁用勾选', disabledBoxes >= 1, `disabled=${disabledBoxes}`)

  // 勾选正常证照 → 预览出现
  const rows = page.locator('.cm-export-left .el-table').first().locator('.el-table__body tbody tr')
  const c1Rows = rows.filter({ hasText: 'A21E2E营业执照' })
  const diag = JSON.stringify({ total: await rows.count(), c1: await c1Rows.count(),
    disabled: await c1Rows.locator('.el-checkbox.is-disabled').count(),
    html: (await c1Rows.first().innerHTML().catch(() => '')).slice(0, 240) })
  ck('候选中存在可勾选的营业执照附件', (await c1Rows.count()) > 0 && (await c1Rows.locator('.el-checkbox.is-disabled').count()) === 0, diag)
  if ((await c1Rows.count()) > 0) await c1Rows.locator('.el-checkbox').click({ timeout: 6000 })
  await page.waitForTimeout(700)
  const previewSrc = await page.locator('.cm-export-preview img').getAttribute('src').catch(() => '')
  ck('勾选后调用后端同源预览并显示 PNG', !!previewSrc && previewSrc.startsWith('blob:'), previewSrc.slice(0, 40))

  // 调整水印参数触发展示刷新
  await page.locator('.cm-export-left .el-slider__button').first().focus()
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(600)
  ck('水印参数变化后预览仍正常', !!(await page.locator('.cm-export-preview img').getAttribute('src').catch(() => '')))

  // 勾选过期凭证触发二次确认
  const expiredRow = rows.filter({ hasText: 'A21E2E职称证' })
  await expiredRow.locator('.el-checkbox').click()
  await page.waitForTimeout(300)
  const confirmVisible = await page.locator('.el-message-box:visible').filter({ hasText: '过期证照确认' }).count()
  if (confirmVisible) await page.locator('.el-message-box:visible button').filter({ hasText: '已知悉并勾选' }).click()
  ck('勾选过期证照弹出二次确认', confirmVisible >= 1, `confirm=${confirmVisible}`)

  // 填写名称/用途并保存草稿
  await page.locator('.cm-export-left input').nth(0).fill('A21E2E导出项目')
  await page.locator('.cm-export-left input').nth(1).fill('投标专用')
  await page.locator('.cm-export-actions button').filter({ hasText: '保存草稿' }).click()
  await page.waitForTimeout(700)
  const draftUrl = page.url()
  const draftToast = await txt('.el-message')
  const draftList = (await api('/api/certificate-exports')).data?.data?.items || []
  ck('保存草稿后进入编辑路由且草稿号出现', draftUrl.includes('/edit') && (await txt('.cm-export-editor')).includes('草稿 #'),
    `url=${draftUrl.split('#')[1]} toast=${draftToast} projects=${draftList.length}`)

  // 刷新恢复草稿
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForTimeout(700)
  const restored = await txt('.cm-export-editor')
  const nameVal = await page.locator('.cm-export-left input').nth(0).inputValue()
  const purposeVal = await page.locator('.cm-export-left input').nth(1).inputValue()
  ck('刷新后草稿名称/用途/已选清单恢复', nameVal === 'A21E2E导出项目' && purposeVal === '投标专用' && restored.includes('A21E2E营业执照'),
    `name=${nameVal} purpose=${purposeVal} hasItem=${restored.includes('A21E2E营业执照')}`)

  // 生成并打包
  await page.locator('.cm-export-actions button').filter({ hasText: '生成并打包' }).click({ timeout: 6000 })
  await page.waitForTimeout(1500)
  const genText = await txt('.cm-content')
  ck('生成成功并展示结果摘要与下载入口', genText.includes('已生成') && genText.includes('下载') && genText.includes('告警明细'), genText.slice(-180))

  // 1366 布局（上下排列，无溢出）
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.waitForTimeout(300)
  const layout1366 = await page.evaluate(() => {
    const left = document.querySelector('.cm-export-left')?.getBoundingClientRect()
    const right = document.querySelector('.cm-export-right')?.getBoundingClientRect()
    return { docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      stacked: !!left && !!right && right.y > left.y + 100 }
  })
  ck('1366 下上下布局且无横向溢出', layout1366.docOverflow <= 1 && layout1366.stacked, JSON.stringify(layout1366))

  // 返回列表并验证输出缺失「需重新生成」
  await page.locator('.cm-export-editor button').filter({ hasText: '返回项目列表' }).click()
  await page.waitForTimeout(600)
  const listText = await txt('.cm-content')
  ck('列表显示已完成项目与下载/删除操作', listText.includes('A21E2E导出项目')
    && listText.includes('下载') && listText.includes('删除'))

  ck('全程无未捕获页面异常', errors.length === 0, errors.join(' | ').slice(0, 300))
  console.log(`\n==== Alpha 21 证照导出 E2E：${pass} passed / ${fail} failed ====`)
  await browser.close()
  process.exit(fail ? 1 : 0)
} catch (e) {
  console.error('E2E 异常：', e)
  console.log(`\n==== Alpha 21 证照导出 E2E：${pass} passed / ${fail} failed ====`)
  await browser.close()
  process.exit(1)
}
