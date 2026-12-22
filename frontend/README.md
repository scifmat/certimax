# CertiMax 前端（Vue 3 + Vite + Element Plus + ECharts）

企业凭证台账管理系统的正式版前端，全部业务页面对接真实后端接口，无 mock 数据。

## 启动

环境要求：Node.js 22 LTS、npm；需先启动后端（见 `../backend/README.md`）。

```bash
npm install
npm run dev       # http://localhost:5173，/api 代理到 http://127.0.0.1:3000
npm run build     # 构建到 dist/，由后端同源托管
npm run preview   # 本地预览构建产物
```

- 代理目标可用 `VITE_API_PROXY_TARGET`（推荐）或 `VITE_API_TARGET` 覆盖。
- 测试模式 `CERTIMAX_TEST_MODE=1` 时必须显式指定 `VITE_API_PROXY_TARGET`，防止误连本机 3000。
- 版本号单一来源：构建时从根目录 `VERSION` 注入，前端展示自动同步（见 `src/utils/version.js`）。

## 目录

```
public/           静态资源（logo、favicon）
scripts/          组件语法检查等脚本
src/
  api/            接口封装（auth/users/departments/roles/grants/credentials/
                   files/vault/renewals/alerts/notifications/dashboard/
                   import-export/audit/config/backup/secret-grants/ref）
  components/     通用组件（FileManager/SecretField/StatusTag 等）
  layouts/        主布局（侧边栏、顶栏、铃铛）
  router/         路由表与守卫（按后端权限动态注册）
  stores/         session.js（真实会话）
  utils/          request.js（Axios）、password-rules、date、rules、version 等
  views/          页面（凭证、续期、预警、通知、导入导出、系统管理、备份配置等）
tests/            E2E 测试脚本（由 backend/tests/run-all.mjs 统一调度）
temp/             临时文件（不入库）
```

## 关键约定

- 登录账号由系统管理员创建，**无注册入口、无自助找回密码**。
- 前端权限控制仅为体验，后端逐接口校验为最终防线（见 `../backend`）。
- 密码策略：10–64 位、至少三类字符、不含登录账号（前后端同源）。
- 敏感信息默认脱敏，查看需二次确认本人密码并写审计；界面不展示原始枚举码/字段名。
- 业务日期按 Asia/Shanghai 当前日期动态计算，不硬编码；时间戳存储仍为 UTC。

详见根目录 `README.md`。
