# auth · 认证与会话

**数据表**：users, sessions

**核心接口**：登录/退出/改密/强制改密/会话校验

**从原型的复用点**：原型 stores/app.js 的 login/logout/changeOwnPassword/checkSession

每个模块内部按 routes.js（路由+Zod校验）、service.js（业务规则）、repository.js（SQL）组织。
