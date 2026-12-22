# db
数据访问层。`index.js` 负责连接与 PRAGMA 设置（WAL、外键、busy_timeout）；`migrations/` 存按版本号命名的 SQL 迁移脚本（如 `001_init.sql`）；`seeds/` 存初始化数据（角色、权限码、系统配置、演示数据可选）。
计划文件：`index.js`、`schema.sql`、`migrations/001_init.sql`、`seeds/*.js`。
