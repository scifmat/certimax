# tests 前端测试

> 说明：`e2e/` 下 3 个脚本为早期原型阶段的遗留脚本，依赖 mock Pinia store，**不参与当前任何 npm script 与 CI 回归**，仅作历史留存；正式浏览器 E2E 全部位于 `backend/tests/integration/`，由 `backend/tests/run-all.mjs` 统一编排。

- `e2e/smoke.mjs`：业务逻辑冒烟测试（Pinia store + 规则，基于 Vite SSR，无需浏览器）。
- `e2e/pages-roles.mjs`：浏览器 E2E——登录、角色、数据范围、全路由渲染、控制台报错。
- `e2e/core-flow.mjs`：浏览器 E2E——续期闭环、保险库、审计等核心流程。

运行前置：先在项目根 `npm run dev`；浏览器测试需本机 Chrome 与 `playwright-core`：
`npm install --no-save playwright-core@1.49.1`，然后 `cd tests/e2e && node pages-roles.mjs`。
可用环境变量 `CHROME_PATH`、`BASE_URL` 覆盖默认值。

`unit/`：组件/工具单测（待引入 Vitest 后补充）。
`fixtures/`：测试用固定数据。
