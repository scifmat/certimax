// 定时任务调度（技术文档 3.9）：node-cron 进程内调度，Asia/Shanghai，任务锁防重入，启动补跑。
import cron from 'node-cron'
import { getDb, nowISO, audit } from '../../db/index.js'
import { configValue, configNumber } from '../../db/index.js'
import { runAlertComputation, cleanupNotifications } from './service.js'
import { cleanupStaging } from '../import-export/service.js'
import { cleanupExpiredExports } from '../certificate-exports/service.js'
import { onConfigChange } from '../config/service.js'

const JOBS = {}
let started = false
let alertTask = null

function todayStr() { return nowISO().slice(0, 10) }

// 任务锁：插入 RUNNING 记录；唯一索引冲突表示正在执行，拒绝重入
function acquireLock(jobName) {
  const db = getDb()
  try {
    const info = db.prepare(`INSERT INTO job_runs (job_name, started_at, status, summary_json, error_message, run_date)
      VALUES (?, ?, 'RUNNING', '{}', '', ?)`).run(jobName, nowISO(), todayStr())
    return Number(info.lastInsertRowid)
  } catch (e) {
    if (String(e.code).includes('CONSTRAINT')) return null // 已有 RUNNING
    throw e
  }
}

function finishLock(runId, status, summary, error = '') {
  getDb().prepare(`UPDATE job_runs SET finished_at = ?, status = ?, summary_json = ?, error_message = ? WHERE id = ?`)
    .run(nowISO(), status, JSON.stringify(summary || {}), error, runId)
}

// 执行预警计算（带锁 + 审计 + 失败保留上次结果）
export function executeAlertJob({ baseDate = null, actor = null } = {}) {
  const runId = acquireLock('alert-computation')
  if (runId === null) return { skipped: true, reason: '任务正在执行中，拒绝重入' }
  try {
    const result = runAlertComputation(baseDate)
    finishLock(runId, 'SUCCESS', result)
    if (actor) {
      audit({ actorUserId: actor.id, actorAccount: actor.login_account, action: 'ALERT_JOB_RUN',
        targetType: 'SYSTEM', detail: { generated: result.generated, scanned: result.scanned } })
    }
    return { runId, ...result }
  } catch (e) {
    // 失败保留上次结果：本次仅记失败状态与原因
    finishLock(runId, 'FAILED', {}, e.message)
    console.error('[alert-job] 执行失败:', e.message)
    return { runId, error: e.message }
  }
}

// 执行通知清理
export function executeCleanupJob() {
  const runId = acquireLock('notification-cleanup')
  if (runId === null) return { skipped: true }
  try {
    const result = cleanupNotifications()
    // 导入暂存 30 分钟过期清理（技术 3.11）：不长期残留业务数据
    result.stagingCleaned = cleanupStaging()
    result.exportCleaned = cleanupExpiredExports()
    finishLock(runId, 'SUCCESS', result)
    return { runId, ...result }
  } catch (e) {
    finishLock(runId, 'FAILED', {}, e.message)
    return { runId, error: e.message }
  }
}

// 会话清理：删除已撤销、已过期、空闲超时的会话
export function executeSessionCleanup() {
  try {
    const db = getDb()
    const idle = configNumber('sessionIdleMinutes', 30)
    const idleCutoff = new Date(Date.now() - idle * 60000).toISOString()
    const now = nowISO()
    const info = db.prepare(`DELETE FROM sessions WHERE revoked_at IS NOT NULL OR expires_at < ? OR last_active_at < ?`).run(now, idleCutoff)
    return { deleted: info.changes }
  } catch { return { deleted: 0 } }
}

// 启动补跑：检查当日预警计算是否已成功执行，未执行则补跑一次
export function catchUpIfNeeded() {
  const db = getDb()
  const done = db.prepare("SELECT 1 FROM job_runs WHERE job_name = 'alert-computation' AND status = 'SUCCESS' AND run_date = ? LIMIT 1").get(todayStr())
  if (!done) {
    console.log('[alert-job] 当日未执行预警计算，启动补跑一次')
    return executeAlertJob()
  }
  return { skipped: true, reason: '当日已执行' }
}

// 按当前配置排程预警计算；配置变更时即时重排，无需重启。
export function scheduleAlertJob() {
  const jobTime = configValue('alertJobTime', '08:00')
  const [hh, mm] = String(jobTime).split(':').map(Number)
  const cronExpr = `${Number.isFinite(mm) ? mm : 0} ${Number.isFinite(hh) ? hh : 8} * * *`
  if (alertTask) alertTask.stop()
  alertTask = cron.schedule(cronExpr, () => executeAlertJob(), { timezone: 'Asia/Shanghai' })
  return jobTime
}

// 启动调度器
export function startJobs() {
  if (started) return
  started = true
  const jobTime = scheduleAlertJob()
  cron.schedule('0 3 * * *', () => executeCleanupJob(), { timezone: 'Asia/Shanghai' })
  cron.schedule('0 * * * *', () => executeSessionCleanup(), { timezone: 'Asia/Shanghai' })
  onConfigChange((key) => { if (key === 'alertJobTime') console.log(`[jobs] 预警计算时间已更新为 ${scheduleAlertJob()}`) })

  // 启动补跑（异步不阻塞监听）
  setTimeout(() => { try { catchUpIfNeeded() } catch (e) { console.error('[alert-job] 补跑失败:', e.message) } }, 1000)
  console.log(`[jobs] 定时任务已启动：预警计算 ${jobTime}，通知清理 03:00，会话清理 每小时`)
}

// 供测试/手动触发查询执行记录
export function listJobRuns(jobName, limit = 20) {
  const db = getDb()
  if (jobName) return db.prepare('SELECT * FROM job_runs WHERE job_name = ? ORDER BY started_at DESC LIMIT ?').all(jobName, limit)
  return db.prepare('SELECT * FROM job_runs ORDER BY started_at DESC LIMIT ?').all(limit)
}
