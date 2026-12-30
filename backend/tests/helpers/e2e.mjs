// 浏览器 E2E 公共 helper：共享浏览器复用、确定性等待、登录态注入。
// 不 mock 后端、不跳过断言；所有等待均等待真实 DOM/请求完成，保留最小动画帧时间。
import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'

export const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'

export function assertChrome() {
  if (!existsSync(CHROME)) {
    console.error(`[E2E] 浏览器不存在：${CHROME}。请设置 CHROME_PATH 指向本机 Chrome/Chromium。`)
    process.exit(1)
  }
}

/** runner 提供 CERTIMAX_TEST_BROWSER_WS 时复用同一 Chromium 进程，否则独立启动 */
export async function connectOrLaunchBrowser() {
  assertChrome()
  if (process.env.CERTIMAX_TEST_BROWSER_WS) {
    try {
      return await chromium.connect(process.env.CERTIMAX_TEST_BROWSER_WS)
    } catch (e) {
      console.warn(`[E2E] 共享浏览器连接失败，回退独立启动：${e.message}`)
    }
  }
  return chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
}

export async function launchBrowser() {
  assertChrome()
  return chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
}

/** runner 启动的共享浏览器服务：所有 E2E 场景通过 chromium.connect(wsEndpoint) 复用同一进程 */
export async function launchBrowserServer() {
  assertChrome()
  return chromium.launchServer({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
}

// 注入轻量请求计数器，供 settle() 判定真实网络空闲（不依赖 networkidle）
const PENDING_TRACKER = () => {
  if (window.__cmPendingTrackInstalled) return
  window.__cmPendingTrackInstalled = true
  window.__cmPending = 0
  const origFetch = window.fetch
  if (typeof origFetch === 'function') {
    window.fetch = function (...args) {
      window.__cmPending += 1
      return Promise.resolve(origFetch.apply(this, args)).finally(() => { window.__cmPending -= 1 })
    }
  }
  const OrigXHR = window.XMLHttpRequest
  if (OrigXHR) {
    function TrackedXHR(...args) {
      const xhr = new OrigXHR(...args)
      const origOpen = xhr.open
      xhr.open = function (...openArgs) {
        xhr.__cmTracked = true
        return origOpen.apply(this, openArgs)
      }
      const origSend = xhr.send
      xhr.send = function (...sendArgs) {
        if (xhr.__cmTracked) window.__cmPending += 1
        let done = false
        const finish = () => {
          if (done) return
          done = true
          window.__cmPending = Math.max(0, window.__cmPending - 1)
        }
        xhr.addEventListener('loadend', finish, { once: true })
        try { return origSend.apply(this, sendArgs) } catch (e) { finish(); throw e }
      }
      return xhr
    }
    TrackedXHR.prototype = OrigXHR.prototype
    window.XMLHttpRequest = TrackedXHR
  }
}

/** 每场景创建独立 context（隔离 cookies/localStorage），注入请求追踪与 reducedMotion */
export async function createContext(browser, opts = {}) {
  const { viewport = { width: 1440, height: 900 }, acceptDownloads = false, ...rest } = opts
  const context = await browser.newContext({ viewport, acceptDownloads, reducedMotion: 'reduce', ...rest })
  await context.addInitScript(PENDING_TRACKER)
  return context
}

/** 等待 DOM 挂载 + 在途 API 请求归零并保持 100ms 静默（替代 networkidle，留出 .then() 导航与 Vue 渲染时间） */
export async function waitAppReady(page, timeout = 10000) {
  const deadline = Date.now() + timeout
  await page.waitForLoadState('domcontentloaded', { timeout }).catch(() => {})
  let quietSince = 0
  while (Date.now() < deadline) {
    const state = await page.evaluate(() => new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() =>
        resolve({ pending: window.__cmPending || 0, mounted: !!document.querySelector('#app') })))
    })).catch(() => null)
    if (state && state.mounted && state.pending === 0) {
      if (!quietSince) quietSince = Date.now()
      if (Date.now() - quietSince >= 100) return
    } else quietSince = 0
    await page.waitForTimeout(40)
  }
}

/** 替代固定 waitForTimeout：等待真实请求完成 + Vue 渲染帧，上限保持原 semver 语义 */
export async function settle(page, ms = 400) {
  if (process.env.CERTIMAX_TEST_STRICT_WAIT === '1') {
    await page.waitForTimeout(ms)
    return
  }
  const floor = Math.min(ms, 80)
  await page.waitForTimeout(floor)
  await waitAppReady(page, Math.max(60, ms - floor))
}

/** 替代 goto(..., { waitUntil: 'networkidle' }) */
export async function gotoReady(page, url, opts = {}) {
  await page.goto(url, { waitUntil: 'domcontentloaded', ...opts })
  await waitAppReady(page)
}

/** 等待预览图片出现新的 blob: 源（替代固定 sleep，兼容 Ubuntu 水印渲染较慢） */
export async function waitForNewBlobSrc(page, selector, prevSrc = '', timeout = 20000) {
  try {
    await page.waitForFunction(({ selector, prevSrc }) => {
      const el = document.querySelector(selector)
      const src = el?.getAttribute('src') || ''
      return src.startsWith('blob:') && src !== prevSrc
    }, { selector, prevSrc }, { timeout })
  } catch { /* 由具体断言报告失败，不在此抛错 */ }
  await waitAppReady(page, Math.min(timeout, 5000))
}

/** 等待元素出现指定文本（如「已生成」「第 1 / 2 页」），不削弱任何断言 */
export async function waitForText(page, selector, needle, timeout = 20000) {
  await page.locator(selector).filter({ hasText: needle }).first().waitFor({ state: 'visible', timeout }).catch(() => {})
  await waitAppReady(page, Math.min(timeout, 5000))
}

/** 通过真实登录接口注入会话 Cookie（不 mock、不绕过鉴权），用于非认证类 E2E */
export async function loginViaApi(page, base, account, password) {
  const res = await page.request.post(`${base}/api/auth/login`, {
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
    data: { account, password }
  })
  if (!res.ok()) throw new Error(`API 登录失败 ${account}: ${res.status()}`)
  return res.json()
}

export async function uiLogin(page, base, account, password) {
  await gotoReady(page, `${base}/#/login`)
  const inputs = page.locator('.cm-login-card input')
  await inputs.nth(0).fill(account)
  await inputs.nth(1).fill(password)
  await page.locator('.cm-login-card button').filter({ hasText: '登录' }).click()
  await waitAppReady(page)
  await settle(page, 300)
}
