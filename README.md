# CertiMax · 企业凭证台账管理系统

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![CI](https://github.com/scifmat/certimax/actions/workflows/ci.yml/badge.svg)](https://github.com/scifmat/certimax/actions/workflows/ci.yml)

CertiMax 是一个单机部署的企业凭证台账管理系统，统一管理**资质证照、员工个人证书、CA 数字证书、平台账号凭据、知识产权与授权许可**五类凭证，覆盖到期预警、站内通知、续期工作流、敏感信息保险库与全量审计。

- **技术栈**：Vue 3 + Vite + Element Plus + ECharts（前端），Express 4 + SQLite + Better-SQLite3（后端），Node.js 22 LTS，单进程、零外部服务依赖。
- **当前版本**：见根目录 [`VERSION`](VERSION)（发布时单点维护；前端展示与 `package.json` 由 `node scripts/version.mjs --sync` 同步）。
- **协议**：MIT，版权人 `CertiMax Contributors`（版权人可按需替换）。

## 核心能力

- 多类凭证台账：动态字段、条件必填、唯一性校验、生命周期与归档、变更历史、数据范围（全部/本部门树/仅本人）。
- 附件（类型/大小/数量校验、预览下载、软删除）、敏感信息（AES-256-GCM 加密、掩码、二次确认查看、独立锁定、审计）。
- 到期预警（五级：提醒/关注/警告/紧急/已过期）、站内通知、去重/静默/未响应升级、工作台聚合与图表。
- 续期工作流：状态机、证据上传、完成回写到期日、改派/退回/取消、逾期通知、批量创建。
- 导入导出：模板、逐行校验、错误明细、原子确认、脱敏流式导出。
- 系统管理：用户/部门/角色/敏感授权、系统配置（即时生效）、备份/恢复（可选加密、保留策略）、健康检查。

## 明确不做

邮件通知、用户注册/自助找回、SSO、CA 私钥文件存储、Web 一键恢复、Docker/PM2/Windows 生产部署、多节点部署、远程 CI 部署、自动发布到 npm/镜像。

## 目录结构

```
VERSION                 版本号单一来源
LICENSE / CHANGELOG.md  协议与变更记录
scripts/                版本同步等工具
backend/                后端源码、迁移与种子、测试、部署模板、运维脚本
  src/                  config/db/middleware/modules/jobs/utils
  scripts/deploy/       Ubuntu systemd/Nginx/crontab 模板
  tests/                集成/E2E 回归测试与 runner
  .npmrc                项目级依赖源
frontend/               前端源码、测试、Vite 配置、.npmrc
.github/workflows/      CI 配置
```

> `docs/`、`prototype/`、`resourc-preparation/` 等本地目录不随仓库分发。

## 快速开始

### 开发环境

需要 **Node.js 22 LTS**（原生模块 `better-sqlite3` 按该版本编译）与 npm。

```bash
# 后端
cd backend
npm install                      # 使用项目级 .npmrc 国内源
npm run dev                      # http://127.0.0.1:3000

# 前端（另一个终端）
cd frontend
npm install
npm run dev                      # http://localhost:5173，/api 代理到 3000
```

首次启动自动执行迁移、初始化基础数据并创建超级管理员 `admin`；随机初始密码写入
`backend/data/bootstrap/admin-initial-password.txt`（若通过 `CERTIMAX_ADMIN_PASSWORD` 指定则不生成）。
首次登录强制改密。Windows 下可使用本地一键启动脚本（不随仓库分发）；失败时窗口会显示原因。

**本地演示数据（可选）**：仓库默认交付库保持干净（业务表 0 行）。如需带数据的试用环境，在独立目录生成演示库：

```bash
cd backend
rm -rf data-dev
CERTIMAX_DATA_DIR=./data-dev CERTIMAX_BOOTSTRAP_DIR=./data-dev/bootstrap node scripts/seed-dev.mjs
```

该脚本写入多类演示凭证（19 条）、多状态续期任务、通知、审计、加密敏感信息与附件；演示账号 `admin` / `DZUemth324*@`
（首次登录不强制改密）。本地一键启动器默认使用 `backend/data-dev`（若存在），从而直接展示数据；
显式设置 `CERTIMAX_DATA_DIR` 可覆盖（测试/CI 始终使用独立临时目录）。

### 生产环境

生产形态为 Ubuntu 22.04/24.04 裸机 + Node.js 22 + systemd，模板见
`backend/scripts/deploy/`（certimax.service / nginx.conf / crontab.example）。

**推荐部署形态（Express 同源托管）**：先 `cd frontend && npm run build` 生成 `dist/`，
后端 `app.js` 自动用 `express.static` 托管该目录，直接访问 `http://127.0.0.1:3000/` 即可，
**无需 Nginx**。这是最简单、已验证可用的方式，适合内网/单机部署。

**可选：Nginx 反向代理**：如需 80/443 端口、域名、TLS 或统一入口，可启用 `nginx.conf` 模板，
它作为**纯反向代理**把全部请求（含静态资源与 `/api/`）转发给后端，
仍由 Express 托管静态资源——**不要同时启用 Nginx 的静态 root 托管**，避免重复配置。
若你确实想让 Nginx 直接托管 `frontend/dist`，请自行改造模板并关闭 Express 静态托管。

**目录约定**：仓库解压到 `/opt/certimax` 后，后端在 `/opt/certimax/backend`、
前端在 `/opt/certimax/frontend`，**没有 `app/` 子目录**；数据/日志目录为
`/opt/certimax/data`、`/opt/certimax/logs`（模板已按此布局）。

**内网 HTTP 必读**：若通过局域网 IP 或 `http://` 访问（非 HTTPS），必须在 `.env` 设置
`CERTIMAX_COOKIE_SECURE=0`，否则登录 Cookie 不生效、后续接口返回 401；此时 HSTS 头也会自动关闭。
公网 HTTPS 保持默认 1。

### Ubuntu 生产部署清单（systemd）

以下命令需具有 root 权限（在真实 Ubuntu 裸机上执行；VM 沙箱环境可能无法提权）：

```bash
# 1. 创建专用系统用户/组
sudo useradd --system --home /opt/certimax --shell /usr/sbin/nologin certimax

# 2. 放置源码（仓库解压后 backend/ 与 frontend/ 同级，无 app/ 层）
sudo mkdir -p /opt/certimax
sudo cp -r <仓库内容> /opt/certimax/
cd /opt/certimax

# 3. 安装依赖并构建前端
(cd backend && npm ci --omit=dev)
(cd frontend && npm ci && npm run build)

# 4. 准备 .env（按实际修改：端口、数据目录、主密钥、Cookie Secure 等）
sudo cp backend/.env.example backend/.env
sudo vi backend/.env

# 5. 创建数据/日志目录并授权
sudo mkdir -p /opt/certimax/data /opt/certimax/logs
sudo chown -R certimax:certimax /opt/certimax

# 6. 安装并启动 systemd 服务（模板已按上述路径配置）
sudo cp backend/scripts/deploy/certimax.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now certimax

# 7. 健康检查（公共接口仅返回 status/time，详细健康需管理员登录访问 /api/health/detail）
curl -fsS http://127.0.0.1:3000/api/health
```

> 说明：`backend/.env.example` 中 `CERTIMAX_DATA_DIR`/`CERTIMAX_LOG_DIR` 为绝对路径，
> 可直接覆盖；相对路径以 `backend/` 为基准。首次启动会自动生成主密钥、执行迁移并创建管理员，
> 随机初始密码写入 `data/bootstrap/admin-initial-password.txt`。
> `certimax.service` 通过 `scripts/dev.js --no-watch` 启动以保留原生模块 ABI 探测。
> 程序不在仓库内保存任何真实密码/密钥；升级前先备份数据目录。

## 环境变量（关键项，不含真实值）

| 变量 | 说明 | 默认 |
| --- | --- | --- |
| `PORT` | 后端监听端口 | `3000` |
| `CERTIMAX_DATA_DIR` | 数据目录（数据库/附件/密钥） | `backend/data` |
| `CERTIMAX_BOOTSTRAP_DIR` | 初始密码文件目录 | `<数据目录>/bootstrap` |
| `CERTIMAX_LOG_DIR` | 日志目录 | `backend/logs` |
| `CERTIMAX_BACKUPS_DIR` | 备份目录 | `<数据目录>/backups` |
| `CERTIMAX_MASTER_KEY` | 主密钥（Base64；不入库） | 自动生成到数据目录 |
| `CERTIMAX_BACKUP_PASSPHRASE` | 备份加密口令（不入库） | 不加密 |
| `CERTIMAX_DISABLE_JOBS` | 禁用定时任务（测试用） | 未设置 |
| `CERTIMAX_COOKIE_SECURE` | 生产 HTTPS 下 Cookie Secure | 生产默认开启 |
| `VITE_API_PROXY_TARGET` | 前端开发代理目标 | `http://127.0.0.1:3000` |

完整配置见 `backend/.env.example`。

## 测试

```bash
cd backend
npm run test:all            # 全量回归：独立临时目录/端口，自动清理；前后端/E2E 均覆盖
npm run test:r2             # 第二轮测试修复回归
npm run test:delivery-check # 交付库基线校验（仅限本地保留交付库的场景）
npm run test:ci             # CI 后端可重复部分（不依赖本地交付库）
```

CI（`.github/workflows/ci.yml`）在 Ubuntu + Node 22 上执行安装、前端构建与后端集成测试，
不依赖任何本地交付库状态，不写入密钥或数据库。浏览器 E2E 为独立允许失败的 job，
不会因缺浏览器导致主 CI 变红。

## 版本与发布

版本号遵循 SemVer，单一来源为根目录 `VERSION`。发布流程：

1. 修改 `VERSION` → `node scripts/version.mjs --sync` 同步 `package.json`；
2. 在 `CHANGELOG.md` 增加对应版本条目；
3. 运行 `npm run test:all` 与前端构建；
4. 打 tag（`vX.Y.Z`）→ 构建 → Ubuntu systemd/Nginx 部署 → 健康检查 → 备份。

变更分类：`fix`（补丁位）、`feat`（次版本位）、`breaking`（主版本位）、`chore`（不升位）。
数据库迁移只增不改、编号递增、迁移前备份、幂等执行；禁止破坏性变更。
主密钥与备份口令不随仓库、备份包或 CI 产物分发。

## 安全说明

- 敏感信息默认脱敏，加密存储（AES-256-GCM），查看需二次确认本人密码，全程审计。
- 审计日志只追加（数据库触发器拒绝 UPDATE/DELETE）。
- 备份包不含主密钥；加密备份使用 CMBAK1 格式与 scrypt 口令派生。
- 请勿将主密钥、备份口令、真实密码写入仓库或日志。

## 贡献

欢迎提交 Issue 或 Pull Request。提交信息建议采用 Conventional Commits（`feat:` / `fix:` / `chore:`）。
运行测试并确保 CI 通过后再提交；涉及数据库变更请遵循“只增不改”的迁移规则。

## 协议

MIT © 2026 CertiMax Contributors。版权人可按需替换。
