-- CertiMax 阶段 11：界面产品副名统一（只增不改、幂等、迁移前自动备份）
-- 仅当 siteNameZh 仍为旧默认「企业凭证台账管理系统」或「企业凭证台账管理」时更新为「企业凭证管理平台」，
-- 已由用户自定义的其他值不覆盖；旧 siteName 保留不变以兼容历史数据与审计。
UPDATE system_configs
SET config_value = '企业凭证管理平台',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE config_key = 'siteNameZh'
  AND config_value IN ('企业凭证台账管理系统', '企业凭证台账管理');
