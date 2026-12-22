// 初始化管理员命令（仅本机执行）：补建超管或显式重置其密码。
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ensureRuntimeDirs, config } from '../src/config/index.js'
import { runMigrations } from './migrate.js'
import { seedBaseData } from '../src/db/seeds.js'
import { ensureSuperAdmin } from '../src/modules/auth/bootstrap.js'
import { closeDb } from '../src/db/index.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const get = (name) => {
    const i = args.indexOf(`--${name}`)
    return i >= 0 ? args[i + 1] : undefined
  }
  const opts = { account: get('account'), password: get('password'), reset: args.includes('--reset') }
  try {
    ensureRuntimeDirs()
    console.log('执行数据库迁移...')
    await runMigrations()
    console.log('初始化基础数据...')
    seedBaseData()
    console.log('检查超级管理员...')
    const result = await ensureSuperAdmin(opts)
    if (result.skipped) {
      console.log('已存在启用的超级管理员，未重复创建。')
    } else if (result.reset) {
      console.log(`已重置超级管理员 ${result.account} 的密码（下次登录须改密），会话已全部撤销。`)
    } else {
      console.log(`已创建超级管理员：${result.account}`)
      if (result.password) console.log(`初始密码（随机生成）：${result.password}`)
      console.log(`初始密码文件：${config.bootstrapPasswordFile}`)
    }
    closeDb()
  } catch (e) {
    console.error('初始化管理员失败：', e.message)
    closeDb()
    process.exit(1)
  }
}
