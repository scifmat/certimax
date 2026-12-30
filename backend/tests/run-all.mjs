// 统一回归 runner：独立临时目录/端口、固定密码、禁用定时任务、健康检查、交付库前后校验、进程与临时目录清理。
// 用法：node tests/run-all.mjs [--phase=1|2|3|4|5|all] [--keep-temp]
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { checkDelivery } from './delivery-check.mjs'

const testsDir = path.dirname(fileURLToPath(import.meta.url))
const backendRoot = path.resolve(testsDir, '..')
const frontendRoot = path.resolve(backendRoot, '..', 'frontend')
const INIT_PWD = 'Init@Pass2026!X'

const args = process.argv.slice(2)
const phaseArg = args.find((a) => a.startsWith('--phase='))?.split('=')[1] || 'all'
const onlyArg = args.find((a) => a.startsWith('--only='))?.split('=')[1] || ''
const keepTemp = args.includes('--keep-temp')
// CI 模式：无本地交付库，跳过 delivery-check；只跑后端可重复集成测试（不含浏览器 E2E）
const ciMode = args.includes('--ci') || phaseArg === 'ci' || phaseArg === 'e2e'

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'certimax-regression-'))
let backendPort = 3100
let frontendPort = 5200
let scenarioNo = 0
const children = []
let failures = []

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)) }
function nextPorts() { backendPort += 2; frontendPort += 2; return { apiPort: backendPort, webPort: frontendPort } }

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm'
function spawnProcess(cmd, cmdArgs, cwd, env, name) {
  // Linux/macOS 用 detached 建立独立进程组，stopAll 时整组 kill，
  // 避免 npm → sh → vite 孙进程残留并继承 stdout/stderr 管道导致 CI 挂起至超时。
  const child = spawn(cmd, cmdArgs, {
    cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'],
    shell: process.platform === 'win32' && cmd.endsWith('.cmd'),
    // 仅 Linux/macOS 需要独立进程组（CI 挂起根因）；Windows 沿用 taskkill /T /F
    detached: process.platform === 'linux'
  })
  const logs = []
  child.stdout?.on('data', (d) => logs.push(String(d)))
  child.stderr?.on('data', (d) => logs.push(String(d)))
  child.on('exit', (code) => { if (code !== 0 && code !== null) logs.push(`[exit ${code}]`) })
  children.push({ child, name, logs })
  return child
}

async function waitHealth(port, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`)
      if (res.ok) return true
    } catch { /* 尚未启动 */ }
    await sleep(250)
  }
  return false
}

function killGroup(pid, sig) {
  try { process.kill(-pid, sig) } catch { /* 进程组已退出 */ }
}

async function stopAll() {
  for (const { child, name } of children.reverse()) {
    if (!child.killed && child.exitCode === null) {
      if (process.platform === 'win32') {
        // npm.cmd 会拉起 shell → node 子进程，普通 kill 只杀 shell；用 taskkill 连同子进程一起结束
        try { spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }).unref() } catch {}
      } else {
        // 整组终止：npm/sh/vite 全部结束，管道随之关闭
        killGroup(child.pid, 'SIGTERM')
      }
      await sleep(300)
      if (child.exitCode === null) {
        if (process.platform === 'win32') {
          try { spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }).unref() } catch {}
        } else {
          killGroup(child.pid, 'SIGKILL')
        }
      }
      // 主动关闭管道，避免残留 fd 让 GitHub Actions 等待
      try { child.stdout?.destroy(); child.stderr?.destroy() } catch {}
      console.log(`  [cleanup] 已停止 ${name}`)
    }
  }
  children.length = 0
}

function runCommand(cmd, cmdArgs, cwd, env, label) {
  return new Promise((resolve) => {
    const realCmd = cmd === 'npm' ? npmCmd : cmd
    const child = spawn(realCmd, cmdArgs, {
      cwd, env: { ...process.env, ...env }, stdio: 'inherit',
      shell: process.platform === 'win32' && realCmd.endsWith('.cmd')
    })
    child.on('exit', (code) => resolve(code === 0))
  })
}

async function prepareAdminPassword(apiPort, targetPwd) {
  const base = `http://127.0.0.1:${apiPort}`
  const headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' }
  let res = await fetch(base + '/api/auth/login', { method: 'POST', headers, body: JSON.stringify({ account: 'admin', password: INIT_PWD }) })
  let json = await res.json()
  const cookie = res.headers.get('set-cookie')?.match(/certimax_session=([^;]+)/)?.[0] || ''
  if (json.data?.mustChangePassword) {
    await fetch(base + '/api/auth/change-password', {
      method: 'POST', headers: { ...headers, Cookie: cookie },
      body: JSON.stringify({ oldPassword: INIT_PWD, newPassword: targetPwd, confirmPassword: targetPwd })
    })
  }
}

