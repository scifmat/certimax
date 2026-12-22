// 版本号单一来源工具：根目录 VERSION 是唯一权威。
// 用法：
//   node scripts/version.mjs        # 打印当前版本
//   node scripts/version.mjs --sync # 将 VERSION 同步到 backend/frontend 的 package.json
// 发布流程：改 VERSION → node scripts/version.mjs --sync → 更新 CHANGELOG → 测试 → tag。
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const version = readFileSync(path.join(root, 'VERSION'), 'utf-8').trim()
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error(`VERSION 格式非法：${version}（应为 semver，如 1.0.0-alpha.01）`)
  process.exit(1)
}
if (process.argv.includes('--sync')) {
  // package.json 与 package-lock.json（含 packages[""].version）均需同步，否则 npm ci 可能报版本不一致
  for (const p of ['backend/package.json', 'frontend/package.json', 'backend/package-lock.json', 'frontend/package-lock.json']) {
    const file = path.join(root, p)
    const json = JSON.parse(readFileSync(file, 'utf-8'))
    json.version = version
    if (json.packages && json.packages['']) json.packages[''].version = version
    writeFileSync(file, JSON.stringify(json, null, 2) + '\n')
    console.log(`已同步 ${p} → ${version}`)
  }
} else {
  console.log(version)
}
