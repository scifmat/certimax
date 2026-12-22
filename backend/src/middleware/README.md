# middleware
请求中间件。按固定顺序装配：会话鉴权 → 功能权限 → 数据范围 → 限流 → 错误处理。所有业务接口必须经过本层，不得跳过。
计划文件：`auth.js`、`permission.js`、`scope.js`、`rate-limit.js`、`error.js`。
