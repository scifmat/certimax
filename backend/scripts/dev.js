// 开发启动器：自动选择能加载原生模块的 Node 版本，避免 NODE_MODULE_VERSION 不匹配。
// 逻辑：优先用当前 Node 探测 better-sqlite3；不匹配则逐个探测候选 Node 22，选第一个能加载的。
// 这是 npm run dev / npm run start 的入口（源码，随仓库分发）。
import { spawnSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const backendRoot = path.resolve(__dirname, '..')
const noWatch = process.argv.includes('--no-watch')
const serverArgs = [...(noWatch ? [] : ['--watch']), path.join(backendRoot, 'src', 'server.js')]

function canLoadNative(exe) {
  // 注意：better-sqlite3 的原生绑定在实例化时才加载，仅 require() 不会暴露 ABI 不匹配。
  const probe = "const D=require('better-sqlite3'); new D(':memory:').close()"
  const r = spawnSync(exe, ['-e', probe], { cwd: backendRoot, encoding: 'utf-8' })
  return r.status === 0
}

// 候选 Node 22：优先环境变量，其次探测常见安装位置（逐个人选，不用写死的个人路径兜底）
function candidateNodePaths() {
  const env = process.env.CERTIMAX_NODE22_PATH
  const list = env ? [env] : []
  if (process.platform === 'win32') {
    const home = process.env.USERPROFILE || process.env.HOME || ''
    list.push(path.join(home, '.workbuddy', 'binaries', 'node', 'versions', '22.23.4-6', 'node.exe'))
    // 系统 Program Files 的 node 也纳入候选（可能是 22 也可能是 25，靠 canLoadNative 区分）
    list.push('C:\\Program Files\\nodejs\\node.exe')
  } else {
    list.push('/usr/local/bin/node', '/usr/bin/node')
  }
  return [...new Set(list.filter(Boolean))]
}

function start(exe, label) {
  console.log(`${label}（${exe}）启动后端：src/server.js`)
  const child = spawn(exe, serverArgs, { cwd: backendRoot, stdio: 'inherit' })
  child.on('exit', (code) => process.exit(code ?? 0))
  child.on('error', (e) => { console.error('后端启动失败：', e.message); process.exit(1) })
  // systemd/终端的停止信号转发给真正的服务进程，由其 graceful shutdown（server.js 处理 SIGTERM）
  for (const sig of ['SIGTERM', 'SIGINT']) {
    process.on(sig, () => { if (child.exitCode === null) { try { child.kill(sig) } catch {} } })
  }
}

if (canLoadNative(process.execPath)) {
  start(process.execPath, `使用当前 Node ${process.version}`)
} else {
  const alt = candidateNodePaths().find((p) => existsSync(p) && canLoadNative(p))
  if (alt) {
    console.log(`当前 Node ${process.version} 与原生模块 ABI 不匹配，自动切换到兼容 Node`)
    start(alt, '使用兼容 Node')
  } else {
    console.error('原生模块与当前 Node 版本不匹配，且未找到可加载原生模块的 Node 22。')
    console.error('请安装 Node 22 LTS、设置 CERTIMAX_NODE22_PATH 指向 node.exe，或执行 npm rebuild better-sqlite3。')
    process.exit(1)
  }
}
