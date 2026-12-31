# CertiMax · 企业凭证台账管理系统

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![CI](https://github.com/scifmat/certimax/actions/workflows/ci.yml/badge.svg)](https://github.com/scifmat/certimax/actions/workflows/ci.yml)

CertiMax 是企业凭证台账与生命周期管理平台，统一管理资质证照、员工个人证书、CA 数字证书、平台账号凭据、知识产权与授权许可五类凭证，提供到期预警、续期闭环、敏感信息保护与审计追踪。界面品牌副名为「企业凭证管理平台」。

## 核心功能

- **五类凭证台账**：按分类与扩展字段管理凭证信息，支持状态计算、归档恢复与变更历史。
- **到期预警与站内通知**：五级预警规则、去重与静默、复核提醒、通知中心与顶栏铃铛。
- **续期工作流**：任务创建、接单、申报、验证、退回、取消、改派与批量创建，完成后回写到期日。
- **附件与敏感信息保险库**：附件上传预览下载，敏感信息加密存储、默认脱敏、二次确认查看与授权。
- **审计与变更历史**：只追加的操作留痕，支持筛选与 CSV 导出。
- **导入导出**：模板下载、逐行校验、错误明细、判重与原子确认，导出自动脱敏。
- **证照导出与水印打包**：候选筛选、同源水印预览、草稿保存、纯图 PDF 与打包下载。
- **系统管理**：用户、部门、角色权限、敏感授权、预警规则、系统基础配置与品牌配置。
- **备份与健康检查**：命令行备份与恢复、可选加密备份、公共与管理员健康检查接口。

## 技术栈

- 前端：Vue 3 + Vite + Element Plus + ECharts
- 后端：Express 4 + SQLite + Better-SQLite3
- 运行：Node.js 22 LTS，单进程、零外部服务依赖

## 快速开始（开发）

需要 **Node.js 22 LTS** 与 npm。

```bash
# 后端
cd backend
npm install
npm run dev                 # http://127.0.0.1:3000

# 前端（另开终端）
cd frontend
npm install
npm run dev                 # http://localhost:5173，/api 代理到 3000
```

首次启动会自动执行数据库迁移、初始化内置角色与配置，并创建超级管理员 `admin`。随机初始密码写入 `backend/data/bootstrap/admin-initial-password.txt`，首次登录须强制改密。默认交付库不含业务数据。

如需覆盖前端代理目标，可设置 `VITE_API_PROXY_TARGET`；详细配置项见 `backend/.env.example` 与 `backend/README.md`。

## 生产部署

生产环境推荐 Ubuntu + Node.js 22 + systemd 单机部署：

1. 在 `frontend` 目录执行 `npm run build`，构建产物输出到 `frontend/dist`，由 Express 同源托管。
2. 在 `backend` 目录执行 `npm ci --omit=dev`，按 `backend/.env.example` 配置环境变量，使用 `npm run start` 或 systemd 启动。
3. 如需域名、TLS 或统一入口，可使用 `backend/scripts/deploy/` 下的 systemd、Nginx 与定时任务模板；模板注释包含完整部署步骤与目录约定。

内网通过纯 HTTP 访问时，需设置 `CERTIMAX_COOKIE_SECURE=0`；启用 HTTPS 时保持默认开启。升级或迁移前请先备份数据目录。

## 配置

| 变量 | 说明 | 默认值 |
| --- | --- | --- |
| `PORT` | 后端监听端口 | `3000` |
| `CERTIMAX_DATA_DIR` | 数据目录（数据库、附件、密钥、备份） | `backend/data` |
| `CERTIMAX_LOG_DIR` | 日志目录 | `backend/logs` |
| `CERTIMAX_MASTER_KEY` | 敏感信息加密主密钥（Base64，32 字节） | 首次启动自动生成到数据目录 |
| `CERTIMAX_COOKIE_SECURE` | 会话 Cookie Secure 开关 | 生产默认开启 |
| `CERTIMAX_BACKUP_PASSPHRASE` | 加密备份口令（可选，不入库） | 不加密 |
| `CERTIMAX_LOG_LEVEL` | 日志级别 | `info` |
| `VITE_API_PROXY_TARGET` | 前端开发代理目标 | `http://127.0.0.1:3000` |

完整说明见 `backend/.env.example`。

## 测试

在 `backend` 目录执行：

```bash
npm run test:ci          # 后端集成测试
npm run test:e2e:all     # 浏览器端到端测试
npm run test:all         # 全量回归（集成 + 端到端）
```

测试使用独立临时数据目录与端口，不改动交付库。更多说明见 `backend/tests/README.md`。

## 目录结构

```
VERSION                 版本号单一来源
LICENSE                 MIT 许可证
CHANGELOG.md            版本变更记录
scripts/                版本同步工具
backend/                后端源码、迁移、脚本、部署模板与测试
frontend/               前端源码、构建配置与测试
.github/workflows/      CI 配置
```

## 安全说明

- 敏感信息采用 AES-256-GCM 加密存储，界面默认脱敏，查看明文需二次确认本人密码并写审计。
- 审计日志只追加，权限与数据范围在后端逐接口校验。
- 备份包不含主密钥；加密备份使用口令派生保护。
- 主密钥、备份口令与真实密码不应写入仓库或日志。

## 版本与许可证

遵循 SemVer，版本号以根目录 `VERSION` 为单一来源，变更记录见 `CHANGELOG.md`；本项目以 MIT 协议开源。

## 贡献

欢迎提交 Issue 或 Pull Request。提交信息建议采用 Conventional Commits（`feat:` / `fix:` / `chore:` / `docs:`）；涉及数据库变更时请新增迁移，不修改已发布迁移。
