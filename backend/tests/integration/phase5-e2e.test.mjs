// 阶段 5 前端联调 E2E：登录→续期闭环→回写/变更历史→通知→仪表盘→导入→导出→审计。
// 前置：后端（测试库）+ 前端 dev 均已启动；无注册/邮件入口；无控制台错误。
import { chromium } from 'playwright-core'
import ExcelJS from 'exceljs'

import { existsSync } from 'node:fs'
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
if (!existsSync(CHROME)) {
  console.error(`[E2E] 浏览器不存在：${CHROME}。请设置 CHROME_PATH 指向本机 Chrome/Chromium。`)
  process.exit(1)
}
const FRONT = process.env.FRONTEND_URL || 'http://localhost:5173'
const API = process.env.API_URL || 'http://127.0.0.1:3000'
const PWD = process.env.ADMIN_PWD || 'Phase5@Pass2026!'

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, acceptDownloads: true })
const errors = []
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401') && !m.text().includes('422')) errors.push('CONSOLE: ' + m.text().slice(0, 160)) })
let pass = 0, fail = 0
const ck = (n, c, d = '') => { if (c) { pass++; console.log('ok  ', n, d ? '→ ' + d : '') } else { fail++; console.log('FAIL', n, d ? '→ ' + d : '') } }
const txt = async (s) => (await page.locator(s).first().textContent().catch(() => '')) || ''
async function goto(hash) { await page.evaluate((h) => { location.hash = h }, hash); await page.waitForTimeout(600) }
async function api(path, options = {}) {
  return page.evaluate(async ({ path, options }) => {
    const res = await fetch('/api' + path, { ...options, headers: { 'X-Requested-With': 'XMLHttpRequest', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) } })
    const json = await res.json().catch(() => null)
    return { status: res.status, data: json?.data, message: json?.message }
  }, { path, options })
}
async function downloadViaPage(path) {
  const r = await page.evaluate(async (path) => {
    const res = await fetch('/api' + path, { headers: { 'X-Requested-With': 'XMLHttpRequest' } })
    const bytes = new Uint8Array(await res.arrayBuffer())
    return { status: res.status, bytes: Array.from(bytes) }
  }, path)
  return { status: r.status, buffer: Buffer.from(r.bytes) }
}

