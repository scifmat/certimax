-- CertiMax 阶段 4：站内通知、定时任务执行记录
-- 版本：004。只增不改 001-003。

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  type TEXT NOT NULL,
  level TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  credential_id INTEGER REFERENCES credentials(id),
  task_id INTEGER,
  link_type TEXT NOT NULL DEFAULT 'CREDENTIAL',
  is_read INTEGER NOT NULL DEFAULT 0,
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notif_user_read_time ON notifications(user_id, is_read, created_at);
CREATE INDEX IF NOT EXISTS idx_notif_user_cred_level ON notifications(user_id, credential_id, level);

CREATE TABLE IF NOT EXISTS job_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_name TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT NOT NULL DEFAULT 'RUNNING',
  summary_json TEXT NOT NULL DEFAULT '{}',
  error_message TEXT NOT NULL DEFAULT '',
  run_date TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_job_runs_name_date ON job_runs(job_name, run_date);
-- 同一任务同一时刻只允许一个 RUNNING 记录（防重入）
CREATE UNIQUE INDEX IF NOT EXISTS idx_job_runs_running ON job_runs(job_name) WHERE status = 'RUNNING';

-- 修正预警级别命名：需求 5.6.1 为 ATTENTION（关注），种子 001 误写为 NOTICE。
-- 只增数据修正，不改 001 文件本身。
UPDATE alert_rules SET level = 'ATTENTION' WHERE level = 'NOTICE';
