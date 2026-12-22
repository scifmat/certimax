import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'
import { readFileSync } from 'node:fs'

// 版本号单一来源：根目录 VERSION（发布时只需改这一处）
const APP_VERSION = readFileSync(fileURLToPath(new URL('../VERSION', import.meta.url)), 'utf-8').trim()

// 正式版前端：开发时把 /api 代理到后端；生产由 Express 同源托管 dist。
// 测试模式必须显式设置 VITE_API_PROXY_TARGET，禁止默认代理到交付库 3000。
const proxyTarget = process.env.VITE_API_PROXY_TARGET || process.env.VITE_API_TARGET || 'http://127.0.0.1:3000'
if (process.env.CERTIMAX_TEST_MODE === '1' && !process.env.VITE_API_PROXY_TARGET) {
  throw new Error('CERTIMAX_TEST_MODE=1 时必须显式设置 VITE_API_PROXY_TARGET（禁止默认代理到 3000）')
}

export default defineConfig({
  plugins: [vue()],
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
    chunkSizeWarningLimit: 2500
  }
})
