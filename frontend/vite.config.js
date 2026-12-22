import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'
import { readFileSync, writeFileSync, copyFileSync, mkdirSync, existsSync, statSync, readdirSync } from 'node:fs'
import path from 'node:path'

// 版本号单一来源：根目录 VERSION（发布时只需改这一处）
const APP_VERSION = readFileSync(fileURLToPath(new URL('../VERSION', import.meta.url)), 'utf-8').trim()

// 复制文件：受限文件系统上 copyFileSync 可能因 copy_file_range 被拦截抛 EPERM，
// 降级为 readFileSync+writeFileSync（同 backend/scripts/migrate.js 的策略）。
function copyFileRobust(src, dest) {
  try {
    copyFileSync(src, dest)
  } catch (e) {
    if (e.code === 'EPERM' || e.code === 'ENOSYS' || e.code === 'EOPNOTSUPP') {
      writeFileSync(dest, readFileSync(src))
      return
    }
    throw e
  }
}

// 自行复制 public/ → dist/：关闭 Vite 内置 copyPublicDir，避免受限文件系统上
// 内部 copyFileSync 抛 EPERM 导致构建中止；closeBundle 时递归复制并降权。
function copyPublicDirPlugin(publicDir, outDir) {
  return {
    name: 'certimax-copy-public-robust',
    apply: 'build',
    closeBundle() {
      if (!existsSync(publicDir)) return
      const walk = (from, to) => {
        mkdirSync(to, { recursive: true })
        for (const name of readdirSync(from)) {
          const src = path.join(from, name)
          const dest = path.join(to, name)
          if (statSync(src).isDirectory()) walk(src, dest)
          else copyFileRobust(src, dest)
        }
      }
      walk(publicDir, outDir)
    }
  }
}

// 正式版前端：开发时把 /api 代理到后端；生产由 Express 同源托管 dist。
// 测试模式必须显式设置 VITE_API_PROXY_TARGET，禁止默认代理到交付库 3000。
const proxyTarget = process.env.VITE_API_PROXY_TARGET || process.env.VITE_API_TARGET || 'http://127.0.0.1:3000'
if (process.env.CERTIMAX_TEST_MODE === '1' && !process.env.VITE_API_PROXY_TARGET) {
  throw new Error('CERTIMAX_TEST_MODE=1 时必须显式设置 VITE_API_PROXY_TARGET（禁止默认代理到 3000）')
}

// 强制让相对 src 的 publicDir/outDir 指向项目根，避免构建 cwd 差异
const projectRoot = fileURLToPath(new URL('.', import.meta.url))
const publicDir = path.join(projectRoot, 'public')
const outDir = path.join(projectRoot, 'dist')

export default defineConfig({
  plugins: [vue(), copyPublicDirPlugin(publicDir, outDir)],
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  server: {
    port: 5173,
    open: false,
    proxy: {
      '/api': {
        target: proxyTarget,
        changeOrigin: true
      }
    }
  },
  build: {
    chunkSizeWarningLimit: 2500,
    // Vite 6.x 关闭内置 public 复制的正确开关是 build.copyPublicDir；
    // 顶层 publicDir 必须保留（支持 SFC 中 src="/logo.png" 解析）。
    // 由 certimax-copy-public-robust 插件在 closeBundle 时降级复制。
    copyPublicDir: false,
    outDir: 'dist'
  }
})
