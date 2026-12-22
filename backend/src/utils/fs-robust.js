// 受限文件系统健壮复制：copyFileSync 在某些只读挂载/沙箱/NFS 上会因
// copy_file_range 被拦截抛 EPERM/ENOSYS/EOPNOTSUPP，此时降级为读写复制。
// 统一工具供迁移备份、恢复脚本、前端构建插件等复用。
import fs from 'node:fs'
import path from 'node:path'

const FALLBACK_CODES = new Set(['EPERM', 'ENOSYS', 'EOPNOTSUPP'])

export function copyFileRobust(src, dest) {
  try {
    fs.copyFileSync(src, dest)
  } catch (e) {
    if (FALLBACK_CODES.has(e.code)) {
      fs.writeFileSync(dest, fs.readFileSync(src))
      return
    }
    throw e
  }
}

/** 递归复制目录（替代 fs.cpSync(recursive)），逐文件走 copyFileRobust */
export function copyDirRobust(src, dest) {
  if (!fs.existsSync(src)) return
  fs.mkdirSync(dest, { recursive: true })
  for (const name of fs.readdirSync(src)) {
    const from = path.join(src, name)
    const to = path.join(dest, name)
    if (fs.statSync(from).isDirectory()) copyDirRobust(from, to)
    else copyFileRobust(from, to)
  }
}
