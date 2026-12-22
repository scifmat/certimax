# users · 用户管理

**数据表**：users, user_secret_grants

**核心接口**：创建/编辑/禁用/离职/重置密码/改派/同步部门

**从原型的复用点**：原型 UserManage.vue + store 用户动作

每个模块内部按 routes.js（路由+Zod校验）、service.js（业务规则）、repository.js（SQL）组织。
