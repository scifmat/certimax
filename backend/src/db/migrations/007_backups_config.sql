-- CertiMax 阶段 6：备份记录表（阶段 6 前未建）+ 系统配置种子补齐（只增不改 001–006，幂等）。
CREATE TABLE IF NOT EXISTS backups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_name TEXT NOT NULL,
  file_size INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT NOT NULL DEFAULT '',
  trigger_type TEXT NOT NULL DEFAULT 'manual' CHECK (trigger_type IN ('manual', 'scheduled')),
  status TEXT NOT NULL DEFAULT 'RUNNING' CHECK (status IN ('RUNNING', 'SUCCESS', 'FAILED')),
  error_message TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_backups_created ON backups(created_at);
CREATE INDEX IF NOT EXISTS idx_backups_status ON backups(status);
CREATE INDEX IF NOT EXISTS idx_backups_deleted ON backups(deleted_at);

-- 需求 5.12.1 可配置项：已有项不重复插入；UPDATE 不覆盖用户已修改的值。
INSERT OR IGNORE INTO system_configs (config_key, config_value, value_type, description, updated_by, updated_at)
VALUES
  ('siteName', '企业凭证台账管理系统', 'string', '站点名称', NULL, '2026-12-22T00:00:00.000Z'),
  ('uploadMaxSizeMb', '20', 'number', '单文件上传上限（MB）', NULL, '2026-12-22T00:00:00.000Z'),
  ('allowedFileTypes', 'pdf,jpg,png', 'array', '允许的附件类型', NULL, '2026-12-22T00:00:00.000Z'),
  ('sessionTtlHours', '8', 'number', '会话绝对有效期（小时）', NULL, '2026-12-22T00:00:00.000Z'),
  ('sessionIdleMinutes', '30', 'number', '会话空闲超时（分钟）', NULL, '2026-12-22T00:00:00.000Z'),
  ('loginMaxFailures', '5', 'number', '登录失败次数上限', NULL, '2026-12-22T00:00:00.000Z'),
  ('loginLockMinutes', '15', 'number', '账号锁定时长（分钟）', NULL, '2026-12-22T00:00:00.000Z'),
  ('alertJobTime', '08:00', 'string', '预警计算执行时间（HH:mm）', NULL, '2026-12-22T00:00:00.000Z'),
  ('reviewDaysBefore', '30', 'number', '复核提醒提前天数', NULL, '2026-12-22T00:00:00.000Z'),
  ('notificationReadRetentionDays', '180', 'number', '已读通知保留天数', NULL, '2026-12-22T00:00:00.000Z'),
  ('backupKeepCount', '30', 'number', '备份保留份数', NULL, '2026-12-22T00:00:00.000Z');
