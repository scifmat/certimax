// 启动入口：环境准备 → 迁移 → 种子 → 密钥自检 → 初始化管理员 → 定时任务 → 监听。
import { config, ensureRuntimeDirs } from './config/index.js'
import { getDb, closeDb } from './db/index.js'
import { runMigrations } from '../scripts/migrate.js'
import { seedBaseData } from './db/seeds.js'
import { loadMasterKey, assertVaultIntegrity } from './utils/crypto.js'
import { ensureSuperAdmin } from './modules/auth/bootstrap.js'
import { recoverInterruptedBackups } from './modules/backup/service.js'
import { createApp } from './app.js'
import { logger } from './utils/logger.js'

async function main() {
  ensureRuntimeDirs()
  logger.info('启动 CertiMax 后端...')

  logger.info('执行数据库迁移...')
  await runMigrations()
  logger.info('初始化基础数据...')
  seedBaseData()

  // R2-17：单进程启动时不可能有正在跑的备份，清理残留 RUNNING 记录
  const interrupted = recoverInterruptedBackups()
  if (interrupted) logger.info(`已清理 ${interrupted} 条中断的备份记录（RUNNING → FAILED）`)

  // 主密钥自检 + 密文完整性校验：有密文但密钥缺失/解密失败时拒绝启动
  try {
    loadMasterKey()
    assertVaultIntegrity(getDb())
  } catch (e) {
    logger.error({ err: e.message }, '主密钥/密文完整性自检失败')
    closeDb()
    process.exit(1)
  }

  logger.info('检查超级管理员...')
  const admin = await ensureSuperAdmin()
  if (admin.created) {
    logger.info(`已创建超级管理员：${admin.account}`)
    if (admin.password) {
      logger.info(`初始密码（随机生成，仅此一次）：${admin.password}`)
      logger.info(`初始密码文件：${config.bootstrapPasswordFile}`)
    }
  } else if (admin.skipped) {
    logger.info('已存在启用的超级管理员，跳过初始化。')
  }

  const app = createApp()
  const server = app.listen(config.port, '127.0.0.1', () => {
    logger.info(`CertiMax 后端已启动：http://127.0.0.1:${config.port}`)
    // 定时任务（测试设 CERTIMAX_DISABLE_JOBS=1 可禁用，避免补跑干扰测试）
    if (process.env.CERTIMAX_DISABLE_JOBS !== '1') {
      import('./modules/alerts/jobs.js').then(({ startJobs }) => startJobs()).catch((e) => logger.error({ err: e.message }, '定时任务启动失败'))
    }
  })

  const shutdown = () => {
    logger.info('正在关闭服务...')
    server.close(() => { closeDb(); process.exit(0) })
    setTimeout(() => { closeDb(); process.exit(0) }, 3000).unref()
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

main().catch((e) => {
  logger.error({ err: e.message }, '启动失败')
  closeDb()
  process.exit(1)
})
