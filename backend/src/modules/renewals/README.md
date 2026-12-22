# renewals · 续期工作流

**数据表**：renewal_tasks

**核心接口**：状态流转/证据/回写/改派/退回/取消

**从原型的复用点**：原型 RenewalList.vue + TaskDetailDrawer.vue

每个模块内部按 routes.js（路由+Zod校验）、service.js（业务规则）、repository.js（SQL）组织。
