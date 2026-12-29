// Alpha 22 浏览器 E2E：自由文本水印、自动附加、部门树完整展开与筛选、JPG/PDF 单页预览、
// 异常提示、过期确认、草稿恢复与生成打包、1366/1920 布局。
import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'
import { createCanvas } from '@napi-rs/canvas'
import { PDFDocument } from 'pdf-lib'

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
if (!existsSync(CHROME)) {
  console.error(`[E2E] 浏览器不存在：${CHROME}。请设置 CHROME_PATH 指向本机 Chrome/Chromium。`)
  process.exit(1)
}
const FRONT = process.env.FRONTEND_URL || 'http://localhost:5173'
const INIT_PWD = process.env.INIT_ADMIN_PASSWORD || 'Init@Pass2026!X'
const NEW_PWD = 'A22Web@Root2026!'

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
const errors = []
const previewResponses = []
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) errors.push('CONSOLE: ' + m.text().slice(0, 160)) })
page.on('response', (r) => {
  if (r.url().includes('/api/certificate-exports/preview')) previewResponses.push({ status: r.status(), url: r.url() })
})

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

await login()
async function login() {
  await page.goto(FRONT + '/#/login', { waitUntil: 'networkidle' })
  await page.waitForTimeout(300)
  const inputs = page.locator('.cm-login-card input')
  await inputs.nth(0).fill('admin')
  await inputs.nth(1).fill(INIT_PWD)
  await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
  await page.waitForTimeout(500)
  if (page.url().includes('change-password')) {
    const pwds = page.locator('input[type="password"]')
    await pwds.nth(0).fill(INIT_PWD)
    await pwds.nth(1).fill(NEW_PWD)
    await pwds.nth(2).fill(NEW_PWD)
    await page.locator('button').filter({ hasText: '确认修改并重新登录' }).click()
    await page.waitForTimeout(500)
  }
  await inputs.nth(0).fill('admin')
  await inputs.nth(1).fill(NEW_PWD)
  await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
  await page.waitForTimeout(500)
}

