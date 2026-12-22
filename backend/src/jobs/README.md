# jobs
定时任务（node-cron，Asia/Shanghai）。预警计算（每日 08:00）、通知清理（每日 03:00）、会话清理（每小时）、每日备份。含任务锁（`job_runs` 表）与启动补跑。
计划文件：`alert-job.js`、`cleanup-job.js`、`backup-job.js`、`scheduler.js`。
