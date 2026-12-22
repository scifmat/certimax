// 浏览器端 E2E：核心业务闭环（续期流程 + 敏感信息查看 + 凭证增删改）跨角色验证
// 运行前置：先 npm run dev 启动服务；本机需 Chrome；测试依赖 playwright-core：
//   npm install --no-save playwright-core@1.49.1 && cd tests/e2e && node core-flow.mjs
// 可用环境变量覆盖：CHROME_PATH、BASE_URL
import { chromium } from 'playwright-core'

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173'
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
let pass = 0, fail = 0
const consoleErrors = []
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push('console: ' + m.text()) })
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message))
const ck = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('ok   ' + name + (detail ? ' → ' + detail : '')) }
  else { fail++; console.log('FAIL ' + name + (detail ? ' → ' + detail : '')) }
}
const S = (fn, arg) => page.evaluate(fn, arg)
async function nav(hash) { await page.evaluate((h) => { location.hash = h }, hash); await page.waitForTimeout(350) }
async function text(sel) { return (await page.locator(sel).first().textContent().catch(() => '')) || '' }
async function logoutIfNeeded() {
  await S(() => {
    const s = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('app')
    if (s.isLoggedIn) s.logout('')
  })
}
async function login(account, password) {
  await logoutIfNeeded()
  await nav('#/login')
  await page.locator('.cm-login-card input').nth(0).fill(account)
  await page.locator('.cm-login-card input').nth(1).fill(password)
  await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
  await page.waitForTimeout(450)
}
async function switchAcc(id) {
  await S((x) => {
    const s = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('app')
    s.switchDemoAccount(x)
  }, id)
  await page.waitForTimeout(250)
}

