# scripts 运维脚本

- `migrate.js`：按序执行 db/migrations 下未应用的 SQL 迁移（迁移前强制备份）。
- `init-admin.js`：无超级管理员时补建，或显式重置其密码（`npm run init-admin -- --account x --password y`）。
- `backup.js`：数据库在线快照 + 附件打包 + 校验值 + 保留策略清理。
- `restore.js`：从备份包恢复（停服后执行，`npm run restore -- <备份文件>`）。
