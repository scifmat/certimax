-- CertiMax 阶段 3：附件、凭证保险库、敏感查看二次确认计数
-- 版本：003。只增不改 001/002。

CREATE TABLE IF NOT EXISTS credential_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  credential_id INTEGER NOT NULL REFERENCES credentials(id),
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
CREATE INDEX IF NOT EXISTS idx_cred_files_cred ON credential_files(credential_id, deleted_at);

CREATE TABLE IF NOT EXISTS credential_secrets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  credential_id INTEGER NOT NULL REFERENCES credentials(id),
  secret_type TEXT NOT NULL,
  encrypted_value BLOB NOT NULL,
  iv BLOB NOT NULL,
  auth_tag BLOB NOT NULL,
  key_version INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL,
  UNIQUE (credential_id, secret_type)
);
CREATE INDEX IF NOT EXISTS idx_cred_secrets_cred ON credential_secrets(credential_id);

-- 敏感查看二次确认失败计数/锁定：独立于登录锁定字段，不混用 users.failed_login_count
CREATE TABLE IF NOT EXISTS secret_view_attempts (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  updated_at TEXT NOT NULL
);

-- 审计日志索引补齐（表与只追加触发器在 001 已建，此处只补索引，不改 001）
CREATE INDEX IF NOT EXISTS idx_audit_result ON audit_logs(result);
CREATE INDEX IF NOT EXISTS idx_audit_target ON audit_logs(target_type, target_id);
