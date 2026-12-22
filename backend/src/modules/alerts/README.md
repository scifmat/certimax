# alerts · 到期预警

**数据表**：alert_rules, job_runs

**核心接口**：规则配置/预警计算/去重升级静默

**从原型的复用点**：原型 utils/alerts.js executeAlertJob

每个模块内部按 routes.js（路由+Zod校验）、service.js（业务规则）、repository.js（SQL）组织。
