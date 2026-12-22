# roles · 角色权限

**数据表**：roles, role_permissions

**核心接口**：角色 CRUD/权限矩阵/数据范围/锁定校验

**从原型的复用点**：原型 RoleManage.vue + constants.js 权限码

每个模块内部按 routes.js（路由+Zod校验）、service.js（业务规则）、repository.js（SQL）组织。
