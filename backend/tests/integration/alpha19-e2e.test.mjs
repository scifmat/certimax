// Alpha 19 浏览器 E2E：登录页五类文案卡片、侧边栏副名与用户信息去重、浏览器标题规则、
// 站点配置保存联动与刷新生效、接口失败回退默认、1366 下无截断。
import { chromium } from 'playwright-core'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
if (!existsSync(CHROME)) {
  console.error(`[E2E] 浏览器不存在：${CHROME}。请设置 CHROME_PATH 指向本机 Chrome/Chromium。`)
  process.exit(1)
}
const FRONT = process.env.FRONTEND_URL || 'http://localhost:5173'
const INIT_PWD = process.env.INIT_ADMIN_PASSWORD || 'Init@Pass2026!X'
const NEW_PWD = 'A19Web@Root2026!'
const DEFAULT_TITLE = 'CertiMax 企业凭证管理平台'
const versionText = (() => {
  const raw = readFileSync(path.resolve(process.cwd(), '..', 'VERSION'), 'utf-8').trim()
  const [core, pre] = raw.split('-')
  if (!pre) return `v${core}`
  return `v${core} ` + pre.split('.').map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join(' ')
})()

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
async function goto(hash) {
  await page.evaluate((h) => { location.hash = h }, hash)
  await page.waitForTimeout(500)
}
try {
  await page.goto(FRONT + '/#/login', { waitUntil: 'networkidle' })
  await page.waitForTimeout(500)

  // ---------- 登录页文案、标题与四张卡片 ----------
  const loginTitle = await page.title()
  ck('登录页浏览器标题为「登录 · CertiMax 企业凭证管理平台」', loginTitle === `登录 · ${DEFAULT_TITLE}`, loginTitle)
  const brandText = (await txt('.cm-login-brand-text')).replace(/\s+/g, ' ')
  ck('登录页顶部品牌副名为企业凭证管理平台', brandText.includes('CertiMax') && brandText.includes('企业凭证管理平台'), brandText)

  const brandPane = await txt('.cm-login-brand')
  ck('胶囊与主标题保留', brandPane.includes('企业级凭证治理 · 全生命周期合规')
    && brandPane.includes('凭证全生命周期管控') && brandPane.includes('到期、续期、审计一站闭环'))
  ck('副标题涵盖五类凭证', brandPane.includes('统一登记资质、个人证书、CA 证书、平台账号与知识产权，自动预警到期风险，续期任务与证据全程留痕。'))

  const cards = await page.locator('.cm-login-feature').allTextContents()
  ck('四张卡片文案符合确认方案',
    cards.length === 4
    && cards[0].includes('多类凭证统一台账') && cards[0].includes('资质证照 · 个人证书 · CA 证书 · 平台账号 · 知识产权')
    && !cards[0].includes('四类')
    && cards[1].includes('多级到期智能预警') && cards[1].includes('五级预警直达责任人与经办人')
    && cards[2].includes('续期流程闭环管理') && cards[2].includes('任务、证据、到期日自动回写')
    && cards[3].includes('敏感信息加密审计') && cards[3].includes('AES-256-GCM 加密，查看全程留痕'),
    cards.map((c) => c.replace(/\s+/g, ' ').slice(0, 60)).join(' | '))
  const foot = (await txt('.cm-login-foot')).replace(/\s+/g, ' ')
  ck('版权行保留动态版本且为 MIT 文案',
    foot.includes(`© ${new Date().getFullYear()} CertiMax Contributors`)
    && foot.includes('MIT License') && foot.includes(versionText), foot)

  // ---------- 登录与侧边栏副名、用户信息去重 ----------
  const fillLogin = async (account, pwd) => {
    const inputs = page.locator('.cm-login-card input')
    await inputs.nth(0).fill(account)
    await inputs.nth(1).fill(pwd)
    await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
    await page.waitForTimeout(600)
  }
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
  const sideSub = (await txt('.cm-logo-sub')).trim()
  ck('侧边栏顶部副名为企业凭证管理平台', sideSub === '企业凭证管理平台', sideSub)
  const sideFirst = (await txt('.cm-sidebar-user-name')).trim()
  const sideSecond = (await txt('.cm-sidebar-user-meta')).trim()
  ck('底部用户信息去重（姓名与角色同名时显示账号）',
    sideFirst === 'admin' && sideSecond === '系统管理员 · 全部数据' && sideFirst !== '系统管理员',
    `${sideFirst} / ${sideSecond}`)

  // ---------- 浏览器标题统一规则 ----------
  for (const [hash, name] of [['#/dashboard', '工作台'], ['#/credentials', '凭证台账'], ['#/system/configs', '系统基础配置']]) {
    await goto(hash)
    ck(`「${name}」浏览器标题为「${name} · CertiMax 企业凭证管理平台」`,
      (await page.title()) === `${name} · ${DEFAULT_TITLE}`, await page.title())
  }

  // ---------- 1366 下侧边栏用户信息与筛选区无截断/溢出 ----------
  await page.setViewportSize({ width: 1366, height: 768 })
  await goto('#/credentials')
  const layout = await page.evaluate(() => {
    const u = document.querySelector('.cm-sidebar-user')
    const n = document.querySelector('.cm-sidebar-user-name')
    const m = document.querySelector('.cm-sidebar-user-meta')
    const f = document.querySelector('.cm-filter-card')
    return {
      docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      userOverflow: u ? u.scrollWidth - u.clientWidth : 999,
      nameClipped: n ? n.scrollWidth > n.clientWidth + 1 : true,
      metaClipped: m ? m.scrollHeight > m.clientHeight + 1 : true,
      filterOverflow: f ? f.scrollWidth - f.clientWidth : 999
    }
  })
  ck('1366 下侧边栏用户信息与筛选区无截断/溢出',
    layout.docOverflow <= 1 && layout.userOverflow <= 1 && !layout.nameClipped && !layout.metaClipped && layout.filterOverflow <= 1,
    JSON.stringify(layout))
  await page.setViewportSize({ width: 1600, height: 900 })

  // ---------- 配置保存联动与刷新生效 ----------
  await goto('#/system/configs')
  const enRow = page.locator('.cfg-row').filter({ hasText: '站点英文名称' }).first()
  const zhRow = page.locator('.cfg-row').filter({ hasText: '站点中文名称' }).first()
  await zhRow.waitFor({ state: 'visible', timeout: 8000 })
  ck('配置说明含界面副名用途', ((await zhRow.textContent()) || '').includes('界面产品副名'))
  await enRow.locator('.cfg-control input').first().fill('CertiMax A19')
  await zhRow.locator('.cfg-control input').first().fill('凭证协同平台')
  await page.getByRole('button', { name: /保存（/ }).click()
  await page.waitForTimeout(700)
  const sideCustom = (await txt('.cm-sidebar')).replace(/\s+/g, ' ')
  const titleCustom = await page.title()
  ck('保存配置后侧边栏与标题即时联动',
    sideCustom.includes('CertiMax A19') && sideCustom.includes('凭证协同平台')
    && titleCustom === '系统基础配置 · CertiMax A19 凭证协同平台',
    `side=${sideCustom.slice(0, 80)} title=${titleCustom}`)
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForTimeout(600)
  ck('刷新后自定义品牌仍生效', (await txt('.cm-logo-sub')).trim() === '凭证协同平台' && (await page.title()) === '系统基础配置 · CertiMax A19 凭证协同平台')

  // 恢复默认
  await enRow.locator('.cfg-control input').first().fill('CertiMax')
  await zhRow.locator('.cfg-control input').first().fill('企业凭证管理平台')
  await page.getByRole('button', { name: /保存（/ }).click()
  await page.waitForTimeout(600)
  ck('恢复默认后标题与副名同步回默认',
    (await txt('.cm-logo-sub')).trim() === '企业凭证管理平台' && (await page.title()) === `系统基础配置 · ${DEFAULT_TITLE}`)

  // ---------- 品牌接口失败回退默认 ----------
  await page.locator('.cm-user-chip').first().click()
  await page.waitForTimeout(200)
  await page.getByText('退出登录').first().click()
  await page.waitForTimeout(550)
  await page.route('**/api/branding', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 500, message: 'error' }) }))
  await page.goto(FRONT + '/#/login', { waitUntil: 'networkidle' })
  await page.waitForTimeout(500)
  ck('接口失败回退默认品牌且标题仍为默认规则',
    (await txt('.cm-login-brand-text')).includes('企业凭证管理平台') && (await page.title()) === `登录 · ${DEFAULT_TITLE}`)

  ck('无未捕获页面异常', errors.length === 0, errors.join(' | ').slice(0, 300))
  console.log(`\n==== Alpha 19 品牌文案 E2E：${pass} passed / ${fail} failed ====`)
  await browser.close()
  process.exit(fail ? 1 : 0)
} catch (e) {
  console.error('E2E 异常：', e)
  console.log(`\n==== Alpha 19 品牌文案 E2E：${pass} passed / ${fail} failed ====`)
  await browser.close()
  process.exit(1)
}