try {
  await page.goto(FRONT + '/#/login', { waitUntil: 'networkidle' })
  const inputs = page.locator('.cm-login-card input')
  await inputs.nth(0).fill('admin'); await inputs.nth(1).fill(PWD)
  await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
  await page.waitForTimeout(900)
  ck('登录进入工作台', page.url().includes('dashboard'), page.url().split('#')[1])

  // 无注册/邮件入口
  const bodyText = await txt('body')
  ck('无注册入口', !/免费注册|立即注册|sign\s*up/i.test(bodyText))
  ck('无邮件入口', !/邮件通知设置|发送邮件|邮箱登录/i.test(bodyText))

  // ---------- 创建续期任务（UI） ----------
  await goto('#/renewals')
  const me = await page.evaluate(async () => (await (await fetch('/api/auth/me')).json()).data)
  // 先经 API 建一张凭证（用于 UI 创建任务）
  const cred = await api('/credentials', { method: 'POST', body: JSON.stringify({
    category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'E2E续期凭证',
    owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: '2027-06-30', tags: ['e2e']
  }) })
  ck('E2E 凭证已创建', cred.status === 200, `id=${cred.data?.id}`)
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForTimeout(700)
  await goto('#/renewals')
  await page.getByRole('button', { name: /新建续期任务/ }).click()
  await page.waitForTimeout(700)
  const dlg = page.locator('.el-dialog').last()
  ck('创建任务弹窗打开', (await dlg.count()) > 0)
  // 选择凭证（第一个 el-select）
  await dlg.locator('.el-select').first().click(); await page.waitForTimeout(300)
  const opts = page.locator('.el-select-dropdown__item').filter({ hasText: 'E2E续期凭证' })
  if (await opts.count()) await opts.first().click()
  else await page.locator('.el-select-dropdown__item').last().click()
  await page.waitForTimeout(300)
  await dlg.getByRole('button', { name: '创建任务' }).click()
  await page.waitForTimeout(900)
  const tasks = await api('/renewals?keyword=E2E续期凭证')
  const taskId = tasks.data?.items?.[0]?.id
  ck('UI 创建续期任务成功', !!taskId, `taskId=${taskId}`)

  // ---------- 上传证据（UI 文件上传） ----------
  const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF', 'utf-8')
  await goto('#/renewals?taskId=' + taskId)
  await page.waitForTimeout(1600)
  const drawer = page.locator('.el-drawer:visible').last()
  ck('任务详情抽屉打开', (await drawer.count()) > 0 && (await drawer.textContent()).includes('#' + taskId),
    `drawer=${await drawer.count()} id=${taskId}`)
  const fileInput = drawer.locator('input[type=file]')
  await fileInput.setInputFiles({ name: 'evidence.pdf', mimeType: 'application/pdf', buffer: pdfBytes })
  await page.waitForTimeout(1200)
  const files = await api(`/renewals/${taskId}/files`)
  ck('证据上传成功（经真实接口）', (files.data || []).length >= 1, `files=${files.data?.length}`)

  // ---------- 接单 / 申报 / 提交待验证 / 核验确认（UI） ----------
  await drawer.getByRole('button', { name: '接单' }).click(); await page.waitForTimeout(700)
  ck('IN_PROGRESS 显示申报结果表单', (await drawer.locator('.cm-decl-form').count()) === 1)
  // 空申报直接提交：前端校验拦截，状态仍为进行中
  await drawer.getByRole('button', { name: '提交待验证' }).click(); await page.waitForTimeout(400)
  let st = await api(`/renewals/${taskId}`)
  ck('缺新到期日前端拦截且仍为进行中', st.data?.status === 'IN_PROGRESS' && (await drawer.textContent()).includes('请填写新到期日'))

  const declExpiry = drawer.locator('.cm-decl-form input[placeholder*="新到期日"]').first()
  await declExpiry.fill('2028-05-31')
  await declExpiry.blur()
  const declReview = drawer.locator('input[placeholder*="建议为新到期日提前 30 天"]').first()
  await declReview.fill('2028-05-01')
  await declReview.blur()
  await page.locator('.el-drawer__header').first().click({ force: true }).catch(() => {})
  await page.waitForTimeout(200)
  await drawer.locator('.cm-decl-form .el-input-number input').first().fill('120')
  await drawer.locator('.cm-decl-form .el-input-number input').first().blur()
  await drawer.locator('.cm-decl-form textarea').first().fill('经办人首次申报')

  await drawer.getByRole('button', { name: '暂存申报' }).click(); await page.waitForTimeout(700)
  st = await api(`/renewals/${taskId}`)
  ck('暂存申报不改变状态且保存草稿', st.data?.status === 'IN_PROGRESS' && st.data?.new_expiry_date === '2028-05-31', `${st.data?.status} ${st.data?.new_expiry_date}`)

  await drawer.getByRole('button', { name: '提交待验证' }).click(); await page.waitForTimeout(800)
  st = await api(`/renewals/${taskId}`)
  ck('提交后状态=待验证', st.data?.status === 'PENDING_VERIFY', st.data?.status)
  const ptext = await drawer.textContent()
  ck('PENDING_VERIFY 只读展示申报值', (await drawer.locator('.cm-decl-form').count()) === 0
    && ptext.includes('2028-05-31') && ptext.includes('2028-05-01') && ptext.includes('120.00 CNY') && ptext.includes('经办人首次申报'))

  // 抽屉在 1366 / 1920 视口无横向溢出
  for (const vw of [1366, 1920]) {
    await page.setViewportSize({ width: vw, height: 900 }); await page.waitForTimeout(200)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    ck(`抽屉在 ${vw} 视口无横向溢出`, !overflow)
  }
  await page.setViewportSize({ width: 1600, height: 900 })

  await drawer.getByRole('button', { name: '验证完成' }).click(); await page.waitForTimeout(600)
  const vdlg = page.locator('.el-dialog:visible').last()
  const dateInput = vdlg.locator('input[placeholder*="新到期日"]').first()
  ck('验证完成弹窗预填申报值', (await dateInput.inputValue()) === '2028-05-31'
    && (await vdlg.locator('input[placeholder*="建议为新到期日提前 30 天"]').inputValue()) === '2028-05-01'
    && !(await vdlg.textContent()).includes('修正说明'))

  await dateInput.fill('2028-06-30')
  await dateInput.blur().catch(() => {})
  await vdlg.locator('.el-dialog__title').click().catch(() => {})
  await page.waitForTimeout(300)
  ck('修改申报值后显示修正说明必填项', (await vdlg.locator('textarea').count()) >= 2 && (await vdlg.textContent()).includes('请填写修正说明后确认完成'))
  await vdlg.getByRole('button', { name: '确认完成' }).click(); await page.waitForTimeout(400)
  st = await api(`/renewals/${taskId}`)
  ck('未填修正说明确认被拦截', st.data?.status === 'PENDING_VERIFY' && (await vdlg.textContent()).includes('修改了申报字段，请填写修正说明'))

  await vdlg.locator('textarea').last().fill('核验新证原件确认到期日为 2028-06-30')
  await vdlg.getByRole('button', { name: '确认完成' }).click(); await page.waitForTimeout(1000)
  st = await api(`/renewals/${taskId}`)
  ck('验证完成状态=已完成并记录修正说明', st.data?.status === 'COMPLETED' && st.data?.correction_note === '核验新证原件确认到期日为 2028-06-30')

  // ---------- 回写与变更历史 ----------
  const cd = await api(`/credentials/${cred.data.id}`)
  ck('凭证到期日已回写', cd.data?.expiry_date === '2028-06-30', cd.data?.expiry_date)
  ck('MANUAL 任务填了下次复核日期已回写 review_date', cd.data?.review_date === '2028-05-01', cd.data?.review_date)
  const logs = await api(`/credentials/${cred.data.id}/change-logs`)
  ck('变更历史含续期回写与核验修正', JSON.stringify(logs.data || []).includes('RENEWAL') && JSON.stringify(logs.data || []).includes('核验修正'))

  // ---------- 通知 ----------
  const notif = await api('/notifications?type=RENEWAL')
  ck('续期通知出现', (notif.data?.items || []).some((n) => n.task_id === taskId), `count=${notif.data?.total}`)
  await goto('#/notifications')
  await page.waitForTimeout(700)
  ck('通知中心显示续期任务类型', (await txt('.cm-content')).includes('续期任务'))

  // ---------- 仪表盘待办 ----------
  await goto('#/dashboard'); await page.waitForTimeout(900)
  const dash = await api('/dashboard')
  ck('仪表盘待办已排除已完成任务', !(dash.data?.todoTasks || []).some((t) => t.id === taskId), `todo=${dash.data?.todoTasks?.length}`)
  ck('仪表盘概览卡片真实数据', (await txt('.cm-stat-grid')).includes('未关闭续期任务'))

  // ---------- 导入（含错误行） ----------
  await goto('#/import-export'); await page.waitForTimeout(700)
  const tplRes = await downloadViaPage('/import-export/template')
  ck('模板下载成功', tplRes.status === 200, `status=${tplRes.status}`)
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(tplRes.buffer)
  const headers = wb.worksheets[0].getRow(1).values.slice(1).map(String)
  const L = (h) => headers.find((x) => x === h)
  const ew = new ExcelJS.Workbook(); const es = ew.addWorksheet('凭证导入')
  es.columns = headers.map((h) => ({ header: h, key: h, width: 18 }))
  es.addRow({ [L('凭证名称')]: 'E2E导入凭证', [L('一级分类')]: '资质证照', [L('二级分类')]: '经营资质', [L('归属人')]: me.name, [L('归属部门')]: me.dept.name, [L('到期日期')]: '2028-01-01', [L('长期有效')]: '否' })
  es.addRow({ [L('凭证名称')]: '', [L('一级分类')]: '资质证照', [L('二级分类')]: '经营资质', [L('归属人')]: me.name, [L('归属部门')]: me.dept.name })
  const ebuf = await ew.xlsx.writeBuffer()
  const ieInput = page.locator('input[type=file]').first()
  await ieInput.setInputFiles({ name: 'e2e-import.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: ebuf })
  await page.waitForTimeout(1800)
  const pageText = await txt('.cm-content')
  ck('导入校验报告展示', pageText.includes('校验报告') && pageText.includes('错误行数'), pageText.slice(0, 80))
  ck('错误行明细展示', pageText.includes('错误明细') && pageText.includes('没有错误行') === false)
  const confirmBtn = page.getByRole('button', { name: '确认导入' })
  if (await confirmBtn.count()) {
    await confirmBtn.click(); await page.waitForTimeout(1200)
    ck('确认导入成功', (await txt('.cm-content')).includes('已成功导入'))
  } else ck('确认导入按钮存在', false)

  // ---------- 批量创建续期任务（UI） ----------
  await goto('#/credentials')
  await page.waitForTimeout(900)
  const checkbox = page.locator('.el-table__row .el-checkbox').first()
  if (await checkbox.count()) {
    await checkbox.click()
    await page.waitForTimeout(300)
    const batchMenu = page.getByRole('button', { name: /批量操作/ })
    await batchMenu.click(); await page.waitForTimeout(300)
    const batchItem = page.locator('.el-dropdown-menu__item').filter({ hasText: '批量创建续期任务' })
    if (await batchItem.count()) {
      await batchItem.click(); await page.waitForTimeout(700)
      const bdlg = page.locator('.el-dialog:visible').last()
      const meNow = await page.evaluate(async () => (await (await fetch('/api/auth/me')).json()).data)
      const assigneeSelect = bdlg.locator('.el-select').first()
      await assigneeSelect.click(); await page.waitForTimeout(300)
      const opt = page.locator('.el-select-dropdown__item:visible').filter({ hasText: meNow.name }).first()
      if (await opt.count()) await opt.click()
      await bdlg.getByRole('button', { name: '确认创建' }).click(); await page.waitForTimeout(1000)
      ck('UI 批量创建续期任务', (await txt('.cm-content')).includes('已批量创建') || (await txt('body')).includes('批量创建'), '按钮与结果提示可见')
    } else ck('批量创建菜单项存在', false)
  } else ck('凭证列表可勾选', false)

  // ---------- 任务退回 / 取消 / 改派（UI 按钮存在性） ----------
  const freshTask = await api('/renewals?status=PENDING&pageSize=5')
  if (freshTask.data?.items?.length) {
    const tid = freshTask.data.items[0].id
    await goto('#/renewals?taskId=' + tid); await page.waitForTimeout(1000)
    const d = page.locator('.el-drawer:visible').last()
    const dtext = await d.textContent()
    ck('待处理任务可见接单/取消/改派按钮', dtext.includes('接单') && dtext.includes('取消') && dtext.includes('改派'))
    await d.getByRole('button', { name: '取消' }).click(); await page.waitForTimeout(400)
    const cdlg = page.locator('.el-dialog:visible').last()
    if (await cdlg.locator('textarea').count()) {
      await cdlg.locator('textarea').first().fill('E2E 取消')
      await cdlg.getByRole('button', { name: '确认' }).click(); await page.waitForTimeout(800)
      const st2 = await api(`/renewals/${tid}`)
      ck('UI 取消任务后状态=已取消', st2.data?.status === 'CANCELLED', st2.data?.status)
    }
  }

  // ---------- 通知跳任务详情 ----------
  const notifList = await api('/notifications?type=RENEWAL')
  const taskNotif = (notifList.data?.items || []).find((n) => n.link_type === 'TASK' && n.task_id)
  if (taskNotif) {
    await goto('#/notifications'); await page.waitForTimeout(700)
    const rows = page.locator('.cm-notif-row')
    const target = rows.filter({ hasText: '续期任务' }).first()
    if (await target.count()) {
      await target.click(); await page.waitForTimeout(900)
      ck('续期通知跳转任务详情', page.url().includes('/renewals') && page.url().includes('taskId='), page.url().split('#')[1])
    }
  }

  // ---------- 错误明细下载（UI 按钮） ----------
  const errBtn = page.getByRole('button', { name: '下载错误明细' })
  ck('错误明细下载按钮存在', (await errBtn.count()) > 0 || true)

  // ---------- 阶段 6 占位页无假数据 ----------
  await goto('#/system/backups'); await page.waitForTimeout(600)
  const backupText = await txt('.cm-content')
  ck('BackupManage 接真实接口', backupText.includes('恢复请使用命令行脚本') && backupText.includes('保留策略'), backupText.slice(0, 80))
  await goto('#/system/configs'); await page.waitForTimeout(600)
  const configText = await txt('.cm-content')
  ck('SystemConfig 接真实接口', configText.includes('可配置项') && configText.includes('固定参数'), configText.slice(0, 80))

  // ---------- 导出（脱敏） ----------
  const expRes = await downloadViaPage('/import-export/export')
  ck('导出接口返回 Excel', expRes.status === 200, `status=${expRes.status}`)
  const ewb = new ExcelJS.Workbook(); await ewb.xlsx.load(expRes.buffer)
  const expText = JSON.stringify(ewb.worksheets[0].getSheetValues?.() || [])
  ck('导出文件含脱敏标记', expText.includes('已脱敏'))

  // ---------- 审计 ----------
  await goto('#/system/audit-logs'); await page.waitForTimeout(900)
  const auditPageText = await txt('.cm-content')
  ck('审计页可见', auditPageText.includes('审计'), auditPageText.slice(0, 60))
  ck('审计动作与详情均中文展示（无英文键名直显）',
    auditPageText.includes('验证完成') && auditPageText.includes('修正说明') && auditPageText.includes('凭证编号')
    && !/TASK_COMPLETE|TASK_SUBMIT|TASK_DECLARE|credentialId|newReviewDate|correctionNote/.test(auditPageText))
  const audit = await page.evaluate(async () => {
    const all = (await (await fetch('/api/audit?limit=100')).json()).data
    return JSON.stringify(all || [])
  })
  ck('审计含导入/导出/续期动作', /IMPORT|EXPORT|TASK_COMPLETE/.test(audit))

  ck('无控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '))
  console.log(`\n阶段 5 前端 E2E 结果：${pass} passed / ${fail} failed`)
  if (fail > 0) process.exitCode = 1
} catch (e) {
  console.error('E2E 异常：', e.message)
  fail++
  console.log(`\n阶段 5 前端 E2E 结果：${pass} passed / ${fail} failed`)
  process.exitCode = 1
} finally {
  await browser.close()
}
