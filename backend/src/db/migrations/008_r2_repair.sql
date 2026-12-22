-- 第二轮测试修复（R2-20）：系统配置 description 改为用途说明，避免与页面 label 重复。
-- 只增不改 001–007；UPDATE 幂等（重复执行结果一致）；不涉及业务表数据。
UPDATE system_configs SET description = '显示在登录页与页面标题' WHERE config_key = 'siteName';
UPDATE system_configs SET description = '登录后会话的最长有效时长' WHERE config_key = 'sessionTtlHours';
UPDATE system_configs SET description = '无操作达到该时长自动退出' WHERE config_key = 'sessionIdleMinutes';
UPDATE system_configs SET description = '连续输错密码达到该次数后锁定账号' WHERE config_key = 'loginMaxFailures';
UPDATE system_configs SET description = '账号锁定时长，超时后自动解锁' WHERE config_key = 'loginLockMinutes';
UPDATE system_configs SET description = '单个附件允许上传的最大体积' WHERE config_key = 'uploadMaxSizeMb';
UPDATE system_configs SET description = '允许上传的附件格式白名单' WHERE config_key = 'allowedFileTypes';
UPDATE system_configs SET description = '单条凭证可挂载的附件数量上限' WHERE config_key = 'filesPerCredential';
UPDATE system_configs SET description = '每天自动计算到期预警的时间' WHERE config_key = 'alertJobTime';
UPDATE system_configs SET description = '复核日期提前多少天开始提醒' WHERE config_key = 'reviewDaysBefore';
UPDATE system_configs SET description = '已读通知保留多少天后自动清理' WHERE config_key = 'notificationReadRetentionDays';
UPDATE system_configs SET description = '自动保留的最近备份份数' WHERE config_key = 'backupKeepCount';
