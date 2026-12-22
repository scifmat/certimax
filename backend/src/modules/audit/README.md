# audit · 审计日志

**数据表**：audit_logs

**核心接口**：只追加/筛选/导出

**从原型的复用点**：原型 AuditLogs.vue + store audit()

每个模块内部按 routes.js（路由+Zod校验）、service.js（业务规则）、repository.js（SQL）组织。
