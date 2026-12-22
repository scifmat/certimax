# departments · 部门树

**数据表**：departments

**核心接口**：树查询/增删改/负责人设置

**从原型的复用点**：原型 DepartmentManage.vue + rules.js buildDeptTree

每个模块内部按 routes.js（路由+Zod校验）、service.js（业务规则）、repository.js（SQL）组织。
