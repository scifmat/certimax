# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
The canonical version is stored in the root `VERSION` file; `scripts/version.mjs --sync`
propagates it to all `package.json` files.

## [Unreleased]

## [1.0.0-alpha.01] - 2026-12-22

### Added

- 阶段 1–6 完整能力：认证与强制改密、四角色权限与数据范围、凭证台账（四类动态字段）、
  附件与保险库（AES-256-GCM 加密 + 二次确认）、到期预警与站内通知、续期工作流、
  导入导出（脱敏）、系统配置与备份恢复、健康检查。
- 系统配置即时生效、备份保留策略、可选加密备份（CMBAK1 格式）、命令行恢复与审计。
- Ubuntu 单机部署资产（systemd + Nginx + crontab）位于 `backend/scripts/deploy/`。
- 完整回归测试体系：统一 runner 使用独立临时数据目录与端口，覆盖认证、权限、业务闭环、
  备份恢复、前端 E2E；回归结果与交付库校验分离。
- 第二轮测试报告修复（R2-01～R2-20）：批量归档真实生效、恢复解压竞态修复、加密备份修复、
  预警级别判定修复、备份失败路径、部门删除 409、归属人姓名搜索、批量分类清空、
  详情离职标记、敏感变更记录、中文文件名、错误明细保留、动态日期口径、
  重复任务友好提示、RUNNING 备份清理、导入文案、死代码清理、配置说明去重。
- 008 迁移：`system_configs.description` 用途说明与历史 `import_batches.file_name` 中文修复（幂等）。
- 开源前工程化：本地 Git 仓库、`.gitignore`、`LICENSE`（MIT）、本 CHANGELOG、
  GitHub Actions CI、版本单一来源（`VERSION`）。

### Changed

- 前端版本号显示统一读取根目录 `VERSION`，不再多处硬编码。
- 开发启动脚本统一为根目录一键启动器，失败时显示原因而非闪退（本地脚本不随仓库分发）。

### Security

- 敏感信息默认脱敏、加密存储、查看写入审计且审计表只追加（数据库触发器）。
- 主密钥与备份口令不随仓库或备份分发。