async function seedCredentials(apiPort, password, count = 3) {
  const base = `http://127.0.0.1:${apiPort}`
  const headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' }
  const login = await fetch(base + '/api/auth/login', { method: 'POST', headers, body: JSON.stringify({ account: 'admin', password }) })
  const cookie = login.headers.get('set-cookie')?.match(/certimax_session=([^;]+)/)?.[0] || ''
  const me = (await (await fetch(base + '/api/auth/me', { headers: { Cookie: cookie } })).json()).data
  // 5 天后到期（紧急级别），确保手动预警计算能生成通知供阶段 4 E2E 校验
  const expiry = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10)
  for (let i = 1; i <= count; i++) {
    await fetch(base + '/api/credentials', {
      method: 'POST', headers: { ...headers, Cookie: cookie },
      body: JSON.stringify({
        category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: `回归基线凭证${i}`,
        owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: expiry, tags: []
      })
    })
  }
}

async function runScenario({ name, testFile, needsFrontend = false, adminPwd = null, seedCount = 0, env = {}, backendEnv = {} }) {
  if (onlyArg && name !== onlyArg) return
  scenarioNo++
  const { apiPort, webPort } = nextPorts()
  const dir = path.join(tempRoot, `s${scenarioNo}-${name}`)
  fs.mkdirSync(dir, { recursive: true })
  const dataDir = path.join(dir, 'data')
  const bootstrapDir = path.join(dir, 'bootstrap')
  const logDir = path.join(dir, 'logs')
  const baseEnv = {
    CERTIMAX_DATA_DIR: dataDir,
    CERTIMAX_BOOTSTRAP_DIR: bootstrapDir,
    CERTIMAX_LOG_DIR: logDir,
    CERTIMAX_DISABLE_JOBS: '1',
    CERTIMAX_LOGIN_RATE_LIMIT: '1000',
    NODE_ENV: 'test'
  }

  console.log(`\n=== 场景 ${scenarioNo}：${name} (API ${apiPort}${needsFrontend ? ` / WEB ${webPort}` : ''}) ===`)
  const initOk = await runCommand(process.execPath, ['scripts/init-admin.js'], backendRoot,
    { ...baseEnv, CERTIMAX_ADMIN_PASSWORD: INIT_PWD }, 'init-admin')
  if (!initOk) { failures.push(`${name}: 初始化失败`); return }

  const api = spawnProcess(process.execPath, ['src/server.js'], backendRoot, { ...baseEnv, PORT: String(apiPort), ...backendEnv }, `${name}-backend`)
  if (!(await waitHealth(apiPort))) {
    failures.push(`${name}: 后端健康检查超时`)
    const logs = children.find((c) => c.child === api)?.logs.join('') || ''
    console.error(logs.slice(-2000))
    await stopAll()
    return
  }

  let frontend = null
  let testEnv = { ...baseEnv, BASE_URL: `http://127.0.0.1:${apiPort}`, INIT_ADMIN_PASSWORD: INIT_PWD, ...env }
  if (adminPwd) await prepareAdminPassword(apiPort, adminPwd)
  if (seedCount) await seedCredentials(apiPort, adminPwd || INIT_PWD, seedCount)
  if (needsFrontend) {
    // 直接启动 Vite，避免 npm → sh → vite 多层子进程（Linux 上 easy 出现残留导致 CI 挂起）
    const viteBin = path.join(frontendRoot, 'node_modules', 'vite', 'bin', 'vite.js')
    frontend = spawnProcess(process.execPath, [viteBin, '--port', String(webPort), '--strictPort'], frontendRoot,
      { VITE_API_PROXY_TARGET: `http://127.0.0.1:${apiPort}`, CERTIMAX_TEST_MODE: '1', BROWSER: 'none' }, `${name}-frontend`)
    // 前端启动健康检查（Vite 无 /api，直接探测首页）
    const deadline = Date.now() + 20000
    let ready = false
    while (Date.now() < deadline) {
      try { const r = await fetch(`http://localhost:${webPort}/`); if (r.ok) { ready = true; break } } catch {}
      await sleep(250)
    }
    if (!ready) { failures.push(`${name}: 前端启动超时`); await stopAll(); return }
    testEnv = {
      ...testEnv,
      FRONTEND_URL: `http://localhost:${webPort}`,
      API_URL: `http://127.0.0.1:${apiPort}`,
      ADMIN_PWD: adminPwd || INIT_PWD
    }
  }

  const ok = await runCommand(process.execPath, [testFile], backendRoot, testEnv, name)
  if (!ok) failures.push(`${name}: 测试未通过`)
  await stopAll()
}