try {
  ck('管理员登录', page.url().includes('dashboard'))
  const me = (await api('/api/auth/me')).data.data
  const rootDept = me.dept.id
  const secondRoot = (await api('/api/departments', { method: 'POST', body: { name: 'A22E2E第二顶级', parent_id: null } })).data.data
  const secondChild = (await api('/api/departments', { method: 'POST', body: { name: 'A22E2E第二顶级子部门', parent_id: secondRoot.id } })).data.data
  const childDept = (await api('/api/departments', { method: 'POST', body: { name: 'A22E2E子部门', parent_id: rootDept } })).data.data
  const grandChild = (await api('/api/departments', { method: 'POST', body: { name: 'A22E2E研发小组', parent_id: childDept.id } })).data.data
  ck('准备多个顶级与多级子部门', !!secondRoot?.id && !!secondChild?.id && !!childDept?.id && !!grandChild?.id)

  const future = new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10)
  const past = new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10)
  const mkCred = (body) => api('/api/credentials', { method: 'POST', body: {
    owner_user_id: me.id, owner_dept_id: rootDept, expiry_date: future, ...body
  } })
  const cJpg = (await mkCred({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A22E2E高新证书', owner_dept_id: grandChild.id })).data.data
  const cPdf = (await mkCred({ category: 'QUALIFICATION', subcategory: 'SYSTEM_CERT', name: 'A22E2E营业执照', owner_dept_id: grandChild.id })).data.data
  const cOther = (await mkCred({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A22E2E其他部门证照', owner_dept_id: rootDept })).data.data
  const cExpired = (await mkCred({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A22E2E过期资质', expiry_date: past })).data.data
  const cNoFile = (await mkCred({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A22E2E无附件证照' })).data.data

  // 生成真实 PNG 与 2 页 PDF，通过浏览器 FormData 上传
  const createAssets = async () => page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 420; c.height = 280
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 420, 280)
    ctx.fillStyle = '#1d4ed8'; ctx.font = 'bold 24px sans-serif'; ctx.fillText('A22E2E 高新证书', 20, 80)
    const pngB64 = c.toDataURL('image/png').split(',')[1]
    return { pngB64 }
  })
  const { pngB64 } = await createAssets()
  const upload = async (credId, b64, fileName, mime) => page.evaluate(async ({ credId, b64, fileName, mime }) => {
    const bin = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0))
    const fd = new FormData(); fd.append('file', new Blob([bin], { type: mime }), fileName)
    const res = await fetch(`/api/files/credential/${credId}`, { method: 'POST', headers: { 'X-Requested-With': 'XMLHttpRequest' }, body: fd })
    return { status: res.status, data: await res.json() }
  }, { credId, b64, fileName, mime })
  // 2 页 PDF 由 Node 侧生成后传入
  const pdfDoc = await PDFDocument.create()
  for (const p of [1, 2]) {
    const c = createCanvas(400, 540)
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 400, 540)
    ctx.fillStyle = '#b91c1c'; ctx.font = 'bold 28px sans-serif'; ctx.fillText(`A22E2E PDF Page ${p}`, 20, 90)
    const img = await pdfDoc.embedPng(c.toBuffer('image/png'))
    const pg = pdfDoc.addPage([400, 540]); pg.drawImage(img, { x: 0, y: 0, width: 400, height: 540 })
  }
  const pdfB64 = Buffer.from(await pdfDoc.save()).toString('base64')
  const upJpg = await upload(cJpg.id, pngB64, '高新证书.png', 'image/png')
  const upPdf = await upload(cPdf.id, pdfB64, '营业执照-两页.pdf', 'application/pdf')
  const upExpired = await upload(cExpired.id, pngB64, '过期资质.png', 'image/png')
  ck('准备图片/两页 PDF/过期附件', upJpg.status === 200 && upPdf.status === 200 && upExpired.status === 200)

  await page.goto(FRONT + '/#/import-export/certificate-exports/new', { waitUntil: 'networkidle' })
  await page.waitForTimeout(700)

  // ---------- 水印内容与项目信息同源（alpha.23 起移除自由文本输入） ----------
  const wmCard = page.locator('.cm-export-left .cm-card').nth(1)
  const wmText = await txt('.cm-export-left')
  const autoChecks = wmCard.locator('.cm-wm-checks .el-checkbox')
  const autoLabels = await autoChecks.allTextContents()
  ck('水印配置无自由文本框与两段说明，默认勾选项目名称与项目用途',
    !wmText.includes('水印文字') && !wmText.includes('自由填写任意文字')
    && !wmText.includes('勾选后由后端') && !wmText.includes('{项目名}')
    && autoLabels.join('/') === '项目名称/项目用途/日期/操作人'
    && (await autoChecks.locator('.el-checkbox__input.is-checked').count()) === 2,
    autoLabels.join('/'))
  ck('水印配置含字号、整体缩放、颜色与启用水印开关',
    (await wmCard.locator('.el-slider').count()) === 5
    && (await wmCard.locator('.el-color-picker').count()) === 1
    && (await wmCard.locator('.el-switch').count()) === 2)

  // ---------- 问题二：完整部门树筛选 ----------
  const deptSelect = page.locator('.cm-export-filters .cm-dept-tree-select')
  await deptSelect.click()
  await page.waitForTimeout(400)
  const popper = page.locator('.el-popper.cm-dept-tree-popper:visible').first()
  const visibleItems = await popper.locator('.el-select-dropdown__item:visible').allTextContents()
  const popperBox1920 = await popper.boundingBox().catch(() => null)
  ck('部门树下拉包含多个顶级与可展开子级',
    visibleItems.some((t) => t.includes('A22E2E第二顶级')) && visibleItems.some((t) => t.includes('总部'))
    && (await popper.textContent()).includes('A22E2E研发小组'),
    visibleItems.join(' | ').slice(0, 160))
  ck('1920 下部门树下拉不溢出视口',
    !!popperBox1920 && popperBox1920.x >= 0 && popperBox1920.x + popperBox1920.width <= 1921,
    JSON.stringify(popperBox1920))
  const expandNode = (label) => popper.locator('.el-tree-node__content')
    .filter({ hasText: label })
    .first().locator('.el-tree-node__expand-icon:not(.is-leaf)')
  await expandNode('A22E2E第二顶级').click()
  await page.waitForTimeout(250)
  ck('第二个顶级部门可展开且子级可见（手风琴行为）',
    (await popper.locator('.el-tree-node.is-expanded', { hasText: 'A22E2E第二顶级' }).count()) >= 1
    && (await popper.locator('.el-select-dropdown__item:visible').filter({ hasText: 'A22E2E第二顶级子部门' }).count()) >= 1)
  await expandNode('总部').click()
  await page.waitForTimeout(250)
  await expandNode('A22E2E子部门').click()
  await page.waitForTimeout(250)
  ck('子级部门可继续展开',
    (await popper.locator('.el-tree-node.is-expanded', { hasText: 'A22E2E子部门' }).count()) >= 1
    && (await popper.locator('.el-select-dropdown__item:visible').filter({ hasText: 'A22E2E研发小组' }).count()) >= 1)
  await popper.locator('.el-select-dropdown__item:visible').filter({ hasText: 'A22E2E研发小组' }).first().click()
  await page.waitForTimeout(600)
  const rows = page.locator('.cm-export-left .el-table').first().locator('.el-table__body tbody tr')
  const filteredText = await txt('.cm-export-left .el-table')
  ck('选择子部门后候选列表按部门过滤（精确匹配研发小组）',
    filteredText.includes('A22E2E高新证书') && filteredText.includes('A22E2E营业执照')
    && !filteredText.includes('A22E2E其他部门证照'), `rows=${await rows.count()}`)
  await deptSelect.locator('.el-select__clear').click()
  await page.waitForTimeout(500)
  ck('部门筛选支持清空并恢复全部候选', (await txt('.cm-export-left .el-table')).includes('A22E2E其他部门证照'))

  // 1366 视口下拉不溢出不被遮挡
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.waitForTimeout(250)
  await deptSelect.click()
  await page.waitForTimeout(350)
  const popper1366 = await page.locator('.el-popper.cm-dept-tree-popper:visible').first().boundingBox().catch(() => null)
  ck('1366 下部门树下拉不溢出视口',
    !!popper1366 && popper1366.x >= 0 && popper1366.x + popper1366.width <= 1367, JSON.stringify(popper1366))
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.waitForTimeout(250)

  // ---------- 无附件禁选、过期二次确认 ----------
  const noFileRow = rows.filter({ hasText: 'A22E2E无附件证照' })
  ck('无附件证照禁选', (await noFileRow.locator('.el-checkbox.is-disabled').count()) === 1)

  // ---------- 问题一：JPG 与 PDF 单页预览 ----------
  const jpgRow = rows.filter({ hasText: 'A22E2E高新证书' })
  await jpgRow.locator('.el-checkbox').click()
  await page.waitForTimeout(700)
  const img1 = page.locator('.cm-export-preview img')
  const jpgSrc = await img1.getAttribute('src').catch(() => '')
  const naturalW = await img1.evaluate((el) => el.naturalWidth).catch(() => 0)
  ck('勾选 JPG 证照后同源水印预览正常出现',
    !!jpgSrc && jpgSrc.startsWith('blob:') && naturalW > 0 && (await txt('.el-message')).indexOf('服务内部错误') < 0,
    `src=${jpgSrc.slice(0, 28)} w=${naturalW}`)

  const pdfRow = rows.filter({ hasText: 'A22E2E营业执照' })
  await pdfRow.locator('.el-checkbox').click()
  await page.waitForTimeout(500)
  // 切换到 PDF 附件预览
  await page.locator('.cm-preview-head .el-select').click()
  await page.waitForTimeout(250)
  await page.locator('.el-select-dropdown:visible .el-select-dropdown__item').filter({ hasText: 'A22E2E营业执照' }).click()
  await page.waitForTimeout(700)
  const pager1 = await txt('.cm-preview-pager')
  const pdfSrc1 = await img1.getAttribute('src').catch(() => '')
  await page.locator('.cm-preview-pager button').filter({ hasText: '下一页' }).click()
  await page.waitForTimeout(700)
  const pager2 = await txt('.cm-preview-pager')
  const pdfSrc2 = await img1.getAttribute('src').catch(() => '')
  ck('PDF 单页预览正常且可翻页（不整份渲染）',
    pager1.includes('第 1 / 2 页') && pager2.includes('第 2 / 2 页') && !!pdfSrc1 && !!pdfSrc2 && pdfSrc1 !== pdfSrc2,
    `${pager1} → ${pager2}`)

  // ---------- 项目信息变更与参数调整实时刷新 ----------
  const beforeCount = previewResponses.length
  const infoCard = page.locator('.cm-export-left .cm-card').nth(0)
  await infoCard.locator('input').nth(0).fill('A22E2E投标项目')
  await infoCard.locator('input').nth(1).fill('XX项目投标')
  await page.waitForTimeout(600)
  ck('填写项目名称/用途触发水印预览刷新且无 500',
    previewResponses.length > beforeCount && previewResponses.every((r) => r.status === 200),
    `requests=${previewResponses.length - beforeCount}`)
  const srcBeforeSliders = await img1.getAttribute('src').catch(() => '')
  for (const slider of [0, 1, 2, 3, 4]) {
    await wmCard.locator('.el-slider__button-wrapper').nth(slider).focus()
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(400)
  }
  const srcAfterSliders = await img1.getAttribute('src').catch(() => '')
  ck('调整字号/缩放/透明度/角度/密度后预览实时刷新',
    srcAfterSliders !== srcBeforeSliders && previewResponses.every((r) => r.status === 200),
    `before=${srcBeforeSliders.slice(0, 24)} after=${srcAfterSliders.slice(0, 24)}`)

  await infoCard.locator('input').nth(0).fill('仅用于{测试}|投标&特殊<>字符')
  await page.waitForTimeout(600)
  ck('项目名称含花括号/竖线/特殊字符不触发预览错误',
    previewResponses.every((r) => r.status === 200) && !String(await txt('.el-message')).includes('服务内部错误')
    && !!(await img1.getAttribute('src').catch(() => '')),
    `last=${previewResponses[previewResponses.length - 1]?.status}`)
  await infoCard.locator('input').nth(0).fill('A22E2E投标项目')

  // 取消用途、勾选日期
  await autoChecks.nth(1).click()
  await autoChecks.nth(2).click()
  await page.waitForTimeout(600)
  ck('调整水印内容勾选（项目名+日期）后预览仍正常',
    (await autoChecks.locator('.el-checkbox__input.is-checked').count()) === 2
    && previewResponses.every((r) => r.status === 200))

  // 过期证照二次确认名称正确（不出现 undefined）
  const expiredRow = rows.filter({ hasText: 'A22E2E过期资质' })
  await expiredRow.locator('.el-checkbox').click()
  await page.waitForTimeout(300)
  const confirmText = await txt('.el-message-box:visible')
  ck('过期证照二次确认显示正确名称',
    confirmText.includes('A22E2E过期资质') && !confirmText.includes('undefined'), confirmText.slice(0, 100))
  if (await page.locator('.el-message-box:visible button').filter({ hasText: '已知悉并勾选' }).count()) {
    await page.locator('.el-message-box:visible button').filter({ hasText: '已知悉并勾选' }).click()
  }
  await page.waitForTimeout(400)
  ck('已选清单标注【已过期】', (await txt('.cm-export-left')).includes('【已过期】'))

  // ---------- 草稿保存与刷新恢复 ----------
  await page.locator('.cm-export-actions button').filter({ hasText: '保存草稿' }).click()
  await page.waitForTimeout(700)
  const pid = Number(page.url().match(/certificate-exports\/(\d+)\/edit/)?.[1] || 0)
  const draft = (await api(`/api/certificate-exports/${pid}`)).data.data
  ck('草稿保存水印内容勾选与字号/缩放/颜色字段',
    pid > 0 && draft.watermarkConfig.text === ''
    && draft.watermarkConfig.appendProjectName === true && draft.watermarkConfig.appendPurpose === false
    && draft.watermarkConfig.appendDate === true
    && draft.watermarkConfig.fontSize > 18 && draft.watermarkConfig.scale > 1
    && /^#[0-9A-F]{6}$/.test(draft.watermarkConfig.color),
    JSON.stringify(draft.watermarkConfig))
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForTimeout(700)
  ck('刷新后水印内容与项目信息恢复',
    (await autoChecks.locator('.el-checkbox__input.is-checked').count()) === 2
    && (await page.locator('.cm-export-left input').nth(0).inputValue()) === 'A22E2E投标项目')

  // ---------- 生成并打包 ----------
  await page.locator('.cm-export-actions button').filter({ hasText: '生成并打包' }).click()
  await page.waitForTimeout(1600)
  const actionText = await txt('.cm-export-actions')
  ck('生成打包成功并展示下载入口', actionText.includes('已生成') && actionText.includes('下载'), actionText.slice(0, 140))
  const finalProject = (await api(`/api/certificate-exports/${pid}`)).data.data
  ck('生成状态 COMPLETED 且输出包存在', finalProject.status === 'COMPLETED' && finalProject.outputExists === true)

  ck('全程预览请求均为 200 且无未捕获页面异常',
    previewResponses.length > 0 && previewResponses.every((r) => r.status === 200) && errors.length === 0,
    `previews=${previewResponses.length} errors=${errors.join(' | ').slice(0, 200)}`)

  console.log(`\n==== Alpha 22 证照导出 E2E：${pass} passed / ${fail} failed ====`)
  await browser.close()
  process.exit(fail ? 1 : 0)
} catch (e) {
  console.error('E2E 异常：', e)
  console.log(`\n==== Alpha 22 证照导出 E2E：${pass} passed / ${fail} failed ====`)
  await browser.close()
  process.exit(1)
}
