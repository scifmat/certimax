// Alpha 32 浏览器 E2E：凭证详情「附件（N）」「敏感信息（N）」动态计数、
// 切换凭证重置、非泄露、1366/1920 不换行不溢出，以及变更历史/关联续期任务计数不回归。
import { connectOrLaunchBrowser, createContext, gotoReady, settle, waitAppReady, loginViaApi } from '../helpers/e2e.mjs'
import { makeValidPdf } from '../helpers/pdf.mjs'

const FRONT = process.env.FRONTEND_URL || 'http://localhost:5173'
const API = process.env.API_URL || 'http://127.0.0.1:3100'
const PWD = process.env.ADMIN_PWD || 'A32Web@Root2026!'
const SECRET_TEXT = 'A32Secret@2026!Only'

const browser = await connectOrLaunchBrowser()
let pass = 0, fail = 0
const ck = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('ok  ', name, detail ? '→ ' + detail : '') }
  else { fail++; console.log('FAIL', name, detail ? '→ ' + detail : '') }
}
let mainPage = null
const txt = async (loc, target = mainPage) =>
  (await (typeof loc === 'string' ? target.locator(loc) : loc).first().textContent().catch(() => '')) || ''

async function run() {
  const ctx = await createContext(browser, { viewport: { width: 1366, height: 768 } })
  const page = await ctx.newPage()
  mainPage = page
  const errors = []
  page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
  await gotoReady(page, FRONT + '/#/login')
  await loginViaApi(page, FRONT, 'admin', PWD)
  await gotoReady(page, FRONT + '/#/dashboard')

  const api = async (url, opts = {}) => page.evaluate(async ({ url, opts }) => {
    const res = await fetch(url, {
      method: opts.method || 'GET',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    })
    return { status: res.status, json: await res.json().catch(() => null) }
  }, { url, opts })
  const uploadApi = async (url, buffer, name, mime) => page.evaluate(async ({ url, buf, name, mime }) => {
    const fd = new FormData()
    fd.append('file', new Blob([new Uint8Array(buf)], { type: mime }), name)
    const res = await fetch(url, { method: 'POST', headers: { 'X-Requested-With': 'XMLHttpRequest' }, body: fd })
    return { status: res.status, json: await res.json().catch(() => null) }
  }, { url, buf: [...buffer], name, mime })

  const me = (await api('/api/auth/me')).json.data
  const rootDept = me.dept.id
  const future = new Date(Date.now() + 300 * 86400000).toISOString().slice(0, 10)
  const mk = async (body) => {
    const r = await api('/api/credentials', { method: 'POST', body: {
      owner_user_id: me.id, owner_dept_id: rootDept, expiry_date: future, ...body
    } })
    if (r.status !== 200) throw new Error(`创建凭证失败 ${r.status}: ${JSON.stringify(r.json).slice(0, 300)}`)
    return r.json.data
  }
  const c1 = await mk({ name: 'QA32E2E凭证A', category: 'PLATFORM', subcategory: 'BIZ_CLOUD',
    platform_name: 'QA32E2E平台', account_identifier: 'qa32e2e-account', account_type: '主账号',
    account_owner_user_id: me.id, permission_level: '高' })
  const c2 = await mk({ name: 'QA32E2E凭证B', category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION' })
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0Z0AAAAASUVORK5CYII=', 'base64')
  const pdf = await makeValidPdf(1)

  const tabTexts = async () => (await page.locator('.el-tabs__item').allInnerTexts()).map((s) => s.trim())
  const labelOf = async (prefix) => (await tabTexts()).find((t) => t.startsWith(prefix)) || ''
  const waitLabel = async (expected, timeout = 10000) => {
    await page.waitForFunction((text) =>
      [...document.querySelectorAll('.el-tabs__item')].some((el) => el.innerText.trim() === text),
    expected, { timeout }).catch(() => {})
    await settle(page, 200)
  }
  const openDetail = async (id) => {
    await page.evaluate((x) => { location.hash = `#/credentials/${x}` }, id)
    await settle(page, 700)
    await waitAppReady(page)
  }
  const layoutCheck = async (width) => {
    await page.setViewportSize({ width, height: 768 })
    await settle(page, 300)
    return page.evaluate(() => {
      const items = [...document.querySelectorAll('.el-tabs__item')]
      const targets = items.filter((el) => /^(附件|敏感信息)（\d+）$/.test(el.innerText.trim()))
      const basic = items.find((el) => el.innerText.trim() === '基本信息')
      const nav = document.querySelector('.el-tabs__nav-wrap')
      const baseH = basic ? basic.getBoundingClientRect().height : 0
      return {
        count: targets.length,
        nowrap: targets.every((el) => getComputedStyle(el).whiteSpace === 'nowrap'),
        singleLine: targets.every((el) => el.scrollHeight <= el.clientHeight + 1),
        noClip: targets.every((el) => el.scrollWidth <= el.clientWidth + 1),
        sameHeight: targets.every((el) => Math.abs(el.getBoundingClientRect().height - baseH) <= 1),
        tabBarNoOverflow: nav ? nav.scrollWidth <= nav.clientWidth + 1 : false,
        pageNoOverflow: document.documentElement.scrollWidth <= window.innerWidth + 1
      }
    })
  }

  // ---------- 初始 0/0 与 Tab 计数风格 ----------
  await openDetail(c1.id)
  const t0 = await tabTexts()
  ck('初始显示 附件（0）与 敏感信息（0）',
    t0.includes('附件（0）') && t0.includes('敏感信息（0）'), t0.join(' | '))
  ck('变更历史与关联续期任务保持计数风格',
    /^变更历史（\d+）$/.test(await labelOf('变更历史')) && (await labelOf('关联续期任务')) === '关联续期任务（0）',
    `${await labelOf('变更历史')} / ${await labelOf('关联续期任务')}`)
  const logsCount = (await api(`/api/credentials/${c1.id}/change-logs`)).json.data.length
  ck('变更历史计数与接口一致', (await labelOf('变更历史')) === `变更历史（${logsCount}）`, `logs=${logsCount}`)
  const lay1366 = await layoutCheck(1366)
  ck('1366 下计数标签不换行、不截断、不溢出且与其它 Tab 一致',
    lay1366.count === 2 && lay1366.nowrap && lay1366.singleLine && lay1366.noClip
    && lay1366.sameHeight && lay1366.tabBarNoOverflow && lay1366.pageNoOverflow,
    JSON.stringify(lay1366))
  const lay1920 = await layoutCheck(1920)
  ck('1920 下计数标签不换行、不截断、不溢出且与其它 Tab 一致',
    lay1920.count === 2 && lay1920.nowrap && lay1920.singleLine && lay1920.noClip
    && lay1920.sameHeight && lay1920.tabBarNoOverflow && lay1920.pageNoOverflow,
    JSON.stringify(lay1920))
  await page.setViewportSize({ width: 1366, height: 768 })
  await settle(page, 200)

  // ---------- 附件上传 / 软删除动态更新 ----------
  await page.locator('.el-tabs__item').filter({ hasText: '附件' }).first().click()
  await settle(page, 300)
  await page.locator('.el-tabs__content input[type="file"]').first()
    .setInputFiles({ name: 'qa32-e2e.png', mimeType: 'image/png', buffer: png })
  await waitLabel('附件（1）')
  ck('界面上传附件成功后计数变 附件（1）', (await labelOf('附件')) === '附件（1）'
    && (await txt('.el-tabs__content')).includes('qa32-e2e.png'), await labelOf('附件'))
  await page.locator('.el-tabs__content button').filter({ hasText: '删除' }).first().click()
  await settle(page, 250)
  await page.locator('.el-message-box__btns button').filter({ hasText: '确定' }).first().click()
  await waitLabel('附件（0）')
  ck('界面软删除附件成功后计数回到 附件（0）', (await labelOf('附件')) === '附件（0）', await labelOf('附件'))

  // ---------- 敏感信息录入 / 删除动态更新、无泄露 ----------
  await page.locator('.el-tabs__item').filter({ hasText: '敏感信息' }).first().click()
  await settle(page, 300)
  const firstSecret = page.locator('.el-tabs__content .cm-secret').first()
  await firstSecret.locator('button').filter({ hasText: '录入' }).click()
  await settle(page, 250)
  await page.locator('.el-dialog:visible input[type="password"]').first().fill(SECRET_TEXT)
  await page.locator('.el-dialog:visible .el-dialog__footer button').filter({ hasText: '保存' }).first().click()
  await waitLabel('敏感信息（1）')
  const navText1 = await txt('.el-tabs__nav')
  const secLabel1 = await labelOf('敏感信息')
  ck('界面录入敏感信息后计数变 敏感信息（1）', secLabel1 === '敏感信息（1）', secLabel1)
  ck('Tab 标签不显示敏感明文或类型值',
    !navText1.includes(SECRET_TEXT) && !navText1.includes('平台账号密码')
    && !navText1.includes('CA PIN') && !navText1.includes('其他')
    && /^敏感信息（\d+）$/.test(secLabel1),
    navText1.replace(/\s+/g, ' ').slice(0, 160))
  const layVault1366 = await layoutCheck(1366)
  ck('敏感信息（1）与附件（0）在 1366 下仍不换行不溢出',
    layVault1366.nowrap && layVault1366.singleLine && layVault1366.noClip
    && layVault1366.sameHeight && layVault1366.tabBarNoOverflow && layVault1366.pageNoOverflow,
    JSON.stringify(layVault1366))
  await page.setViewportSize({ width: 1366, height: 768 })
  await settle(page, 200)
  await page.locator('.el-tabs__content .cm-secret').first().locator('button').filter({ hasText: '删除' }).click()
  await settle(page, 250)
  await page.locator('.el-message-box__btns button').filter({ hasText: '确定' }).first().click()
  await waitLabel('敏感信息（0）')
  ck('界面删除敏感信息后计数回到 敏感信息（0）', (await labelOf('敏感信息')) === '敏感信息（0）', await labelOf('敏感信息'))

  // ---------- 构造另一凭证（2 附件 / 2 敏感信息）与 c1 的 1 个续期任务 ----------
  ck('API 准备 c2 两份附件',
    (await uploadApi(`/api/files/credential/${c2.id}`, pdf, 'qa32-c2-1.pdf', 'application/pdf')).status === 200
    && (await uploadApi(`/api/files/credential/${c2.id}`, png, 'qa32-c2-2.png', 'image/png')).status === 200)
  ck('API 准备 c2 两项敏感信息',
    (await api(`/api/vault/${c2.id}/platform_password`, { method: 'PUT', body: { value: 'QA32C2@Secret!1' } })).status === 200
    && (await api(`/api/vault/${c2.id}/other`, { method: 'PUT', body: { value: 'QA32C2@Secret!2' } })).status === 200)
  ck('API 为 c1 创建续期任务',
    (await api('/api/renewals', { method: 'POST', body: { credentialId: c1.id, assigneeUserId: me.id } })).status === 200)

  // ---------- 切换凭证：计数重新加载、不残留 ----------
  await openDetail(c2.id)
  ck('切换到 c2 后计数为 附件（2）/敏感信息（2）/关联续期任务（0）',
    (await labelOf('附件')) === '附件（2）' && (await labelOf('敏感信息')) === '敏感信息（2）'
    && (await labelOf('关联续期任务')) === '关联续期任务（0）',
    `${await labelOf('附件')} | ${await labelOf('敏感信息')} | ${await labelOf('关联续期任务')}`)
  ck('c2 的 Tab 标签不含敏感明文或类型值',
    !(await txt('.el-tabs__nav')).includes('QA32C2@Secret!1')
    && !(await txt('.el-tabs__nav')).includes('平台账号密码'))
  await openDetail(c1.id)
  ck('切回 c1 后计数重置为 附件（0）/敏感信息（0）且不残留 c2 数量',
    (await labelOf('附件')) === '附件（0）' && (await labelOf('敏感信息')) === '敏感信息（0）',
    `${await labelOf('附件')} | ${await labelOf('敏感信息')}`)
  const logsAfter = (await api(`/api/credentials/${c1.id}/change-logs`)).json.data.length
  ck('关联续期任务与变更历史计数不回归',
    (await labelOf('关联续期任务')) === '关联续期任务（1）'
    && (await labelOf('变更历史')) === `变更历史（${logsAfter}）`,
    `${await labelOf('变更历史')} | ${await labelOf('关联续期任务')}`)

  ck('Alpha 32 E2E 全程无页面运行时异常', errors.length === 0, errors.join(' | '))
  await ctx.close()
  console.log(`\n==== Alpha 32 浏览器 E2E：${pass} passed / ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
}
run().catch((e) => { console.error(e); process.exit(1) })
