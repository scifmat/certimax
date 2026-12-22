# vault · 凭证保险库

**数据表**：credential_secrets

**核心接口**：加密存储/脱敏/授权查看/二次确认/审计

**从原型的复用点**：原型 SecretField.vue + store viewSecret

每个模块内部按 routes.js（路由+Zod校验）、service.js（业务规则）、repository.js（SQL）组织。
