-- CertiMax 阶段 2：凭证台账与变更历史
-- 版本：002。只增不改；金额以分为单位；标签 JSON 文本；状态为计算值不落库。

CREATE TABLE IF NOT EXISTS credentials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL,
  subcategory TEXT NOT NULL,
  name TEXT NOT NULL,
  owner_user_id INTEGER NOT NULL REFERENCES users(id),
  owner_dept_id INTEGER NOT NULL REFERENCES departments(id),
  custodian_user_id INTEGER REFERENCES users(id),
  account_owner_user_id INTEGER REFERENCES users(id),
  lifecycle TEXT NOT NULL DEFAULT 'ACTIVE',
  is_long_term INTEGER NOT NULL DEFAULT 0,
  effective_date TEXT,
  expiry_date TEXT,
  review_date TEXT,
  issuing_authority TEXT,
  notes TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  silence_until TEXT,
  silence_reason TEXT,
  -- A 资质证照 / B 员工个人证书 共用
  certificate_number TEXT,
  scope TEXT,
  original_location TEXT,
  holder_name TEXT,
  major_or_specialty TEXT,
  education_level TEXT,
  continuing_education_required INTEGER NOT NULL DEFAULT 0,
  continuing_education_status TEXT,
  -- C CA 数字证书
  ca_brand TEXT,
  certificate_serial TEXT,
  fingerprint_sha256 TEXT,
  covered_domains TEXT,
  purchase_platform TEXT,
  cost_cents INTEGER,
  cost_currency TEXT NOT NULL DEFAULT 'CNY',
  purchase_date TEXT,
  renewal_date TEXT,
  auto_renewal INTEGER NOT NULL DEFAULT 0,
  deployment_location TEXT,
  private_key_location TEXT,
  pin_password_hint TEXT,
  -- D 平台账号凭据（密码不落此表，引用保险库记录，阶段 3 接入）
  platform_name TEXT,
  account_identifier TEXT,
  account_type TEXT,
  login_url TEXT,
  password_secret_id INTEGER,
  registration_info TEXT,
  associated_phone TEXT,
  associated_email TEXT,
  permission_level TEXT,
  mfa_enabled INTEGER NOT NULL DEFAULT 0,
  last_password_change TEXT,
  -- 归档与时间戳（updated_at 用于并发编辑冲突检测）
  ext_json TEXT,
  archived_at TEXT,
  archived_by INTEGER REFERENCES users(id),
  archive_reason TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL
);

-- 需求 8.4 索引：筛选、排序、数据范围字段
CREATE INDEX IF NOT EXISTS idx_cred_category ON credentials(category, subcategory);
CREATE INDEX IF NOT EXISTS idx_cred_owner_user ON credentials(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_cred_owner_dept ON credentials(owner_dept_id);
CREATE INDEX IF NOT EXISTS idx_cred_custodian ON credentials(custodian_user_id);
CREATE INDEX IF NOT EXISTS idx_cred_account_owner ON credentials(account_owner_user_id);
CREATE INDEX IF NOT EXISTS idx_cred_expiry ON credentials(expiry_date);
CREATE INDEX IF NOT EXISTS idx_cred_lifecycle ON credentials(lifecycle);
CREATE INDEX IF NOT EXISTS idx_cred_updated ON credentials(updated_at);

-- 条件唯一性（BR-31）：未归档记录中同一平台下账号登录名唯一
CREATE UNIQUE INDEX IF NOT EXISTS idx_cred_platform_account_unique
  ON credentials(platform_name, account_identifier)
  WHERE lifecycle = 'ACTIVE' AND category = 'PLATFORM' AND platform_name IS NOT NULL AND account_identifier IS NOT NULL;

CREATE TABLE IF NOT EXISTS change_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  credential_id INTEGER NOT NULL REFERENCES credentials(id),
  field_name TEXT NOT NULL,
  old_value TEXT NOT NULL DEFAULT '',
  new_value TEXT NOT NULL DEFAULT '',
  changed_by INTEGER REFERENCES users(id),
  change_source TEXT NOT NULL DEFAULT 'MANUAL',
  changed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_change_cred_time ON change_logs(credential_id, changed_at);

-- 只追加保护：变更历史拒绝更新与删除
CREATE TRIGGER IF NOT EXISTS change_logs_no_update BEFORE UPDATE ON change_logs
BEGIN SELECT RAISE(ABORT, 'change_logs is append-only'); END;
CREATE TRIGGER IF NOT EXISTS change_logs_no_delete BEFORE DELETE ON change_logs
BEGIN SELECT RAISE(ABORT, 'change_logs is append-only'); END;
