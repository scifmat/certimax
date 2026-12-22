# backup · 备份管理

**数据表**：backups

**核心接口**：在线快照/打包/保留策略/恢复脚本

**从原型的复用点**：原型 BackupManage.vue（Web 端仅展示运维说明）

每个模块内部按 routes.js（路由+Zod校验）、service.js（业务规则）、repository.js（SQL）组织。
