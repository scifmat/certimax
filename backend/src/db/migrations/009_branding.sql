-- CertiMax Alpha 15：站点中英文名与 Logo 配置化（只增不改，保留旧 siteName 兼容）。
-- siteNameZh 初始值取旧 siteName（若存在且非空），否则采用默认中文名；
-- INSERT OR IGNORE 保证幂等且不会覆盖用户已修改的新配置。
INSERT OR IGNORE INTO system_configs (config_key, config_value, value_type, description, updated_by, updated_at)
VALUES
  ('siteNameEn', 'CertiMax', 'string', '站点英文名称（主品牌，显示在侧边栏、登录页与浏览器标题）', NULL, '2026-12-25T00:00:00.000Z'),
  ('siteNameZh', COALESCE(NULLIF((SELECT config_value FROM system_configs WHERE config_key = 'siteName'), ''), '企业凭证台账管理系统'), 'string', '站点中文名称（副标题，显示在侧边栏、登录页与浏览器标题）', NULL, '2026-12-25T00:00:00.000Z'),
  ('siteLogo', '', 'string', '自定义 Logo 相对标识（位于数据目录 branding/；留空使用默认 Logo）', NULL, '2026-12-25T00:00:00.000Z');
