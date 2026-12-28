// 010 分类与扩展字段增强 companion（事务内执行、幂等、只增不改）
// 新增 8 个结构化列：CA 私钥保管方式 1 个 + 知识产权与授权许可专属 7 个。
const NEW_COLUMNS = [
  ['key_custody', 'TEXT'],
  ['ip_registration_no', 'TEXT'],
  ['ip_type', 'TEXT'],
  ['right_holder', 'TEXT'],
  ['jurisdiction', 'TEXT'],
  ['licensor_name', 'TEXT'],
  ['license_scope', 'TEXT'],
  ['license_region', 'TEXT']
]

const NEW_INDEXES = [
  'CREATE INDEX IF NOT EXISTS idx_cred_key_custody ON credentials(key_custody)',
  'CREATE INDEX IF NOT EXISTS idx_cred_ip_registration_no ON credentials(ip_registration_no)',
  'CREATE INDEX IF NOT EXISTS idx_cred_ip_type ON credentials(ip_type)'
]

export function run(db) {
  const existing = new Set(db.prepare('PRAGMA table_info(credentials)').all().map((r) => r.name))
  for (const [name, type] of NEW_COLUMNS) {
    if (!existing.has(name)) db.exec(`ALTER TABLE credentials ADD COLUMN ${name} ${type}`)
  }
  for (const sql of NEW_INDEXES) db.exec(sql)
}
