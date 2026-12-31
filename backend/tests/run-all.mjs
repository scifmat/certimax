// 统一回归 runner v2：单次前端构建（可用 CERTIMAX_TEST_SKIP_BUILD=1 / --skip-build 复用已有 dist）、
// 同源 dist 托管、测试模板 SQLite、共享浏览器、分组与串行破坏性场景。
// 用法：node tests/run-all.mjs [--phase=all|ci|e2e|<legacy-phase>] [--only=<name>] [--keep-temp] [--verbose] [--skip-build]
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { checkDelivery } from './delivery-check.mjs'
import { prepareDataDirFromTemplate, INIT_PWD } from '../scripts/test-template.mjs'

const testsDir = path.dirname(fileURLToPath(import.meta.url))
const backendRoot = path.resolve(testsDir, '..')
const frontendRoot = path.resolve(backendRoot, '..', 'frontend')

// 52 个规范场景（test:all = test:ci ∪ test:e2e:all）
const REGISTRY = [
  {"name":"layered-api-assertions","file":"tests/integration/layered-api-assertions.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":[]},
  {"name":"phase1-auth","file":"tests/integration/auth-flow.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["1"]},
  {"name":"phase1-security","file":"tests/integration/security.test.mjs","frontend":false,"adminPwd":"NewP@ssw0rd2026","seedCount":0,"backendEnvObj":null,"envObj":{"ADMIN_PWD":"NewP@ssw0rd2026"},"inAll":true,"inCi":true,"inE2e":false,"phases":["1"]},
  {"name":"phase1-e2e","file":"tests/integration/frontend-e2e.test.mjs","frontend":true,"devServer":true,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":false,"inE2e":true,"phases":["1"]},
  {"name":"phase2-credentials","file":"tests/integration/credentials.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["2"]},
  {"name":"phase2-e2e","file":"tests/integration/credentials-e2e.test.mjs","frontend":true,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":false,"inE2e":true,"phases":["2"]},
  {"name":"phase3-files-vault","file":"tests/integration/files-vault-audit.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["3"]},
  {"name":"phase3-e2e","file":"tests/integration/phase3-e2e.test.mjs","frontend":true,"adminPwd":"Phase3@Pass2026!","seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":false,"inE2e":true,"phases":["3"]},
  {"name":"phase4-alerts-dashboard","file":"tests/integration/alerts-dashboard.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["4"]},
  {"name":"phase4-e2e","file":"tests/integration/phase4-e2e.test.mjs","frontend":true,"adminPwd":"Phase4@Pass2026!","seedCount":3,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":false,"inE2e":true,"phases":["4"]},
  {"name":"phase5-renewals-import","file":"tests/integration/phase5-renewals-import.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["5"]},
  {"name":"phase5-regression","file":"tests/integration/phase5-regression.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["5"]},
  {"name":"phase5-renewal-declare","file":"tests/integration/renewal-declare.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["5"]},
  {"name":"phase5-e2e","file":"tests/integration/phase5-e2e.test.mjs","frontend":true,"adminPwd":"Phase5@Pass2026!","seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":false,"inE2e":true,"phases":["5"]},
  {"name":"phase6-backup-config","file":"tests/integration/phase6.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["6"]},
  {"name":"phase6-e2e","file":"tests/integration/phase6-e2e.test.mjs","frontend":true,"adminPwd":"Phase6@Root2026!","seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":false,"inE2e":true,"phases":["6"]},
  {"name":"qa-p0","file":"tests/integration/qa-p0.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["qa"]},
  {"name":"qa-p1","file":"tests/integration/qa-p1.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["qa"]},
  {"name":"qa-p2","file":"tests/integration/qa-p2.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["qa"]},
  {"name":"qa-e2e","file":"tests/integration/qa-e2e.test.mjs","frontend":true,"adminPwd":"QaE2E@Root2026!","seedCount":2,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":false,"inE2e":true,"phases":["qa"]},
  {"name":"r2-fixes","file":"tests/integration/r2-fixes.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["r2"]},
  {"name":"r2-e2e","file":"tests/integration/r2-e2e.test.mjs","frontend":true,"adminPwd":"R2E2E@Root2026!","seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":false,"inE2e":true,"phases":["r2"]},
  {"name":"alpha13-fixes","file":"tests/integration/alpha13-fixes.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["alpha13"]},
  {"name":"alpha13-e2e","file":"tests/integration/alpha13-e2e.test.mjs","frontend":true,"adminPwd":"Alpha13@Root2026!","seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":false,"inE2e":true,"phases":["alpha13"]},
  {"name":"alpha14-fixes","file":"tests/integration/alpha14-fixes.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["alpha14"]},
  {"name":"alpha14-ratelimit","file":"tests/integration/alpha14-ratelimit.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":{"CERTIMAX_LOGIN_RATE_LIMIT":"1","CERTIMAX_LOGIN_RATE_WINDOW_MS":"3000"},"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["alpha14"]},
  {"name":"alpha14-e2e","file":"tests/integration/alpha14-e2e.test.mjs","frontend":true,"adminPwd":"Alpha14@Root2026!","seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":false,"inE2e":true,"phases":["alpha14"]},
  {"name":"alpha15-fixes","file":"tests/integration/alpha15-fixes.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["alpha15"]},
  {"name":"alpha15-e2e","file":"tests/integration/alpha15-e2e.test.mjs","frontend":true,"adminPwd":"Alpha15@Root2026!","seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":false,"inE2e":true,"phases":["alpha15"]},
  {"name":"alpha17-category","file":"tests/integration/alpha17-category.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["alpha17"]},
  {"name":"alpha17-e2e","file":"tests/integration/alpha17-e2e.test.mjs","frontend":true,"adminPwd":"A17Web@Root2026!","seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":false,"inE2e":true,"phases":["alpha17"]},
  {"name":"alpha18-e2e","file":"tests/integration/alpha18-e2e.test.mjs","frontend":true,"adminPwd":"A18Web@Root2026!","seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":false,"inE2e":true,"phases":["alpha17"]},
  {"name":"alpha19-branding","file":"tests/integration/alpha19-branding.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["alpha19"]},
  {"name":"alpha19-e2e","file":"tests/integration/alpha19-e2e.test.mjs","frontend":true,"adminPwd":"A19Web@Root2026!","seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":false,"inE2e":true,"phases":["alpha19"]},
  {"name":"alpha20-ui","file":"tests/integration/alpha20-ui.test.mjs","frontend":true,"devServer":true,"adminPwd":"A20Web@Root2026!","seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":false,"inE2e":true,"phases":["alpha20"]},
  {"name":"alpha21-certificate-exports","file":"tests/integration/alpha21-certificate-exports.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":{"CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT":"600","CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT":"50"},"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["alpha21"]},
  {"name":"alpha21-e2e","file":"tests/integration/alpha21-e2e.test.mjs","frontend":true,"adminPwd":"A21Web@Root2026!","seedCount":0,"backendEnvObj":{"CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT":"600","CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT":"50"},"envObj":null,"inAll":true,"inCi":false,"inE2e":true,"phases":["alpha21"]},
  {"name":"alpha22-certificate-exports","file":"tests/integration/alpha22-certificate-exports.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":{"CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT":"600","CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT":"50"},"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["alpha22"]},
  {"name":"alpha22-e2e","file":"tests/integration/alpha22-e2e.test.mjs","frontend":true,"adminPwd":"A22Web@Root2026!","seedCount":0,"backendEnvObj":{"CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT":"600","CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT":"50"},"envObj":null,"inAll":true,"inCi":false,"inE2e":true,"phases":["alpha22"]},
  {"name":"alpha23-certificate-exports","file":"tests/integration/alpha23-certificate-exports.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":{"CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT":"600","CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT":"50"},"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["alpha23"]},
  {"name":"alpha23-e2e","file":"tests/integration/alpha23-e2e.test.mjs","frontend":true,"adminPwd":"A23Web@Root2026!","seedCount":0,"backendEnvObj":{"CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT":"600","CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT":"50"},"envObj":null,"inAll":true,"inCi":false,"inE2e":true,"phases":["alpha23"]},
  {"name":"alpha24-import-dedupe","file":"tests/integration/alpha24-import-dedupe.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["alpha24"]},
  {"name":"alpha24-e2e","file":"tests/integration/alpha24-e2e.test.mjs","frontend":true,"adminPwd":"A24Web@Root2026!","seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":false,"inE2e":true,"phases":["alpha24"]},
  {"name":"alpha25-fixes","file":"tests/integration/alpha25-fixes.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":{"CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT":"600","CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT":"50"},"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["alpha25"]},
  {"name":"alpha25-e2e","file":"tests/integration/alpha25-e2e.test.mjs","frontend":true,"adminPwd":"A25Web@Root2026!","seedCount":0,"backendEnvObj":{"CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT":"600","CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT":"50"},"envObj":null,"inAll":true,"inCi":false,"inE2e":true,"phases":["alpha25"]},
  {"name":"alpha31-fixes","file":"tests/integration/alpha31-fixes.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["alpha31"]},
  {"name":"alpha31-e2e","file":"tests/integration/alpha31-e2e.test.mjs","frontend":true,"adminPwd":"A31Web@Root2026!","seedCount":0,"backendEnvObj":{"CERTIMAX_CERT_EXPORT_PREVIEW_RATE_LIMIT":"600","CERTIMAX_CERT_EXPORT_GENERATE_RATE_LIMIT":"50"},"envObj":null,"inAll":true,"inCi":false,"inE2e":true,"phases":["alpha31"]},
  {"name":"alpha32-counts","file":"tests/integration/alpha32-counts.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":true,"inE2e":false,"phases":["alpha32"]},
  {"name":"alpha32-e2e","file":"tests/integration/alpha32-e2e.test.mjs","frontend":true,"adminPwd":"A32Web@Root2026!","seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":true,"inCi":false,"inE2e":true,"phases":["alpha32"]},
  {"name":"ui-auth","file":"tests/integration/ui-auth-e2e.test.mjs","frontend":true,"adminPwd":"UiAuth@Root2026!","seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":false,"inCi":false,"inE2e":true,"phases":[]},
  {"name":"alpha14-ratelimit-e2e","file":"tests/integration/alpha14-ratelimit-e2e.test.mjs","frontend":true,"adminPwd":null,"seedCount":0,"backendEnvObj":{"CERTIMAX_LOGIN_RATE_LIMIT":"1","CERTIMAX_LOGIN_RATE_WINDOW_MS":"6000"},"envObj":null,"inAll":false,"inCi":false,"inE2e":true,"phases":[]},
  {"name":"system-perms","file":"tests/integration/system-perms.test.mjs","frontend":false,"adminPwd":null,"seedCount":0,"backendEnvObj":null,"envObj":null,"inAll":false,"inCi":true,"inE2e":false,"phases":[]}
]

// 需从全新初始化库开始的场景（强制改密 / 初始密码 / 锁定 / 限流 / 备份恢复 / 密钥 / 同标签切换）
const FRESH_INIT = new Set([
  'phase1-auth', 'phase1-security', 'phase1-e2e', 'phase2-e2e',
  'alpha13-e2e', 'alpha14-ratelimit', 'alpha14-ratelimit-e2e',
  'phase6-backup-config', 'phase6-e2e', 'r2-fixes', 'qa-e2e', 'ui-auth'
])

// 破坏性/全局状态场景固定串行组（限流、锁定、配置、备份删除、导出串行锁、字体模拟、密钥自检）
const SERIAL = new Set([
  'phase1-auth', 'phase1-security', 'phase1-e2e', 'phase2-e2e',
  'alpha13-e2e', 'alpha14-ratelimit', 'alpha14-ratelimit-e2e',
  'phase6-backup-config', 'phase6-e2e', 'r2-fixes', 'qa-e2e', 'ui-auth',
  'alpha21-certificate-exports', 'alpha22-certificate-exports', 'alpha23-certificate-exports',
  'alpha25-fixes', 'alpha21-e2e', 'alpha22-e2e', 'alpha23-e2e', 'alpha25-e2e'
])

const args = process.argv.slice(2)
const phaseArg = args.find((a) => a.startsWith('--phase='))?.split('=')[1] || 'all'
const onlyArg = args.find((a) => a.startsWith('--only='))?.split('=')[1] || ''
const keepTemp = args.includes('--keep-temp')
const verbose = args.includes('--verbose')
const skipBuild = args.includes('--skip-build') || process.env.CERTIMAX_TEST_SKIP_BUILD === '1'
const distIndexHtml = path.join(frontendRoot, 'dist', 'index.html')
const viteBin = path.join(frontendRoot, 'node_modules', 'vite', 'bin', 'vite.js')
const ciMode = args.includes('--ci') || phaseArg === 'ci' || phaseArg === 'e2e'
const workerCount = Math.min(2, Math.max(1, Number(process.env.CERTIMAX_TEST_WORKERS || '1')))

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'certimax-regression-'))
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const failures = []
let browserServer = null
let browserWs = null

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)) }

function spawnProcess(cmd, cmdArgs, cwd, env, name, children) {
  const child = spawn(cmd, cmdArgs, {
    cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'],
    shell: process.platform === 'win32' && cmd.endsWith('.cmd'),
    detached: process.platform === 'linux'
  })
  const logs = []
  child.stdout?.on('data', (d) => logs.push(String(d)))
  child.stderr?.on('data', (d) => logs.push(String(d)))
  child.on('exit', (code) => { if (code !== 0 && code !== null) logs.push(`[exit ${code}]`) })
  children.push({ child, name, logs })
  return child
}

async function stopAll(children) {
  for (const { child, name } of children.reverse()) {
    if (!child.killed && child.exitCode === null) {
      const terminate = () => {
        if (process.platform === 'win32') {
          try { spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }).unref() } catch {}
        } else {
          try { process.kill(-child.pid, 'SIGTERM') } catch {}
        }
      }
      terminate()
      const deadline = Date.now() + 800
      while (child.exitCode === null && Date.now() < deadline) await sleep(40)
      if (child.exitCode === null) terminate()
      try { child.stdout?.destroy(); child.stderr?.destroy() } catch {}
      console.log(`  [cleanup] 已停止 ${name}`)
    }
  }
  children.length = 0
}

// 失败断言摘要：仅记录 ck 名称，剥离 → 后的实际值（可能含临时密码/敏感文本）
const failureAssertions = []
function collectFailureAssertions(label, text) {
  for (const line of String(text).split(/\r?\n/)) {
    if (/^\s*FAIL\s/.test(line)) {
      const name = line.replace(/^\s*FAIL\s+/, '').split('→')[0].trim().slice(0, 200)
      failureAssertions.push(`[${label}] FAIL ${name}`)
    }
  }
}

function runCommand(cmd, cmdArgs, cwd, env, label) {
  return new Promise((resolve) => {
    const realCmd = cmd === 'npm' ? npmCmd : cmd
    const child = spawn(realCmd, cmdArgs, {
      cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'],
      shell: process.platform === 'win32' && realCmd.endsWith('.cmd')
    })
    let outBuf = '', errBuf = ''
    child.stdout?.on('data', (d) => {
      const s = String(d)
      process.stdout.write(s)
      outBuf += s
      const lines = outBuf.split('\n'); outBuf = lines.pop() || ''
      collectFailureAssertions(label, lines.join('\n'))
    })
    child.stderr?.on('data', (d) => {
      const s = String(d)
      process.stderr.write(s)
      errBuf += s
      const lines = errBuf.split('\n'); errBuf = lines.pop() || ''
      collectFailureAssertions(label, lines.join('\n'))
    })
    child.on('exit', (code) => {
      collectFailureAssertions(label, outBuf + '\n' + errBuf)
      resolve(code === 0)
    })
  })
}

async function waitHealth(port, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`)
      if (res.ok) return true
    } catch { /* 尚未启动 */ }
    await sleep(100)
  }
  return false
}

async function prepareAdminPassword(apiPort, targetPwd) {
  const base = `http://127.0.0.1:${apiPort}`
  const headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' }
  const res = await fetch(base + '/api/auth/login', { method: 'POST', headers, body: JSON.stringify({ account: 'admin', password: INIT_PWD }) })
  const json = await res.json()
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

function normalizePhase(arg) {
  if (arg === 'all' || arg === 'ci' || arg === 'e2e') return arg
  return /^phase(\d+)$/.test(arg) ? arg.replace(/^phase/, '') : arg
}

function selectScenarios() {
  const phase = normalizePhase(phaseArg)
  if (onlyArg) {
    return REGISTRY.filter((s) => s.name === onlyArg || s.file.endsWith(onlyArg))
  }
  if (phase === 'ci') return REGISTRY.filter((s) => s.inCi)
  if (phase === 'e2e') return REGISTRY.filter((s) => s.inE2e)
  if (phase === 'all') return REGISTRY // 49 = test:ci ∪ test:e2e:all
  return REGISTRY.filter((s) => s.phases.includes(phase))
}

async function runBuild() {
  console.log('\n=== 前端生产构建（整轮一次） ===')
  const ok = await runCommand(npmCmd, ['run', 'build', '--', '--emptyOutDir=false'], frontendRoot, {}, 'frontend-build')
  if (!ok) throw new Error('前端构建失败，立即中止回归')
}

function makeEnv(baseEnv, s, laneBase, frontUrl) {
  return {
    ...baseEnv,
    BASE_URL: `http://127.0.0.1:${laneBase.apiPort}`,
    INIT_ADMIN_PASSWORD: INIT_PWD,
    ...(s.frontend ? {
      // 默认同源托管 frontend/dist；仅 phase1-e2e 的「首次使用（开发环境提示）」断言需 Vite dev
      FRONTEND_URL: frontUrl || `http://127.0.0.1:${laneBase.apiPort}`,
      API_URL: `http://127.0.0.1:${laneBase.apiPort}`,
      ADMIN_PWD: s.adminPwd || INIT_PWD
    } : {}),
    ...(s.envObj || {})
  }
}

async function runScenario(s, laneBase, laneChildren, templateDirs) {
  if (onlyArg && s.name !== onlyArg && !s.file.endsWith(onlyArg)) return
  laneBase.scenarioNo++
  const { apiPort } = laneBase.nextPorts()
  const dir = path.join(laneBase.root, `s${laneBase.scenarioNo}-${s.name}`)
  const dataDir = path.join(dir, 'data')
  const bootstrapDir = path.join(dir, 'bootstrap')
  const logDir = path.join(dir, 'logs')
  fs.mkdirSync(dir, { recursive: true })
  const baseEnv = {
    CERTIMAX_DATA_DIR: dataDir,
    CERTIMAX_BOOTSTRAP_DIR: bootstrapDir,
    CERTIMAX_LOG_DIR: logDir,
    CERTIMAX_DISABLE_JOBS: '1',
    CERTIMAX_LOGIN_RATE_LIMIT: '1000',
    CERTIMAX_COOKIE_SECURE: '0',
    CERTIMAX_LOG_LEVEL: verbose ? 'info' : 'warn',
    NODE_ENV: 'test',
    ...(browserWs ? { CERTIMAX_TEST_BROWSER_WS: browserWs } : {})
  }

  const variant = s.frontend ? 'changed' : 'initial'
  console.log(`\n=== [W${laneBase.index}] 场景 ${laneBase.scenarioNo}：${s.name} (API ${apiPort}${s.frontend ? ' / DIST 同源' : ''}, ${FRESH_INIT.has(s.name) ? 'fresh-init' : `template:${variant}`}) ===`)
  const useTemplate = !FRESH_INIT.has(s.name) && !!templateDirs[variant]
  if (useTemplate) {
    await prepareDataDirFromTemplate(templateDirs[variant], dataDir,
      variant === 'changed' ? s.adminPwd : null, variant)
    fs.mkdirSync(bootstrapDir, { recursive: true })
    fs.mkdirSync(logDir, { recursive: true })
  } else {
    const initOk = await runCommand(process.execPath, ['scripts/init-admin.js'], backendRoot,
      { ...baseEnv, CERTIMAX_ADMIN_PASSWORD: INIT_PWD }, 'init-admin')
    if (!initOk) { failures.push(`${s.name}: 初始化失败`); return }
  }

  const api = spawnProcess(process.execPath, ['src/server.js'], backendRoot,
    { ...baseEnv, PORT: String(apiPort), ...(s.backendEnvObj || {}) }, `${s.name}-backend`, laneChildren)
  if (!(await waitHealth(apiPort))) {
    failures.push(`${s.name}: 后端健康检查超时`)
    const logs = laneChildren.find((c) => c.child === api)?.logs.join('') || ''
    console.error(logs.slice(-2000))
    await stopAll(laneChildren)
    return
  }

  if ((!useTemplate || variant === 'initial') && s.adminPwd) await prepareAdminPassword(apiPort, s.adminPwd)
  if (s.seedCount) await seedCredentials(apiPort, s.adminPwd || INIT_PWD, s.seedCount)

  let frontUrl = null
  if (s.devServer) {
    const webPort = laneBase.nextWebPort()
    spawnProcess(process.execPath, [viteBin, '--port', String(webPort), '--strictPort'], frontendRoot,
      { VITE_API_PROXY_TARGET: `http://127.0.0.1:${apiPort}`, CERTIMAX_TEST_MODE: '1', BROWSER: 'none' }, `${s.name}-frontend`, laneChildren)
    const deadline = Date.now() + 20000
    let ready = false
    while (Date.now() < deadline) {
      try { const r = await fetch(`http://localhost:${webPort}/`); if (r.ok) { ready = true; break } } catch {}
      await sleep(100)
    }
    if (!ready) { failures.push(`${s.name}: 前端 dev 启动超时`); await stopAll(laneChildren); return }
    frontUrl = `http://localhost:${webPort}`
  }

  const ok = await runCommand(process.execPath, [s.file], backendRoot, makeEnv(baseEnv, s, laneBase, frontUrl), s.name)
  if (!ok) failures.push(`${s.name}: 测试未通过`)
  await stopAll(laneChildren)
}

async function runLane(laneIndex, scenarios, templateDirs) {
  const laneChildren = []
  const laneBase = {
    index: laneIndex,
    root: path.join(tempRoot, `w${laneIndex}`),
    scenarioNo: 0,
    apiPort: 3100 + laneIndex * 100,
    webPort: 5200 + laneIndex * 100,
    nextPorts() { this.apiPort += 2; return { apiPort: this.apiPort } },
    nextWebPort() { this.webPort += 2; return this.webPort }
  }
  fs.mkdirSync(laneBase.root, { recursive: true })
  try {
    for (const s of scenarios) await runScenario(s, laneBase, laneChildren, templateDirs)
  } finally {
    await stopAll(laneChildren)
  }
}

async function main() {
  console.log(`临时根目录：${tempRoot}`)
  console.log(`端口策略：API 从 3102 起，每 worker 占 100 端口段，不使用 3000/5173；并行 worker=${workerCount}`)
  console.log(`前端策略：整轮单次构建（可复用 dist）+ Express 同源托管 dist；测试 Cookie Secure=0`)

  if (!ciMode) {
    const before = checkDelivery('测试前交付库校验')
    if (!before.ok) { console.error('测试前交付库校验失败，终止'); process.exit(1) }
  } else {
    console.log('CI 模式：跳过交付库校验（CI 不持有本地交付库）')
  }

  const selected = selectScenarios()
  if (!selected.length) {
    console.error(`未找到匹配场景：phase=${phaseArg} only=${onlyArg}`)
    process.exit(1)
  }
  console.log(`选中场景：${selected.length} 个（API ${selected.filter((s) => !s.frontend).length} / E2E ${selected.filter((s) => s.frontend).length}）`)

  // 前端构建策略（--phase=e2e / all / --only 行为一致）：
  // - 需要前端的场景才涉及构建；test:ci 全 API 不受影响。
  // - 设置 CERTIMAX_TEST_SKIP_BUILD=1 或 --skip-build 时复用已有 dist（必须存在 index.html），否则构建失败立即中止。
  // - --only 调试模式同样复用已有 dist（必须存在 index.html）。
  const needsFrontend = selected.some((s) => s.frontend)
  if (!needsFrontend) {
    console.log('前端策略：本轮全 API 场景，无需构建')
  } else if (skipBuild || onlyArg) {
    if (!fs.existsSync(distIndexHtml)) {
      throw new Error(`跳过前端构建要求 ${distIndexHtml} 存在，未找到（请先运行前端构建或检查 dist artifact），立即中止回归`)
    }
    console.log(`复用已有 dist，跳过前端构建（${distIndexHtml}）`)
  } else {
    await runBuild()
  }

  // 两个 dev 模式断言场景（phase1-e2e / alpha20-ui）需要 frontend node_modules 中的 vite
  const devScenarios = selected.filter((s) => s.devServer)
  if (devScenarios.length && !fs.existsSync(viteBin)) {
    throw new Error(`场景 ${devScenarios.map((s) => s.name).join(', ')} 需要 Vite dev，但缺少 ${viteBin}（请在 frontend 目录执行 npm ci），立即中止回归`)
  }

  // 模板库：两种变体在独立子进程生成，避免污染 runner 自身 env 与交付库
  const templateDirs = {}
  for (const variant of ['changed', 'initial']) {
    if (!selected.some((s) => !FRESH_INIT.has(s.name) && (s.frontend ? 'changed' : 'initial') === variant)) continue
    templateDirs[variant] = path.join(tempRoot, `template-${variant}`)
    const ok = await runCommand(process.execPath, ['scripts/test-template.mjs', '--out', templateDirs[variant], `--variant=${variant}`],
      backendRoot, { NODE_ENV: 'test' }, `test-template-${variant}`)
    if (!ok) throw new Error(`测试模板(${variant})生成失败，立即中止回归`)
  }

  // 共享浏览器服务：所有 E2E 场景复用同一 Chromium 进程，每场景独立 context
  if (selected.some((s) => s.frontend)) {
    const { launchBrowserServer } = await import('./helpers/e2e.mjs')
    browserServer = await launchBrowserServer()
    browserWs = browserServer.wsEndpoint()
    console.log(`共享浏览器已启动：${browserWs}`)
  }

  try {
    if (workerCount === 1) {
      await runLane(0, selected, templateDirs)
    } else {
      const lanes = Array.from({ length: workerCount }, () => [])
      selected.forEach((s, i) => {
        const target = SERIAL.has(s.name) ? 0 : i % workerCount
        lanes[target].push(s)
      })
      await Promise.all(lanes.map((list, i) => runLane(i, list, templateDirs)))
    }
  } finally {
    if (browserServer) {
      try { await browserServer.close() } catch {}
      console.log('  [cleanup] 已停止共享浏览器')
    }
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
  // 脱敏失败断言摘要（仅断言名与场景名，不含实际值/密码/密钥/数据库内容），供 CI 上传 artifact
  if (process.env.CERTIMAX_TEST_FAILURE_SUMMARY && (failures.length || failureAssertions.length)) {
    const summary = [
      'CertiMax 回归失败断言摘要（已脱敏，仅含断言名称）',
      ...failures.map((f) => `[场景] ${f}`),
      ...failureAssertions
    ].join('\n') + '\n'
    try {
      fs.mkdirSync(path.dirname(path.resolve(process.env.CERTIMAX_TEST_FAILURE_SUMMARY)), { recursive: true })
      fs.writeFileSync(process.env.CERTIMAX_TEST_FAILURE_SUMMARY, summary, 'utf-8')
      console.log(`失败断言摘要已写入：${process.env.CERTIMAX_TEST_FAILURE_SUMMARY}`)
    } catch (e) { console.error('写入失败断言摘要失败：', e.message) }
  }
  process.exit(failures.length ? 1 : 0)
}

main().catch((e) => {
  console.error('runner 异常：', e)
  browserServer?.close().catch(() => {})
  process.exit(1)
})