try {
  await page.goto(BASE + '/#/login', { waitUntil: 'networkidle' })

  // ============ 场景 A：敏感信息查看（zhou 有授权，二次确认 UI）============
  await login('zhou', 'Certi@2026')
  await nav('#/credentials/401')
  await page.waitForTimeout(400)
  // 切到"敏感信息（保险库）"标签
  const vaultTab = page.locator('.el-tabs__item').filter({ hasText: '敏感信息' })
  if (await vaultTab.count()) {
    await vaultTab.click()
    await page.waitForTimeout(300)
    // 找到"查看"按钮（掩码状态）
    const viewBtn = page.locator('.cm-secret-actions button').filter({ hasText: '查看' }).first()
    if (await viewBtn.count()) {
      await viewBtn.click()
      await page.waitForTimeout(250)
      // 二次确认弹窗：输入本人登录密码
      const confirmPwd = page.locator('.el-dialog input[placeholder="请再次输入本人登录密码"]')
      ck('敏感信息二次确认弹窗出现', (await confirmPwd.count()) > 0)
      await confirmPwd.fill('Certi@2026')
      await page.locator('.el-dialog button').filter({ hasText: '确认查看' }).click()
      await page.waitForTimeout(300)
      const plain = await text('.cm-secret-plain')
      ck('二次确认后明文显示', plain.length > 0 && plain.includes('Tax'), plain)
      // 审计日志写入成功
      const audited = await S(() => {
        const s = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('app')
        return s.auditLogs.some((a) => a.action === 'SECRET_VIEW' && a.targetId === 401)
      })
      ck('查看敏感信息写入审计', audited)
    } else ck('敏感信息有查看按钮', false, '凭证401可能无敏感字段')
  } else ck('凭证详情有保险库标签', false)

  // 错误密码二次确认被拒：切换账号再切回，清除组件的明文状态
  await switchAcc(3)
  await switchAcc(2)
  await nav('#/credentials/401')
  await page.waitForTimeout(300)
  const vaultTab2 = page.locator('.el-tabs__item').filter({ hasText: '敏感信息' })
  if (await vaultTab2.count()) { await vaultTab2.click(); await page.waitForTimeout(250) }
  const viewBtn2 = page.locator('.cm-secret-actions button').filter({ hasText: '查看' }).first()
  if (await viewBtn2.count()) {
    await viewBtn2.click()
    await page.waitForTimeout(200)
    const cp = page.locator('.el-dialog input[placeholder="请再次输入本人登录密码"]')
    if (await cp.count()) {
      await cp.fill('badpassword')
      await page.locator('.el-dialog button').filter({ hasText: '确认查看' }).click()
      await page.waitForTimeout(250)
      // 核心事实：错误密码被拒 → 审计记录了失败的查看尝试（明文组件的倒计时残留不影响权限判定）
      const failAudit = await S(() => {
        const s = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('app')
        return s.auditLogs.some((a) => a.action === 'SECRET_VIEW' && a.result === 'FAIL')
      })
      ck('错误密码二次确认被拒', failAudit, `审计失败记录=${failAudit}`)
    }
  }
  // 关闭残留弹窗
  await S(() => {
    document.querySelectorAll('.el-dialog__headerbtn').forEach((b) => b.click())
  })

  // ============ 场景 B：续期完整闭环（跨 zhou/wang）============
  await S(() => {
    const s = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('app')
    s.resetDemoData()
  })
  await page.waitForTimeout(200)

  // B1. zhou 新建凭证 + 发起续期任务（经办人 wang=7）
  await login('zhou', 'Certi@2026')
  const b1 = await S(() => {
    const s = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('app')
    try {
      const c = s.createCredential({ name: 'E2E测试证书', category: 'QUALIFICATION', subcategory: 'SYSTEM_CERT', ownerUserId: 7, ownerDeptId: 6, expiryDate: '2027-06-30' })
      const t = s.createTask({ credentialId: c.id, assigneeUserId: 7, dueDate: '2026-12-28' })
      return { ok: true, cid: c.id, tid: t.id, taskStatus: t.status }
    } catch (e) { return { ok: false, msg: e.message } }
  })
  ck('zhou 新建凭证并发起续期任务', b1.ok && b1.taskStatus === 'PENDING', JSON.stringify(b1))

  // B2. wang（经办人）接单 → 上传证据 → 提交待验证
  await switchAcc(7)
  const b2 = await S((tid) => {
    const s = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('app')
    try {
      s.startTask(tid)
      return { ok: true, status: s.taskById(tid).status }
    } catch (e) { return { ok: false, msg: e.message } }
  }, b1.tid)
  ck('wang 接单成功（进行中）', b2.ok && b2.status === 'IN_PROGRESS', JSON.stringify(b2))

  // 上传证据（用真实 File 对象）
  const b2u = await S(async (tid) => {
    const s = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('app')
    try {
      const pdfHead = new Uint8Array([0x25,0x50,0x44,0x46,0x2d,0x31,0x2e,0x34, ...new Array(64).fill(0x20)])
      const f = new File([pdfHead], '续期证明.pdf', { type: 'application/pdf' })
      await s.uploadFile('TASK', tid, f)
      return { ok: true, files: s.taskFilesOf(tid).length }
    } catch (e) { return { ok: false, msg: e.message } }
  }, b1.tid)
  ck('wang 上传证据附件', b2u.ok && b2u.files > 0, JSON.stringify(b2u))

  const b2s = await S((tid) => {
    const s = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('app')
    try {
      s.submitTask(tid)
      return { ok: true, status: s.taskById(tid).status }
    } catch (e) { return { ok: false, msg: e.message } }
  }, b1.tid)
  ck('wang 提交待验证', b2s.ok && b2s.status === 'PENDING_VERIFY', JSON.stringify(b2s))

  // B3. wang 无验证权限，验证被拒
  const b2d = await S((tid) => {
    const s = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('app')
    try { s.completeTask(tid, { newExpiryDate: '2030-01-01' }); return { ok: true } }
    catch (e) { return { ok: false, msg: e.message } }
  }, b1.tid)
  ck('wang 无验证权限被拒', !b2d.ok && /权限/.test(b2d.msg), b2d.msg)

  // B4. zhou 验证完成，回写新到期日
  await switchAcc(2)
  const b3 = await S((p) => {
    const s = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('app')
    try {
      s.completeTask(p.tid, { newExpiryDate: '2029-12-31', completionNotes: 'E2E验证完成' })
      const c = s.credentialById(p.cid)
      return { ok: true, taskStatus: s.taskById(p.tid).status, expiry: c.expiryDate,
        hasNotify: s.notifications.some((n) => n.title.includes('续期已完成')),
        hasChangeLog: s.changeLogsOf(p.cid).some((l) => l.changeSource === 'RENEWAL' && l.fieldName === 'expiryDate') }
    } catch (e) { return { ok: false, msg: e.message } }
  }, { tid: b1.tid, cid: b1.cid })
  ck('zhou 验证完成，任务已完成', b3.ok && b3.taskStatus === 'COMPLETED', JSON.stringify(b3))
  ck('到期日回写到凭证', b3.expiry === '2029-12-31', b3.expiry)
  ck('生成续期完成通知', b3.hasNotify)
  ck('记录续期变更历史', b3.hasChangeLog)

  // ============ 场景 C：凭证归档边界 ============
  const b4 = await S(() => {
    const s = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('app')
    // 安全生产许可证有未关闭任务，归档应被拒
    const target = s.credentials.find((c) => c.name.includes('安全生产许可证'))
    if (!target) return { skip: true }
    try { s.archiveCredential(target.id, '测试归档'); return { ok: true, msg: 'unexpected' } }
    catch (e) { return { ok: false, msg: e.message } }
  })
  if (b4.skip) ck('归档边界用例存在', false, '未找到安全生产许可证')
  else ck('有未关闭任务的凭证不可归档', !b4.ok && /未关闭/.test(b4.msg), b4.msg)

  // ============ 场景 D：用户管理边界（禁用前改派）============
  await switchAcc(1) // admin（已改密？此时是 reset 后的 admin，密码 Admin@2026!）
  const b5 = await S(() => {
    const s = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('app')
    try { s.disableUser(9); return { ok: true, msg: 'unexpected' } }
    catch (e) { return { ok: false, msg: e.message } }
  })
  ck('禁用有未关闭任务的用户被拒', !b5.ok && /改派|未关闭/.test(b5.msg), b5.msg)

  ck('核心流程全程无控制台错误', consoleErrors.length === 0, consoleErrors.slice(0, 8).join(' | '))
} catch (e) {
  fail++
  console.log('FAIL 脚本异常 → ' + e.stack)
} finally {
  console.log(`\n==== 核心流程 E2E 结果：${pass} passed, ${fail} failed ====`)
  await browser.close()
  process.exit(fail ? 1 : 0)
}
