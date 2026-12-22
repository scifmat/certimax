-- CertiMax 阶段 5：续期工作流 + 导入导出
-- 版本：005。只增不改 001-004；金额以分存储；日期 YYYY-MM-DD；时间戳 UTC ISO 8601。
-- 同一凭证同一时刻仅一个未关闭续期任务用部分唯一索引实现（BR-06 / 技术 4.3）。

CREATE TABLE IF NOT EXISTS renewal_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  credential_id INTEGER NOT NULL REFERENCES credentials(id),
  trigger_type TEXT NOT NULL CHECK (trigger_type IN ('MANUAL', 'ALERT', 'REVIEW')),
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'IN_PROGRESS', 'PENDING_VERIFY', 'COMPLETED', 'CANCELLED')),
  assignee_user_id INTEGER NOT NULL REFERENCES users(id),
  created_by INTEGER NOT NULL REFERENCES users(id),
  started_at TEXT,
  due_date TEXT NOT NULL,
  cost_actual_cents INTEGER,
  cost_currency TEXT NOT NULL DEFAULT 'CNY',
  new_expiry_date TEXT,
  new_is_long_term INTEGER NOT NULL DEFAULT 0,
  new_review_date TEXT,
  completion_notes TEXT,
  cancel_reason TEXT,
  reject_reason TEXT,
  verified_by INTEGER REFERENCES users(id),
  verified_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_renewal_cred_status ON renewal_tasks(credential_id, status);
CREATE INDEX IF NOT EXISTS idx_renewal_assignee_status ON renewal_tasks(assignee_user_id, status);
CREATE INDEX IF NOT EXISTS idx_renewal_due ON renewal_tasks(due_date);
CREATE INDEX IF NOT EXISTS idx_renewal_status ON renewal_tasks(status);
-- 未关闭状态（PENDING/IN_PROGRESS/PENDING_VERIFY）中同一凭证唯一
CREATE UNIQUE INDEX IF NOT EXISTS idx_renewal_open_credential_unique
  ON renewal_tasks(credential_id)
  WHERE status IN ('PENDING', 'IN_PROGRESS', 'PENDING_VERIFY');

-- 续期证据附件：字段与 credential_files 一致，关联 task_id；不进入凭证附件列表。
CREATE TABLE IF NOT EXISTS renewal_task_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES renewal_tasks(id),
  file_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  file_type TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  sha256 TEXT NOT NULL DEFAULT '',
  uploaded_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  deleted_at TEXT,
  deleted_by INTEGER REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_renewal_files_task ON renewal_task_files(task_id, deleted_at);

-- 导入批次记录（需求 8.3 / FR-IMP-08）
CREATE TABLE IF NOT EXISTS import_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_name TEXT NOT NULL,
  total_rows INTEGER NOT NULL DEFAULT 0,
  success_rows INTEGER NOT NULL DEFAULT 0,
  fail_rows INTEGER NOT NULL DEFAULT 0,
  error_file_path TEXT,
  imported_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_import_batches_time ON import_batches(created_at);

-- 导入暂存：批次号 + 30 分钟过期 + 过期清理；只存校验通过行的载荷，不长期残留业务数据。
CREATE TABLE IF NOT EXISTS import_staging_batches (
  batch_id TEXT PRIMARY KEY,
  file_name TEXT NOT NULL,
  total_rows INTEGER NOT NULL DEFAULT 0,
  ok_rows INTEGER NOT NULL DEFAULT 0,
  fail_rows INTEGER NOT NULL DEFAULT 0,
  error_file_path TEXT,
  imported_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_import_staging_expiry ON import_staging_batches(expires_at);

CREATE TABLE IF NOT EXISTS import_staging_rows (
  batch_id TEXT NOT NULL REFERENCES import_staging_batches(batch_id),
  row_no INTEGER NOT NULL,
  payload_json TEXT NOT NULL,
  PRIMARY KEY (batch_id, row_no)
);
