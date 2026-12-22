# dashboard · 工作台聚合

**数据表**：（聚合查询）

**核心接口**：概览卡片/到期分布/分类占比/风险排行/待办/Top10

**从原型的复用点**：原型 Dashboard.vue + EChartPanel.vue

每个模块内部按 routes.js（路由+Zod校验）、service.js（业务规则）、repository.js（SQL）组织。
