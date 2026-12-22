// 版本号显示在单一来源：构建时由 vite.config.js 从根目录 VERSION 注入 __APP_VERSION__。
// 发布时只改根目录 VERSION，前端显示自动同步，无需在此硬编码。

export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0-alpha.01'

/** 展示用版本：1.0.0-alpha.01 → v1.0 Alpha.01 */
export function displayVersion() {
  const [core, pre] = String(APP_VERSION).split('-')
  if (!pre) return `v${core}`
  const segments = pre.split('.')
  const label = segments.map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join(' ')
  return `v${core} ${label}`
}
