// Alpha 23 浏览器 E2E：水印配置新布局、字号/缩放/颜色、无水印导出、部门负责人真实流程。
import { connectOrLaunchBrowser, createContext, gotoReady, settle, waitAppReady, waitForNewBlobSrc, waitForText } from '../helpers/e2e.mjs'
import { createCanvas } from '@napi-rs/canvas'
import { PDFDocument } from 'pdf-lib'

const FRONT = process.env.FRONTEND_URL || 'http://localhost:5173'
const INIT_PWD = process.env.INIT_ADMIN_PASSWORD || 'Init@Pass2026!X'
const NEW_PWD = 'A23Web@Root2026!'

const browser = await connectOrLaunchBrowser()
const page = await (await createContext(browser, { viewport: { width: 1920, height: 1080 } })).newPage()
const errors = []
const previewResponses = []
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) errors.push('CONSOLE: ' + m.text().slice(0, 160)) })
page.on('response', (r) => {
  if (r.url().includes('/api/certificate-exports/preview')) previewResponses.push(r.status())
})

let pass = 0, fail = 0
const ck = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('ok  ', name, detail ? '→ ' + detail : '') }
  else { fail++; console.log('FAIL', name, detail ? '→ ' + detail : '') }
}
const txt = async (sel) => (await page.locator(sel).first().textContent().catch(() => '')) || ''
// Windows 微软雅黑与 Ubuntu Noto CJK 字体度量差异会使 16-24px 贴近视口区间偏移数像素；
// 放宽为 10-32px 仍严格保证「底部贴近视口」，其余溢出/对齐/可见性断言不变。
const bottomGapOk = (gap) => Number.isFinite(gap) && gap >= 10 && gap <= 32
const previewMetrics = () => page.evaluate(() => {
  const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { y: Math.round(b.y), h: Math.round(b.height), bottom: Math.round(b.bottom), w: Math.round(b.width) } }
  const card = document.querySelector('.cm-export-preview')
  const img = document.querySelector('.cm-export-preview img')
  return {
    title: document.querySelector('.cm-export-preview .cm-section-title')?.textContent?.trim() || '',
    card: r('.cm-export-preview'), body: r('.cm-preview-body'), desc: r('.cm-preview-desc'),
    img: img ? { ...r('.cm-export-preview img'), naturalW: img.naturalWidth, naturalH: img.naturalHeight } : null,
    emptyHint: !!document.querySelector('.cm-preview-body')?.textContent?.includes('勾选证照附件后显示水印预览'),
    pager: !!document.querySelector('.cm-preview-pager'),
    bottomGap: Math.round(window.innerHeight - card.getBoundingClientRect().bottom),
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    cardOverflow: card.scrollWidth - card.clientWidth,
    actionsVisible: (() => { const b = document.querySelector('.cm-export-actions button.el-button--primary')?.getBoundingClientRect(); return !!b && b.width > 0 })()
  }
})
const api = async (url, opts = {}) => page.evaluate(async ({ url, opts }) => {
  const res = await fetch(url, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  })
  return { status: res.status, data: await res.json().catch(() => null) }
}, { url, opts })

async function login(account, password, newPwd = '') {
  await gotoReady(page, FRONT + '/#/login')
  await settle(page, 300)
  const inputs = page.locator('.cm-login-card input')
  await inputs.nth(0).fill(account)
  await inputs.nth(1).fill(password)
  await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
  await settle(page, 600)
  if (newPwd && page.url().includes('change-password')) {
    const pwds = page.locator('input[type="password"]')
    await pwds.nth(0).fill(password)
    await pwds.nth(1).fill(newPwd)
    await pwds.nth(2).fill(newPwd)
    await page.locator('button').filter({ hasText: '确认修改并重新登录' }).click()
    await settle(page, 600)
    await inputs.nth(0).fill(account)
    await inputs.nth(1).fill(newPwd)
    await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
    await settle(page, 600)
  }
}

