// 011 界面副名统一 companion（事务内执行、幂等、只改旧默认值）
// 若发生了副名更新，补一条系统配置审计记录，便于追溯；重复执行 0 行更新、不写审计。
export function run(db) {
  const changed = db.prepare("SELECT COUNT(*) AS n FROM system_configs WHERE config_key = 'siteNameZh' AND config_value = '企业凭证管理平台'").get().n
  if (!changed) return
  const exists = db.prepare("SELECT 1 FROM audit_logs WHERE action = 'CONFIG_UPDATE' AND detail_json LIKE '%企业凭证管理平台%' LIMIT 1").get()
  if (exists) return
  db.prepare(`INSERT INTO audit_logs
    (actor_user_id, actor_account, action, target_type, target_id, result, detail_json, ip_address, user_agent, created_at)
    VALUES (NULL, 'system', 'CONFIG_UPDATE', 'CONFIG', NULL, 'SUCCESS', ?, '', '', ?)`)
    .run(JSON.stringify({ migration: '011_branding_copy', key: 'siteNameZh', before: '企业凭证台账管理系统', after: '企业凭证管理平台', reason: '界面产品副名统一' }),
      new Date().toISOString())
}
