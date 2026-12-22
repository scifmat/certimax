-- CertiMax 阶段 5 收尾：QA 报告修复的数据修正（只增不改 001–005，幂等）。
-- 1) 通知类型统一为需求 12.3 的枚举码（D-01 / P1-05）。历史中文值幂等转换。
UPDATE notifications SET type = 'EXPIRY' WHERE type = '到期预警';
UPDATE notifications SET type = 'REVIEW' WHERE type = '复核提醒';
UPDATE notifications SET type = 'RENEWAL' WHERE type = '续期任务';
UPDATE notifications SET type = 'SYSTEM' WHERE type = '系统消息';

-- 2) 附件中文文件名乱码修复由同版本 companion 006_qa_repair.mjs 完成：
--    SQLite 无法做 latin1→utf8 转码，故在迁移事务内用 Node Buffer 安全转换；
--    仅对疑似乱码且转换成功的记录更新，失败保留原值。