async function runBuild() {
  console.log('\n=== 前端生产构建 ===')
  // 测试回归构建跳过清空旧产物：受限文件系统对批量删除有安全阈值，旧哈希产物不影响验证；
  // 生产发布仍执行默认 npm run build（会清空 outDir）。
  const ok = await runCommand(npmCmd, ['run', 'build', '--', '--emptyOutDir=false'], frontendRoot, {}, 'frontend-build')
  if (!ok) failures.push('前端构建失败')
}

async function main() {
  console.log(`临时根目录：${tempRoot}`)
  console.log(`端口策略：API 从 ${backendPort + 2} 起，WEB 从 ${frontendPort + 2} 起，均不使用 3000/5173`)

  if (!ciMode) {
    const before = checkDelivery('测试前交付库校验')
    if (!before.ok) { console.error('测试前交付库校验失败，终止'); process.exit(1) }
  } else {
    console.log('CI 模式：跳过交付库校验（CI 不持有本地交付库）')
  }

  const phases = phaseArg === 'all' ? ['1', '2', '3', '4', '5', '6', 'qa', 'r2', 'alpha13', 'alpha14', 'alpha15', 'alpha17', 'alpha19', 'alpha20', 'alpha21', 'alpha22', 'alpha23', 'alpha24', 'alpha25']
    : phaseArg === 'ci' ? ['ci'] : phaseArg === 'e2e' ? ['e2e'] : [phaseArg]
  try {
    if (phases.includes('1')) {
      await runScenario({ name: 'phase1-auth', testFile: 'tests/integration/auth-flow.test.mjs' })
      await runScenario({ name: 'phase1-security', testFile: 'tests/integration/security.test.mjs', adminPwd: 'NewP@ssw0rd2026', env: { ADMIN_PWD: 'NewP@ssw0rd2026' } })
      await runScenario({ name: 'phase1-e2e', testFile: 'tests/integration/frontend-e2e.test.mjs', needsFrontend: true })
    }
    if (phases.includes('2')) {
      await runScenario({ name: 'phase2-credentials', testFile: 'tests/integration/credentials.test.mjs' })
      await runScenario({ name: 'phase2-e2e', testFile: 'tests/integration/credentials-e2e.test.mjs', needsFrontend: true })
    }
    if (phases.includes('3')) {
      await runScenario({ name: 'phase3-files-vault', testFile: 'tests/integration/files-vault-audit.test.mjs' })
      await runScenario({ name: 'phase3-e2e', testFile: 'tests/integration/phase3-e2e.test.mjs', needsFrontend: true, adminPwd: 'Phase3@Pass2026!' })
    }
    if (phases.includes('4')) {
      await runScenario({ name: 'phase4-alerts-dashboard', testFile: 'tests/integration/alerts-dashboard.test.mjs' })
      await runScenario({ name: 'phase4-e2e', testFile: 'tests/integration/phase4-e2e.test.mjs', needsFrontend: true, adminPwd: 'Phase4@Pass2026!', seedCount: 3 })
    }
  if (phases.includes('5')) {
    await runScenario({ name: 'phase5-renewals-import', testFile: 'tests/integration/phase5-renewals-import.test.mjs' })
    await runScenario({ name: 'phase5-regression', testFile: 'tests/integration/phase5-regression.test.mjs' })
    await runScenario({ name: 'phase5-renewal-declare', testFile: 'tests/integration/renewal-declare.test.mjs' })
    await runBuild()
    await runScenario({ name: 'phase5-e2e', testFile: 'tests/integration/phase5-e2e.test.mjs', needsFrontend: true, adminPwd: 'Phase5@Pass2026!' })
  }
  if (phases.includes('6')) {
    await runScenario({ name: 'phase6-backup-config', testFile: 'tests/integration/phase6.test.mjs' })
    await runBuild()
    await runScenario({ name: 'phase6-e2e', testFile: 'tests/integration/phase6-e2e.test.mjs', needsFrontend: true, adminPwd: 'Phase6@Root2026!' })
  }
  if (phases.includes('qa')) {
    await runScenario({ name: 'qa-p0', testFile: 'tests/integration/qa-p0.test.mjs' })
    await runScenario({ name: 'qa-p1', testFile: 'tests/integration/qa-p1.test.mjs' })
    await runScenario({ name: 'qa-p2', testFile: 'tests/integration/qa-p2.test.mjs' })
    await runBuild()
    await runScenario({ name: 'qa-e2e', testFile: 'tests/integration/qa-e2e.test.mjs', needsFrontend: true, adminPwd: 'QaE2E@Root2026!', seedCount: 2 })
  }
  if (phases.includes('r2')) {
    // r2-fixes 自行完成强制改密（不预改），保持初始密码给测试脚本
    await runScenario({ name: 'r2-fixes', testFile: 'tests/integration/r2-fixes.test.mjs' })
    await runScenario({ name: 'r2-e2e', testFile: 'tests/integration/r2-e2e.test.mjs', needsFrontend: true, adminPwd: 'R2E2E@Root2026!' })
  }
  if (phases.includes('alpha13')) {
    await runScenario({ name: 'alpha13-fixes', testFile: 'tests/integration/alpha13-fixes.test.mjs' })
    await runBuild()
    await runScenario({ name: 'alpha13-e2e', testFile: 'tests/integration/alpha13-e2e.test.mjs', needsFrontend: true, adminPwd: 'Alpha13@Root2026!' })
  }
  if (phases.includes('alpha14')) {
    await runScenario({ name: 'alpha14-fixes', testFile: 'tests/integration/alpha14-fixes.test.mjs' })
    await runScenario({ name: 'alpha14-ratelimit', testFile: 'tests/integration/alpha14-ratelimit.test.mjs',
      backendEnv: { CERTIMAX_LOGIN_RATE_LIMIT: '1', CERTIMAX_LOGIN_RATE_WINDOW_MS: '3000' } })
    await runBuild()
    await runScenario({ name: 'alpha14-e2e', testFile: 'tests/integration/alpha14-e2e.test.mjs', needsFrontend: true, adminPwd: 'Alpha14@Root2026!' })
  }
  if (phases.includes('alpha15')) {
    await runScenario({ name: 'alpha15-fixes', testFile: 'tests/integration/alpha15-fixes.test.mjs' })
    await runBuild()
    await runScenario({ name: 'alpha15-e2e', testFile: 'tests/integration/alpha15-e2e.test.mjs', needsFrontend: true, adminPwd: 'Alpha15@Root2026!' })
  }
  if (phases.includes('alpha17')) {
    await runScenario({ name: 'alpha17-category', testFile: 'tests/integration/alpha17-category.test.mjs' })
    await runBuild()
    await runScenario({ name: 'alpha17-e2e', testFile: 'tests/integration/alpha17-e2e.test.mjs', needsFrontend: true, adminPwd: 'A17Web@Root2026!' })
    await runScenario({ name: 'alpha18-e2e', testFile: 'tests/integration/alpha18-e2e.test.mjs', needsFrontend: true, adminPwd: 'A18Web@Root2026!' })
  }
  if (phases.includes('alpha19')) {
    await runScenario({ name: 'alpha19-branding', testFile: 'tests/integration/alpha19-branding.test.mjs' })
    await runBuild()
    await runScenario({ name: 'alpha19-e2e', testFile: 'tests/integration/alpha19-e2e.test.mjs', needsFrontend: true, adminPwd: 'A19Web@Root2026!' })
  }
  if (phases.includes('alpha20')) {
    await runBuild()
    await runScenario({ name: 'alpha20-ui', testFile: 'tests/integration/alpha20-ui.test.mjs', needsFrontend: true, adminPwd: 'A20Web@Root2026!' })
  }
  if (phases.includes('alpha21')) {
    await runScenario({ name: 'alpha21-certificate-exports', testFile: 'tests/integration/alpha21-certificate-exports.test.mjs',
      backendEnv: { CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT: '600', CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT: '50' } })
    await runBuild()
    await runScenario({ name: 'alpha21-e2e', testFile: 'tests/integration/alpha21-e2e.test.mjs', needsFrontend: true, adminPwd: 'A21Web@Root2026!',
      backendEnv: { CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT: '600', CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT: '50' } })
  }
  if (phases.includes('alpha22')) {
    await runScenario({ name: 'alpha22-certificate-exports', testFile: 'tests/integration/alpha22-certificate-exports.test.mjs',
      backendEnv: { CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT: '600', CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT: '50' } })
    await runBuild()
    await runScenario({ name: 'alpha22-e2e', testFile: 'tests/integration/alpha22-e2e.test.mjs', needsFrontend: true, adminPwd: 'A22Web@Root2026!',
      backendEnv: { CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT: '600', CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT: '50' } })
  }
  if (phases.includes('alpha23')) {
    await runScenario({ name: 'alpha23-certificate-exports', testFile: 'tests/integration/alpha23-certificate-exports.test.mjs',
      backendEnv: { CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT: '600', CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT: '50' } })
    await runBuild()
    await runScenario({ name: 'alpha23-e2e', testFile: 'tests/integration/alpha23-e2e.test.mjs', needsFrontend: true, adminPwd: 'A23Web@Root2026!',
      backendEnv: { CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT: '600', CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT: '50' } })
  }
  if (phases.includes('alpha24')) {
    await runScenario({ name: 'alpha24-import-dedupe', testFile: 'tests/integration/alpha24-import-dedupe.test.mjs' })
    await runBuild()
    await runScenario({ name: 'alpha24-e2e', testFile: 'tests/integration/alpha24-e2e.test.mjs', needsFrontend: true, adminPwd: 'A24Web@Root2026!' })
  }
  if (phases.includes('alpha25')) {
    await runScenario({ name: 'alpha25-fixes', testFile: 'tests/integration/alpha25-fixes.test.mjs',
      backendEnv: { CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT: '600', CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT: '50' } })
    await runBuild()
    await runScenario({ name: 'alpha25-e2e', testFile: 'tests/integration/alpha25-e2e.test.mjs', needsFrontend: true, adminPwd: 'A25Web@Root2026!',
      backendEnv: { CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT: '600', CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT: '50' } })
  }
  if (phases.includes('e2e')) {
    // 仅浏览器 E2E 场景（CI 独立 job 使用）；需前端 dev + Chromium（CHROME_PATH 可覆盖）
    await runScenario({ name: 'e2e-phase1', testFile: 'tests/integration/frontend-e2e.test.mjs', needsFrontend: true })
    await runScenario({ name: 'e2e-phase2', testFile: 'tests/integration/credentials-e2e.test.mjs', needsFrontend: true })
    await runScenario({ name: 'e2e-phase3', testFile: 'tests/integration/phase3-e2e.test.mjs', needsFrontend: true, adminPwd: 'Phase3@Pass2026!' })
    await runScenario({ name: 'e2e-phase4', testFile: 'tests/integration/phase4-e2e.test.mjs', needsFrontend: true, adminPwd: 'Phase4@Pass2026!', seedCount: 3 })
    await runScenario({ name: 'e2e-phase5', testFile: 'tests/integration/phase5-e2e.test.mjs', needsFrontend: true, adminPwd: 'Phase5@Pass2026!' })
    await runScenario({ name: 'e2e-phase6', testFile: 'tests/integration/phase6-e2e.test.mjs', needsFrontend: true, adminPwd: 'Phase6@Root2026!' })
    await runScenario({ name: 'e2e-qa', testFile: 'tests/integration/qa-e2e.test.mjs', needsFrontend: true, adminPwd: 'QaE2E@Root2026!', seedCount: 2 })
    await runScenario({ name: 'e2e-r2', testFile: 'tests/integration/r2-e2e.test.mjs', needsFrontend: true, adminPwd: 'R2E2E@Root2026!' })
    await runScenario({ name: 'e2e-ui-auth', testFile: 'tests/integration/ui-auth-e2e.test.mjs', needsFrontend: true, adminPwd: 'UiAuth@Root2026!' })
    await runScenario({ name: 'e2e-alpha13', testFile: 'tests/integration/alpha13-e2e.test.mjs', needsFrontend: true, adminPwd: 'Alpha13@Root2026!' })
    await runScenario({ name: 'e2e-alpha14', testFile: 'tests/integration/alpha14-e2e.test.mjs', needsFrontend: true, adminPwd: 'Alpha14@Root2026!' })
    await runScenario({ name: 'e2e-alpha14-ratelimit', testFile: 'tests/integration/alpha14-ratelimit-e2e.test.mjs', needsFrontend: true,
      backendEnv: { CERTIMAX_LOGIN_RATE_LIMIT: '1', CERTIMAX_LOGIN_RATE_WINDOW_MS: '6000' } })
    await runScenario({ name: 'e2e-alpha15', testFile: 'tests/integration/alpha15-e2e.test.mjs', needsFrontend: true, adminPwd: 'Alpha15@Root2026!' })
    await runScenario({ name: 'e2e-alpha17', testFile: 'tests/integration/alpha17-e2e.test.mjs', needsFrontend: true, adminPwd: 'A17Web@Root2026!' })
    await runScenario({ name: 'e2e-alpha18', testFile: 'tests/integration/alpha18-e2e.test.mjs', needsFrontend: true, adminPwd: 'A18Web@Root2026!' })
    await runScenario({ name: 'e2e-alpha19', testFile: 'tests/integration/alpha19-e2e.test.mjs', needsFrontend: true, adminPwd: 'A19Web@Root2026!' })
    await runScenario({ name: 'e2e-alpha20', testFile: 'tests/integration/alpha20-ui.test.mjs', needsFrontend: true, adminPwd: 'A20Web@Root2026!' })
    await runScenario({ name: 'e2e-alpha21', testFile: 'tests/integration/alpha21-e2e.test.mjs', needsFrontend: true, adminPwd: 'A21Web@Root2026!',
      backendEnv: { CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT: '600', CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT: '50' } })
    await runScenario({ name: 'e2e-alpha22', testFile: 'tests/integration/alpha22-e2e.test.mjs', needsFrontend: true, adminPwd: 'A22Web@Root2026!',
      backendEnv: { CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT: '600', CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT: '50' } })
    await runScenario({ name: 'e2e-alpha23', testFile: 'tests/integration/alpha23-e2e.test.mjs', needsFrontend: true, adminPwd: 'A23Web@Root2026!',
      backendEnv: { CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT: '600', CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT: '50' } })
    await runScenario({ name: 'e2e-alpha24', testFile: 'tests/integration/alpha24-e2e.test.mjs', needsFrontend: true, adminPwd: 'A24Web@Root2026!' })
    await runScenario({ name: 'e2e-alpha25', testFile: 'tests/integration/alpha25-e2e.test.mjs', needsFrontend: true, adminPwd: 'A25Web@Root2026!',
      backendEnv: { CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT: '600', CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT: '50' } })
  }
  if (phases.includes('ci')) {
    // 后端可重复集成测试：不含浏览器 E2E、不依赖本地交付库
    await runScenario({ name: 'ci-auth', testFile: 'tests/integration/auth-flow.test.mjs' })
    await runScenario({ name: 'ci-security', testFile: 'tests/integration/security.test.mjs', adminPwd: 'NewP@ssw0rd2026', env: { ADMIN_PWD: 'NewP@ssw0rd2026' } })
    await runScenario({ name: 'ci-credentials', testFile: 'tests/integration/credentials.test.mjs' })
    await runScenario({ name: 'ci-files-vault', testFile: 'tests/integration/files-vault-audit.test.mjs' })
    await runScenario({ name: 'ci-alerts', testFile: 'tests/integration/alerts-dashboard.test.mjs' })
    await runScenario({ name: 'ci-renewals-import', testFile: 'tests/integration/phase5-renewals-import.test.mjs' })
    await runScenario({ name: 'ci-phase5-regression', testFile: 'tests/integration/phase5-regression.test.mjs' })
    await runScenario({ name: 'ci-renewal-declare', testFile: 'tests/integration/renewal-declare.test.mjs' })
    await runScenario({ name: 'ci-phase6', testFile: 'tests/integration/phase6.test.mjs' })
    await runScenario({ name: 'ci-qa-p0', testFile: 'tests/integration/qa-p0.test.mjs' })
    await runScenario({ name: 'ci-qa-p1', testFile: 'tests/integration/qa-p1.test.mjs' })
    await runScenario({ name: 'ci-qa-p2', testFile: 'tests/integration/qa-p2.test.mjs' })
    await runScenario({ name: 'ci-r2-fixes', testFile: 'tests/integration/r2-fixes.test.mjs' })
    await runScenario({ name: 'ci-system-perms', testFile: 'tests/integration/system-perms.test.mjs' })
    await runScenario({ name: 'ci-alpha13-fixes', testFile: 'tests/integration/alpha13-fixes.test.mjs' })
    await runScenario({ name: 'ci-alpha14-fixes', testFile: 'tests/integration/alpha14-fixes.test.mjs' })
    await runScenario({ name: 'ci-alpha14-ratelimit', testFile: 'tests/integration/alpha14-ratelimit.test.mjs',
      backendEnv: { CERTIMAX_LOGIN_RATE_LIMIT: '1', CERTIMAX_LOGIN_RATE_WINDOW_MS: '3000' } })
    await runScenario({ name: 'ci-alpha15-fixes', testFile: 'tests/integration/alpha15-fixes.test.mjs' })
    await runScenario({ name: 'ci-alpha17-category', testFile: 'tests/integration/alpha17-category.test.mjs' })
    await runScenario({ name: 'ci-alpha19-branding', testFile: 'tests/integration/alpha19-branding.test.mjs' })
    await runScenario({ name: 'ci-alpha21-certificate-exports', testFile: 'tests/integration/alpha21-certificate-exports.test.mjs',
      backendEnv: { CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT: '600', CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT: '50' } })
    await runScenario({ name: 'ci-alpha22-certificate-exports', testFile: 'tests/integration/alpha22-certificate-exports.test.mjs',
      backendEnv: { CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT: '600', CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT: '50' } })
    await runScenario({ name: 'ci-alpha23-certificate-exports', testFile: 'tests/integration/alpha23-certificate-exports.test.mjs',
      backendEnv: { CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT: '600', CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT: '50' } })
    await runScenario({ name: 'ci-alpha24-import-dedupe', testFile: 'tests/integration/alpha24-import-dedupe.test.mjs' })
    await runScenario({ name: 'ci-alpha25-fixes', testFile: 'tests/integration/alpha25-fixes.test.mjs',
      backendEnv: { CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT: '600', CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT: '50' } })
  }
  } finally {
    await stopAll()
  }

  if (!ciMode) {
    const after = checkDelivery('测试后交付库校验')
    if (!after.ok) failures.push('测试后交付库校验失败')
  }

  if (!keepTemp) {
    fs.rmSync(tempRoot, { recursive: true, force: true })
    console.log(`\n已清理临时目录：${tempRoot}`)
  } else {
    console.log(`\n保留临时目录：${tempRoot}`)
  }

  console.log(`\n==== 回归结果：${failures.length === 0 ? '全部通过' : `失败 ${failures.length} 项`} ====`)
  if (failures.length) failures.forEach((f) => console.error(' - ' + f))
  // 显式退出：即使某处残留定时器/句柄，也不让 runner 在 CI 中挂起至超时
  process.exit(failures.length ? 1 : 0)
}

main().catch(async (e) => { console.error('runner 异常：', e); await stopAll(); process.exit(1) })
