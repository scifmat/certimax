// 健康检查（技术 9.8）：进程状态、数据库可读写、数据盘剩余空间、最近定时任务状态与时间。
import fs from 'node:fs'
import { getDb } from '../../db/index.js'
import { config } from '../../config/index.js'

function diskInfo() {
  try {
    if (typeof fs.statfsSync === 'function') {
      const s = fs.statfsSync(config.dataDir)
      const free = s.bavail * s.bsize
      const total = s.blocks * s.bsize
      return { freeBytes: free, totalBytes: total, freePercent: total ? Math.round((free / total) * 100) : null }
    }
    // 老版本 Node 兜底：仅报告数据目录是否可写
    fs.accessSync(config.dataDir, fs.constants.W_OK)
    return { freeBytes: null, totalBytes: null, freePercent: null }
  } catch { return { freeBytes: null, totalBytes: null, freePercent: null, error: '无法读取数据目录状态' } }
}

// 公共未鉴权健康检查：仅返回最小必要存活信息，不暴露进程、主机、磁盘、任务详情
export function publicHealthStatus() {
  const detailed = healthStatus()
  return { status: detailed.status, time: detailed.time }
}

export function healthStatus() {
  const startedAt = healthStatus.startedAt || (healthStatus.startedAt = new Date().toISOString())
  let database = 'ok'
  try {
    const db = getDb()
    db.prepare('SELECT 1 AS ok').get()
    // BEGIN IMMEDIATE 获取写锁后立即回滚：验证可写且不修改任何数据/结构
    db.exec('BEGIN IMMEDIATE')
    db.exec('ROLLBACK')
  } catch { database = 'error' }

  let lastJob = null
  try {
    lastJob = getDb().prepare('SELECT job_name, status, started_at, finished_at FROM job_runs ORDER BY started_at DESC LIMIT 1').get() || null
  } catch { /* 忽略 */ }

  return {
    status: database === 'ok' ? 'up' : 'degraded',
    time: new Date().toISOString(),
    process: { uptimeSeconds: Math.floor(process.uptime()), startedAt, pid: process.pid, nodeVersion: process.version },
    database: { status: database, path: 'ok' },
    disk: diskInfo(),
    lastJob
  }
}