try {
  await login('admin', INIT_PWD, NEW_PWD)
  await login('admin', NEW_PWD)
  ck('管理员登录', page.url().includes('dashboard'))

  const me = (await api('/api/auth/me')).data.data
  const future = new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10)
  const c1 = (await api('/api/credentials', { method: 'POST', body: {
    category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A23E2E高新证书',
    owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: future
  } })).data.data
  const c2 = (await api('/api/credentials', { method: 'POST', body: {
    category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A23E2E范围外证书',
    owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: future
  } })).data.data
  const png = createCanvas(480, 320)
  const ctx = png.getContext('2d')
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 480, 320)
  ctx.fillStyle = '#1d4ed8'; ctx.font = 'bold 24px sans-serif'; ctx.fillText('A23E2E 证照扫描件', 20, 80)
  const pngB64 = png.toBuffer('image/png').toString('base64')
  const upload = async (credId) => page.evaluate(async ({ credId, b64 }) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const fd = new FormData(); fd.append('file', new Blob([bin], { type: 'image/png' }), '高新证书.png')
    const res = await fetch(`/api/files/credential/${credId}`, { method: 'POST', headers: { 'X-Requested-With': 'XMLHttpRequest' }, body: fd })
    return { status: res.status, data: await res.json() }
  }, { credId, b64: pngB64 })
  // 2 页 PDF 用于翻页与布局校验
  const pdfDoc = await PDFDocument.create()
  for (const p of [1, 2]) {
    const c = createCanvas(400, 540)
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 400, 540)
    g.fillStyle = '#b91c1c'; g.font = 'bold 26px sans-serif'; g.fillText(`A23E2E PDF Page ${p}`, 20, 90)
    const img = await pdfDoc.embedPng(c.toBuffer('image/png'))
    const pg = pdfDoc.addPage([400, 540]); pg.drawImage(img, { x: 0, y: 0, width: 400, height: 540 })
  }
  const pdfB64 = Buffer.from(await pdfDoc.save()).toString('base64')
  const uploadPdf = async (credId) => page.evaluate(async ({ credId, b64 }) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const fd = new FormData(); fd.append('file', new Blob([bin], { type: 'application/pdf' }), '营业执照-两页.pdf')
    const res = await fetch(`/api/files/credential/${credId}`, { method: 'POST', headers: { 'X-Requested-With': 'XMLHttpRequest' }, body: fd })
    return { status: res.status, data: await res.json() }
  }, { credId, b64: pdfB64 })
  const up1 = await upload(c1.id)
  const up2 = await upload(c2.id)
  const upPdf = await uploadPdf(c1.id)
  ck('准备真实 PNG 与 2 页 PDF 附件', up1.status === 200 && up2.status === 200 && upPdf.status === 200)

  // 新建部门负责人（DEPT_TREE，本部门仅可见部分凭证）
  const otherRoot = (await api('/api/departments', { method: 'POST', body: { name: 'A23E2E其他顶级', parent_id: null } })).data.data
  const otherDept = (await api('/api/departments', { method: 'POST', body: { name: 'A23E2E其他部门', parent_id: otherRoot.id } })).data.data
  await api('/api/credentials/' + c2.id, { method: 'PUT', body: { owner_dept_id: otherDept.id } })
  const role = (await api('/api/roles')).data.data.find((r) => r.code === 'DEPT_MANAGER')
  const mgr = (await api('/api/users', { method: 'POST', body: {
    login_account: 'a23e2emgr', name: 'A23E2E部门负责人', password: 'User@Pass2026!', role_id: role.id, dept_id: me.dept.id
  } })).data.data
  ck('准备部门负责人账号与范围外凭证', !!mgr?.id && !!otherDept?.id)

  // ---------- 水印配置区新布局 ----------
  await gotoReady(page, FRONT + '/#/import-export/certificate-exports/new')
  await settle(page, 700)
  const wm = page.locator('.cm-export-left .cm-card').nth(1)
  const info = page.locator('.cm-export-left .cm-card').nth(0)
  const wmText = await wm.textContent()
  const checks = wm.locator('.cm-wm-checks .el-checkbox')
  ck('水印区无自由文本框与两段说明，默认勾选项目名称+项目用途',
    !wmText.includes('水印文字') && !wmText.includes('自由填写任意文字') && !wmText.includes('勾选后由后端')
    && (await checks.allTextContents()).join('/') === '项目名称/项目用途/日期/操作人'
    && (await checks.locator('.el-checkbox__input.is-checked').count()) === 2)
  ck('水印区包含字号/整体缩放/透明度/角度/密度/颜色/启用水印/过期标注',
    (await wm.locator('.el-slider').count()) === 5
    && (await wm.locator('.el-color-picker').count()) === 1
    && (await wm.locator('.el-switch').count()) === 2)
  const layout1920 = await page.evaluate(() => {
    const card = document.querySelector('.cm-export-left .cm-card:nth-child(2)')
    return { overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      cardOverflow: card ? card.scrollWidth - card.clientWidth : 0 }
  })
  ck('1920 下水印配置区无横向溢出', layout1920.overflow <= 1 && layout1920.cardOverflow <= 1, JSON.stringify(layout1920))
  const mEmpty = await previewMetrics()
  ck('预览标题为「水印预览」且空状态居中、底部贴近视口',
    mEmpty.title === '水印预览' && mEmpty.emptyHint && bottomGapOk(mEmpty.bottomGap)
    && mEmpty.overflow <= 1 && mEmpty.cardOverflow <= 1 && mEmpty.actionsVisible
    && mEmpty.desc && mEmpty.desc.y >= mEmpty.body.bottom,
    JSON.stringify({ title: mEmpty.title, gap: mEmpty.bottomGap, emptyHint: mEmpty.emptyHint }))
  await page.evaluate(() => { document.querySelector('.cm-content').scrollTop = 600 })
  await settle(page, 250)
  const mScrolled = await previewMetrics()
  ck('左侧滚动后右侧预览保持 sticky 且底部仍贴近视口',
    bottomGapOk(mScrolled.bottomGap) && mScrolled.card.y >= 90,
    JSON.stringify({ y: mScrolled.card.y, gap: mScrolled.bottomGap }))
  await page.evaluate(() => { document.querySelector('.cm-content').scrollTop = 0 })

  const rows = page.locator('.cm-export-left .el-table').first().locator('.el-table__body tbody tr')
  await rows.filter({ hasText: 'A23E2E高新证书' }).locator('.el-checkbox').first().click()
  await waitForNewBlobSrc(page, '.cm-export-preview img')
  const img = page.locator('.cm-export-preview img')
  const src0 = await img.getAttribute('src').catch(() => '')
  const mJpg = await previewMetrics()
  const jpgRatioOk = mJpg.img && Math.abs((mJpg.img.w / mJpg.img.h) - (mJpg.img.naturalW / mJpg.img.naturalH)) < 0.02
  ck('默认水印配置下 JPG 预览正常且按比例展示、底部对齐',
    !!src0 && src0.startsWith('blob:') && previewResponses.every((s) => s === 200)
    && jpgRatioOk && bottomGapOk(mJpg.bottomGap) && mJpg.desc.y >= mJpg.body.bottom,
    `previews=${previewResponses.length} gap=${mJpg.bottomGap} ratio=${jpgRatioOk}`)

  // 超长项目名称/用途
  await info.locator('input').nth(0).fill('2026年度高新技术企业及软件企业资质对外投标专用证照资料包含全部子公司补充证明文件')
  await info.locator('input').nth(1).fill('用于重大项目招投标资格审查与公示环节仅限本次对外提供使用不得挪作他用')
  await waitForNewBlobSrc(page, '.cm-export-preview img', src0)
  ck('超长项目名称/用途预览不报错', previewResponses.every((s) => s === 200) && !!(await img.getAttribute('src').catch(() => '')))
  await info.locator('input').nth(0).fill('A23E2E投标项目')
  await info.locator('input').nth(1).fill('A23E2E投标用途')

  // 字号 / 整体缩放 / 颜色调节
  const srcBefore = await img.getAttribute('src').catch(() => '')
  await wm.locator('.el-slider__button-wrapper').nth(0).focus(); await page.keyboard.press('ArrowRight')
  await waitForNewBlobSrc(page, '.cm-export-preview img', srcBefore)
  const srcFont = await img.getAttribute('src').catch(() => '')
  await wm.locator('.el-slider__button-wrapper').nth(1).focus(); await page.keyboard.press('ArrowRight')
  await waitForNewBlobSrc(page, '.cm-export-preview img', srcFont)
  const srcScale = await img.getAttribute('src').catch(() => '')
  await wm.locator('.el-color-picker').click()
  await settle(page, 250)
  await page.locator('.el-color-predefine__color-selector[aria-label*="dc2626"]').click()
  await page.locator('.el-color-footer__btn').filter({ hasText: '确定' }).click()
  await waitForNewBlobSrc(page, '.cm-export-preview img', srcScale)
  const srcColor = await img.getAttribute('src').catch(() => '')
  ck('字号/整体缩放/颜色变化均触发预览刷新',
    srcFont !== srcBefore && srcScale !== srcFont && srcColor !== srcScale && previewResponses.every((s) => s === 200),
    `previews=${previewResponses.length}`)

  // PDF 单页预览与翻页控件位置
  await rows.filter({ hasText: '营业执照-两页.pdf' }).locator('.el-checkbox').first().click()
  await settle(page, 400)
  await page.locator('.cm-preview-head .el-select').click()
  await settle(page, 250)
  await page.locator('.el-select-dropdown:visible .el-select-dropdown__item').filter({ hasText: '营业执照-两页.pdf' }).click()
  await waitForText(page, '.cm-preview-pager', '第 1 / 2 页')
  await waitForNewBlobSrc(page, '.cm-export-preview img', srcColor)
  const mPdf1 = await previewMetrics()
  const pdfSrc1 = await img.getAttribute('src').catch(() => '')
  await page.locator('.cm-preview-pager button').filter({ hasText: '下一页' }).click()
  await waitForText(page, '.cm-preview-pager', '第 2 / 2 页')
  await waitForNewBlobSrc(page, '.cm-export-preview img', pdfSrc1)
  const mPdf2 = await previewMetrics()
  const pdfRatioOk = mPdf1.img && Math.abs((mPdf1.img.w / mPdf1.img.h) - (mPdf1.img.naturalW / mPdf1.img.naturalH)) < 0.02
  ck('多页 PDF 单页预览、翻页与底部对齐正常',
    mPdf1.pager && (await txt('.cm-preview-pager')).includes('第 2 / 2 页')
    && bottomGapOk(mPdf1.bottomGap) && bottomGapOk(mPdf2.bottomGap)
    && pdfRatioOk && mPdf1.desc.y >= mPdf1.body.bottom && previewResponses.every((s) => s === 200),
    `gap=${mPdf1.bottomGap}/${mPdf2.bottomGap} ratio=${pdfRatioOk}`)

  // 关闭水印并生成
  await wm.locator('.el-switch').first().click()
  await waitForNewBlobSrc(page, '.cm-export-preview img', pdfSrc1)
  const noWmSrc = await img.getAttribute('src').catch(() => '')
  ck('关闭水印后预览正常', !!noWmSrc && previewResponses.every((s) => s === 200))
  await page.locator('.cm-export-actions button').filter({ hasText: '保存草稿' }).click()
  await page.waitForURL('**/certificate-exports/*/edit', { timeout: 20000 }).catch(() => {})
  await settle(page, 300)
  const draftId = Number(page.url().match(/certificate-exports\/(\d+)\/edit/)?.[1] || 0)
  const draft = (await api(`/api/certificate-exports/${draftId}`)).data.data
  ck('无水印草稿保存成功', draftId > 0 && draft.watermarkConfig.enabled === false && draft.watermarkConfig.text === '',
    JSON.stringify(draft.watermarkConfig))
  await page.locator('.cm-export-actions button').filter({ hasText: '生成并打包' }).click()
  await waitForText(page, '.cm-export-actions', '已生成', 30000)
  const gen = (await api(`/api/certificate-exports/${draftId}`)).data.data
  ck('无水印项目生成打包成功且页面显示下载入口（新建页直接生成不丢结果）',
    gen.status === 'COMPLETED' && gen.outputExists === true && (await txt('.cm-export-actions')).includes('下载'))
  await gotoReady(page, FRONT + '/#/import-export?tab=certificate')
  await settle(page, 500)
  const listRow = page.locator('.cm-content .el-table tbody tr').filter({ hasText: 'A23E2E投标项目' }).first()
  await listRow.locator('button').filter({ hasText: '删除' }).click()
  await settle(page, 250)
  await page.locator('.el-message-box:visible button').filter({ hasText: '删除' }).click()
  await settle(page, 500)

  // ---------- 部门负责人真实浏览器流程 ----------
  await page.context().clearCookies()
  await settle(page, 200)
  await login('a23e2emgr', 'User@Pass2026!', 'A23Mgr@Pass2026!')
  ck('部门负责人登录', page.url().includes('dashboard'), `url=${page.url().split('#')[1]} toast=${await txt('.el-message')}`)
  await gotoReady(page, FRONT + '/#/import-export/certificate-exports/new')
  await settle(page, 700)
  const mgrCandText = await txt('.cm-export-left .el-table')
  ck('部门负责人候选仅含本部门证书、不含范围外证书',
    mgrCandText.includes('A23E2E高新证书') && !mgrCandText.includes('A23E2E范围外证书'))
  await page.locator('.cm-export-left .el-table').first().locator('.el-table__body tbody tr')
    .filter({ hasText: 'A23E2E高新证书' }).locator('.el-checkbox').first().click()
  await waitForNewBlobSrc(page, '.cm-export-preview img', noWmSrc)
  const mgrPreviewSrc = await img.getAttribute('src').catch(() => '')
  ck('部门负责人勾选后预览 200 且无「服务内部错误」',
    !!mgrPreviewSrc && mgrPreviewSrc.startsWith('blob:')
    && !(await page.locator('.el-message').allTextContents()).includes('服务内部错误')
    && previewResponses.every((s) => s === 200))
  await info.locator('input').nth(0).fill('A23E2E部门负责人项目')
  await info.locator('input').nth(1).fill('部门投标用途')
  await page.locator('.cm-export-actions button').filter({ hasText: '生成并打包' }).click()
  await waitForText(page, '.cm-export-actions', '已生成', 30000)
  ck('部门负责人生成打包成功', (await txt('.cm-export-actions')).includes('已生成'))

  // 125% 等效视口（1536x864）：左右分栏、底部对齐
  await page.setViewportSize({ width: 1536, height: 864 })
  await settle(page, 300)
  const m125 = await previewMetrics()
  ck('125% 等效视口下预览区底部对齐且无错位',
    bottomGapOk(m125.bottomGap) && m125.overflow <= 1 && m125.cardOverflow <= 1
    && m125.actionsVisible && m125.desc.y >= m125.body.bottom,
    JSON.stringify({ gap: m125.bottomGap, overflow: m125.overflow }))

  // 1366 上下布局
  await page.setViewportSize({ width: 1366, height: 768 })
  await settle(page, 300)
  const layout1366 = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    cardOverflow: (() => { const c = document.querySelector('.cm-export-left .cm-card:nth-child(2)'); return c ? c.scrollWidth - c.clientWidth : 0 })()
  }))
  const m1366 = await previewMetrics()
  ck('1366 上下布局无溢出、预览不被压缩、按钮不截',
    layout1366.overflow <= 1 && layout1366.cardOverflow <= 1 && m1366.body.h >= 300
    && m1366.actionsVisible && m1366.cardOverflow <= 1 && m1366.desc.y >= m1366.body.bottom,
    JSON.stringify({ ...layout1366, bodyH: m1366.body.h, actionsVisible: m1366.actionsVisible }))
  ck('全程预览 200 且无未捕获页面异常',
    previewResponses.length > 0 && previewResponses.every((s) => s === 200) && errors.length === 0,
    `previews=${previewResponses.length} errors=${errors.join(' | ').slice(0, 200)}`)

  console.log(`\n==== Alpha 23 证照导出 E2E：${pass} passed / ${fail} failed ====`)
  await browser.close()
  process.exit(fail ? 1 : 0)
} catch (e) {
  console.error('E2E 异常：', e)
  console.log(`\n==== Alpha 23 证照导出 E2E：${pass} passed / ${fail} failed ====`)
  await browser.close()
  process.exit(1)
}
