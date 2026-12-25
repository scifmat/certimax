# CertiMax 后端（Express 4 + SQLite）

企业凭证台账管理系统的服务端。单进程、零外部服务依赖，数据存本地 `data/` 目录。

## 环境要求

- Node.js 22 LTS（原生模块 `better-sqlite3` 按该版本编译）。`npm run dev/start` 的入口
  `scripts/dev.js` 会探测当前 Node 是否能加载原生模块；若你的终端默认 Node 是 24/25（ABI 不匹配），
  它会自动切换到可加载的 Node 22（可用 `CERTIMAX_NODE22_PATH` 指定 node.exe 路径）。
- npm（依赖下载走项目级 `.npmrc` 国内源）。


## 启动

```bash
npm install
npm run dev          # 开发（--watch 自动重启）
npm run start        # 生产（无 watch）
```

Windows 下也可双击本地 `start-dev.bat`（不随仓库分发，失败时窗口会显示原因）。

首次启动自动：执行数据库迁移 → 初始化基础数据（内置角色/权限码/预警规则/系统配置）→ 自检主密钥 →
检查并创建超级管理员。账号优先级：`init-admin` 参数 > `CERTIMAX_ADMIN_ACCOUNT` > `admin`；
密码优先级：参数 > `CERTIMAX_ADMIN_PASSWORD` > 随机生成。随机密码写入
`data/bootstrap/admin-initial-password.txt` 并在日志提示一次；首次登录强制改密。

## 常用命令

| 命令 | 说明 |
| --- | --- |
| `npm run dev` / `start` | 启动服务 |
| `npm run migrate` | 执行数据库迁移（迁移前自动备份） |
| `npm run init-admin` | 初始化或重置超级管理员 |
| `npm run backup` | 立即备份（`--scheduled` 供定时任务调用） |
| `npm run restore -- <备份> --confirmed-stopped` | 停服后命令行恢复（无 Web 入口） |
| `npm run test:all` | 全量回归（独立临时目录/端口，含前后端 E2E） |
| `npm run test:ci` | CI 后端集成测试（不依赖本地交付库、不含浏览器） |
| `npm run test:delivery-check` | 交付库基线校验（本地保留交付库时使用） |

测试详见 `tests/README.md`。

## 目录

```
src/
  server.js        启动入口：迁移 → 种子 → 密钥自检 → 管理员 → 定时任务 → 监听
  app.js           Express 装配
  config/          环境变量与常量
  db/              连接、迁移（001–008）、种子
  middleware/      鉴权、权限、数据范围、校验、限流、错误处理
  modules/         业务模块（auth/users/departments/roles/credentials/files/vault/
                   renewals/alerts/notifications/dashboard/import-export/audit/
                   config/backup/secret-grants）
  jobs/            定时任务（node-cron）
  utils/           加密、口令哈希、响应、日志、文件名等
scripts/           迁移、初始化管理员、备份、恢复、版本同步、部署模板（deploy/）
tests/             集成/E2E 测试与统一 runner
data/ logs/ temp/  运行时数据/日志/临时文件（不入库）
```

## 接口约定

- 前缀 `/api`；统一响应 `{ code, message, data }`；分页 `{ items, total, page, pageSize }`。
- 状态码：400/401/403/404/409/422/429/500；强制改密为 `403` + `code=PASSWORD_CHANGE_REQUIRED`。
- 写接口须带 `X-Requested-With: XMLHttpRequest`；Cookie 会话 `certimax_session`（HttpOnly + SameSite=Lax，生产 HTTPS 下 Secure）。
- 鉴权链：参数校验 → 会话鉴权 → 功能权限 → 数据范围 → 业务处理。无注册、无找回密码接口。
- 密钥与备份口令不入库、不随备份分发；敏感信息默认脱敏，审计表只追加。
- 健康检查 `GET /api/health` 无需鉴权，仅返回最小必要信息 `{ status, time }`（供部署冒烟/CI/监控）；详细健康信息（进程、数据库、磁盘与最近定时任务）仅在 `GET /api/health/detail` 提供，且仅超级管理员可访问。
- 生产部署资产在 `scripts/deploy/`（systemd unit、Nginx 反代可选模板、crontab 示例），`.env.example` 为环境变量模板。
  推荐形态为 Ubuntu 裸机 + Node 22 + systemd，前端构建后由 Express 同源托管 `dist/`（无需 Nginx）；
  Nginx 仅作可选反代（纯转发，不重复托管静态）。不做 Docker/PM2/Windows 生产部署。
  内网 HTTP 访问须在 `.env` 设 `CERTIMAX_COOKIE_SECURE=0`。

详见根目录 `README.md` 与 `backend/.env.example`。
