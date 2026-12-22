# credentials · 凭证台账

**数据表**：credentials, change_logs

**核心接口**：增删改查/筛选排序/归档恢复/批量/状态计算

**从原型的复用点**：原型 CredentialList.vue + rules.js stateOf

每个模块内部按 routes.js（路由+Zod校验）、service.js（业务规则）、repository.js（SQL）组织。
