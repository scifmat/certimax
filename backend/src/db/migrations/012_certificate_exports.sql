-- CertiMax 阶段 12：证照导出项目与明细（只增不改、幂等、迁移前自动备份）
-- 输出包 data/exports/ 为派生产物，不纳入备份；审计复用 audit_logs 只追加表。

CREATE TABLE IF NOT EXISTS certificate_export_projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'DRAFT',
  watermark_config_json TEXT NOT NULL DEFAULT '{}',
  expired_confirmed INTEGER NOT NULL DEFAULT 0,
  output_path TEXT,
  output_name TEXT,
  file_size INTEGER,
  item_count INTEGER NOT NULL DEFAULT 0,
  warning_json TEXT NOT NULL DEFAULT '[]',
  error_message TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL,
  generated_at TEXT,
  expires_at TEXT
);

CREATE TABLE IF NOT EXISTS certificate_export_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES certificate_export_projects(id),
  credential_id INTEGER NOT NULL REFERENCES credentials(id),
  file_id INTEGER NOT NULL REFERENCES credential_files(id),
  sort_order INTEGER NOT NULL DEFAULT 0,
  person_group_name TEXT NOT NULL DEFAULT '',
  person_unique_id TEXT NOT NULL DEFAULT '',
  output_name TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING',
  error_message TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cep_created ON certificate_export_projects(created_at);
CREATE INDEX IF NOT EXISTS idx_cep_status ON certificate_export_projects(status);
CREATE INDEX IF NOT EXISTS idx_cep_creator ON certificate_export_projects(created_by);
CREATE INDEX IF NOT EXISTS idx_cei_project ON certificate_export_items(project_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_cei_credential ON certificate_export_items(credential_id);
