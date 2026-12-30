# backend 测试

## 加速回归 runner（v2，当前使用）

`backend/tests/run-all.mjs` 为统一回归入口，已按测试基础设施优化：

- **单次前端构建**：整轮只构建一次 `frontend/dist`，绝大多数 E2E 由 Express 同源托管 dist（`FRONTEND_URL=API_URL`），不再逐场景启动 Vite dev。仅 `phase1-e2e`（登录页「首次使用（开发环境提示）」`v-if="isDev"`）与 `alpha20-ui`（动态 `import('/src/utils/user-format.js')`）两个断言依赖 Vite dev，runner 仅为这两个场景启动 dev server，断言语义完全保留。
- **双变体测试模板 SQLite**：`node scripts/test-template.mjs --out <temp> --variant=changed|initial` 预执行 12 迁移、种子、独立随机 `master.key` 并收敛 WAL：
  - `changed`：四角色预置账号（`admin` / `tpl_cert` / `tpl_mgr` / `tpl_emp`）已改密、`must_change_password=0`，供非认证类 E2E 复制复用；
  - `initial`：仅初始超管且 `must_change_password=1`，与 `init-admin` 等价，供依赖首次强制改密的 API 集成复用。
  - 模板与每场景数据目录均位于系统临时目录，绝不触碰 `backend/data` 交付库；测试前后仍执行 `delivery-check.mjs`。
- **fresh-init 独立场景**：认证/强制改密/锁定/限流/备份恢复/密钥/同标签切换等破坏性场景不套模板，仍从 `init-admin` 全新初始化。
- **共享浏览器 + 确定性等待**：runner 启动一个 Chromium `launchServer`，所有 E2E 场景通过 `connect()` 复用同一进程、每场景独立 context；`tests/helpers/e2e.mjs` 提供 `settle()`/`gotoReady()`/`waitAppReady()`（请求计数 + 100ms 静默 + 2 rAF），替代 `networkidle` 与固定 `waitForTimeout`；仅 `qa-e2e` 一处 el-tree 折叠动画保留固定等待并标注原因。
- **分层与登录态复用**：非认证类 E2E 通过 `loginViaApi()` 走真实 `/api/auth/login` 注入会话 Cookie；33 条纯接口/权限/落库断言迁入 `integration/layered-api-assertions.test.mjs`，逐条映射见 `tests/assertion-migration.md`，总断言数不减。
- **场景集合**：`npm run test:all` = `test:ci ∪ test:e2e:all`（48 个场景，含原漏跑的 `system-perms`、`ui-auth-e2e`、`alpha14-ratelimit-e2e` 与新增 `layered-api-assertions`）。

环境变量 / runner 参数：

| 参数 | 默认值 | 说明 |
|---|---|---|
| `CERTIMAX_TEST_SKIP_BUILD` | 未设置 | 设为 `1` 时复用已有 `frontend/dist`（要求 `dist/index.html` 存在，否则报错中止）；CI e2e job 使用 |
| `CERTIMAX_TEST_WORKERS` | `1` | 并行 worker 数（上限 2）；破坏性场景固定串行在 W0，不共享 SQLite 写库 |
| `CERTIMAX_COOKIE_SECURE` | `0` | 测试环境关闭 Secure Cookie，同源 HTTP 可用 |
| `CERTIMAX_LOG_LEVEL` | `warn` | 测试降噪；`--verbose` 恢复 `info` |
| `CERTIMAX_TEST_BROWSER_WS` | runner 自动注入 | 共享浏览器 WS 端点；独立运行 E2E 时自动回退启动本机浏览器 |
| `CERTIMAX_TEST_STRICT_WAIT` | 未设置 | 设为 `1` 时 `settle()` 退化为原始固定等待，用于 flaky 诊断 |
| `--only=<name>` | — | 仅运行指定场景，跳过构建（调试用） |
| `--phase=5\|phase5` | `all` | 数字与 `phaseN` 命名等价；支持 `ci` / `e2e` |
| `--keep-temp` / `--skip-build` | 关闭 | 保留临时目录 / 跳过前端构建 |

## 目录

- `unit/`：纯函数单测（加密、口令哈希、日期、状态机、数据范围构造）。
- `integration/`：接口集成测试（连接运行中的后端，覆盖鉴权、权限、数据范围、业务闭环）。
- `fixtures/`：测试用固定数据。

## 测试脚本

| 脚本 | 覆盖 | 前置 |
|---|---|---|
| `integration/auth-flow.test.mjs` | 登录→强制改密→旧会话失效→权限接口→创建部门/用户/角色→超管保护→禁用会话失效 | 后端已启动；全新初始化的数据库 |
| `integration/security.test.mjs` | 登录失败锁定、重置密码解除锁定、权限拒绝、Zod 校验、日志脱敏、禁用会话失效 | 后端已启动；auth-flow 已运行后的状态 |
| `integration/frontend-e2e.test.mjs` | 浏览器走完整闭环：登录→改密→重新登录→工作台→菜单权限 | 后端+前端 dev 均已启动；全新初始化的数据库 |
| `integration/credentials.test.mjs`（阶段 2） | 四类凭证录入/校验/状态/归档恢复/变更历史/数据范围越权/权限拒绝/并发409/批量整批拒绝 | 独立数据目录后端已启动；全新初始化 |
| `integration/credentials-e2e.test.mjs`（阶段 2） | 浏览器联调：登录→台账→新建四类→详情→编辑→归档→恢复→批量 | 后端+前端 dev 均已启动；全新初始化的独立库 |
| `integration/files-vault-audit.test.mjs`（阶段 3） | 附件上传/预览/下载/软删除/伪造扩展名/超限/审计；保险库加密落库/掩码/二次确认失败锁定/审计无明文；授权角色/锁定角色；审计分页/触发器/CSV BOM | 独立数据目录后端已启动；全新初始化 |
| `integration/vault-key-check.mjs`（阶段 3） | 密钥自检：正确密钥通过；错误密钥拒绝启动 | 独立数据目录已初始化且已有密文 |
| `integration/phase3-e2e.test.mjs`（阶段 3） | 浏览器联调：登录→详情上传附件→预览/删除→保险库掩码→授权页→审计页→导出 | 后端+前端 dev 均已启动；测试库 |
| `integration/alerts-dashboard.test.mjs`（阶段 4） | 级别边界/接收人解析/去重/静默审计/任务锁/通知越权清理/仪表盘三角色/规则校验 | 独立数据目录后端已启动（建议 CERTIMAX_DISABLE_JOBS=1）；全新初始化 |
| `integration/phase4-e2e.test.mjs`（阶段 4） | 浏览器联调：登录→仪表盘图表→点图跳列表→铃铛→通知中心→规则保存→手动执行→新通知 | 后端+前端 dev 均已启动；测试库 |

## 可重复运行

测试会修改数据库（改密、创建用户、锁定等）。每次运行前用固定密码重新初始化，保证可重复：

```bash
# 1. 清理并重新初始化（固定密码，便于测试脚本读取）
node -e "const fs=require('fs');['data/certimax.db','data/certimax.db-wal','data/certimax.db-shm','data/bootstrap/admin-initial-password.txt'].forEach(f=>{try{fs.unlinkSync(f)}catch{}})"
CERTIMAX_ADMIN_PASSWORD='Init@Pass2026!X' npm run init-admin

# 2. 启动服务（提高登录限流阈值，便于连续测试）
CERTIMAX_LOGIN_RATE_LIMIT=1000 npm run dev

# 3. 运行各测试
INIT_ADMIN_PASSWORD='Init@Pass2026!X' npm run test:auth
ADMIN_PWD='NewP@ssw0rd2026' npm run test:security
# 前端联调 E2E（另需启动前端 dev）：
INIT_ADMIN_PASSWORD='Init@Pass2026!X' npm run test:e2e
```

> 环境变量 `CERTIMAX_LOGIN_RATE_LIMIT` 仅用于测试放宽限流；生产不设置时默认为每 IP 每分钟 10 次。

## 测试结果（2026-12-21）

阶段 1：
- 认证闭环：21 passed / 0 failed
- 安全与边界：17 passed / 0 failed
- 前端联调 E2E：12 passed / 0 failed

阶段 2（凭证台账，均使用独立数据目录 `CERTIMAX_DATA_DIR=/tmp/cm-s2`）：
- 凭证集成测试 `credentials.test.mjs`：33 passed / 0 failed
- 前端联调 `credentials-e2e.test.mjs`：14 passed / 0 failed

> 阶段 2 测试前需重建独立库：
> `CERTIMAX_DATA_DIR=/tmp/cm-s2 CERTIMAX_ADMIN_PASSWORD='Init@Pass2026!X' npm run init-admin`
> 然后 `CERTIMAX_DATA_DIR=/tmp/cm-s2 CERTIMAX_LOGIN_RATE_LIMIT=1000 npm run dev`，
> 再 `CERTIMAX_DATA_DIR=/tmp/cm-s2 INIT_ADMIN_PASSWORD='Init@Pass2026!X' node tests/integration/credentials.test.mjs`。

阶段 3（附件/保险库/授权/审计，独立数据目录 `CERTIMAX_DATA_DIR=/tmp/cm-s3`）：
- 集成测试 `files-vault-audit.test.mjs`：33 passed / 0 failed
- 密钥自检 `vault-key-check.mjs`：正确密钥通过 + 错误密钥拒绝启动，2/2
- 前端联调 `phase3-e2e.test.mjs`：13 passed / 0 failed

> 阶段 3 测试前重建独立库（含密钥）：
> 删除 `data/certimax.db*` 与 `data/keys/master.key`（在 CERTIMAX_DATA_DIR 下），
> `CERTIMAX_DATA_DIR=/tmp/cm-s3 CERTIMAX_ADMIN_PASSWORD='Init@Pass2026!X' npm run init-admin`，
> `CERTIMAX_DATA_DIR=/tmp/cm-s3 CERTIMAX_LOGIN_RATE_LIMIT=1000 npm run dev`。

阶段 4（预警/通知/仪表盘，独立数据目录 `CERTIMAX_DATA_DIR=/tmp/cm-s4`）：
- 集成测试 `alerts-dashboard.test.mjs`：34 passed / 0 failed
- 前端联调 `phase4-e2e.test.mjs`：15 passed / 0 failed

> 阶段 4 建议设 `CERTIMAX_DISABLE_JOBS=1` 禁用定时任务补跑，避免干扰测试计数：
> `CERTIMAX_DATA_DIR=/tmp/cm-s4 CERTIMAX_LOGIN_RATE_LIMIT=1000 CERTIMAX_DISABLE_JOBS=1 npm run dev`。
> 交付库校验：迁移停在 004、密码文件与主密钥哈希不变、业务数据 0 条。

阶段 5（续期 + 导入导出，独立数据目录 `CERTIMAX_DATA_DIR=/tmp/cm-s5`，显式 `CERTIMAX_BOOTSTRAP_DIR=/tmp/cm-s5/bootstrap`）：
- 集成测试 `phase5-renewals-import.test.mjs`：56 passed / 0 failed
- 前端联调 `phase5-e2e.test.mjs`：25 passed / 0 failed

> 阶段 5 测试前后均校验：`CERTIMAX_DISABLE_JOBS=1` 避免补跑写库；交付库业务表 0 行、密码文件与主密钥哈希不变；交付库仅迁移到 005 并保持干净初始状态。
> 典型命令：
> `CERTIMAX_DATA_DIR=/tmp/cm-s5 CERTIMAX_BOOTSTRAP_DIR=/tmp/cm-s5/bootstrap CERTIMAX_DISABLE_JOBS=1 node scripts/init-admin.js`
> `CERTIMAX_DATA_DIR=/tmp/cm-s5 CERTIMAX_BOOTSTRAP_DIR=/tmp/cm-s5/bootstrap CERTIMAX_DISABLE_JOBS=1 CERTIMAX_LOGIN_RATE_LIMIT=1000 PORT=3000 node src/server.js`
> `CERTIMAX_DATA_DIR=/tmp/cm-s5 CERTIMAX_BOOTSTRAP_DIR=/tmp/cm-s5/bootstrap CERTIMAX_DISABLE_JOBS=1 INIT_ADMIN_PASSWORD=<初始密码> node tests/integration/phase5-renewals-import.test.mjs`
> `ADMIN_PWD='Phase5@Pass2026!' node tests/integration/phase5-e2e.test.mjs`（另需前端 dev 已启动）

阶段 5 收尾加固（新增）：
- `phase5-regression.test.mjs`：35 passed / 0 failed（批量创建、续期边界、权限矩阵、导入导出边界、仪表盘一致性）
- `phase5-e2e.test.mjs`：30 passed / 0 failed（新增批量创建 UI、退回/取消、通知跳详情、阶段 6 占位页校验）

## 统一回归 runner（历史说明，现行以 v2 节为准）

下列命令仍可用，隔离策略中的构建次数/模板/端口以本文顶部「加速回归 runner（v2）」为准：

```bash
cd backend
npm run test:all        # 全量回归（阶段 1–6 + QA + R2，共 20 个场景）
npm run test:ci         # CI 后端可重复部分（跳过交付库校验、不含浏览器 E2E）
npm run test:e2e:all    # 仅浏览器 E2E（CI 独立 job，需 CHROME_PATH/Chromium）
npm run test:phase5     # 仅阶段 5（含前端构建）
npm run test:delivery-check   # 仅校验交付库基线
```

**隔离策略**：
- 每个场景创建独立临时数据目录（含 `data/` 与 `bootstrap/`），固定管理员初始密码 `Init@Pass2026!X`。
- 后端 API 端口从 3102 起分配（**绝不使用 3000**），前端端口从 5206 起；E2E 通过 `FRONTEND_URL` / `API_URL` 显式传入。
- Vite 代理目标由 `VITE_API_PROXY_TARGET` 指定；`CERTIMAX_TEST_MODE=1` 时未显式设置会直接报错，防止误连交付库 3000。
- 全部场景设置 `CERTIMAX_DISABLE_JOBS=1`，避免定时任务补跑写库。
- 测试结束后清理所有子进程与临时目录（`--keep-temp` 可保留用于排查）。

**交付库校验** `tests/delivery-check.mjs`：对比迁移版本（001→008）、10 张业务表行数（全 0）、主密钥哈希（`706dfe3d…`）、初始密码文件哈希（`b8a57dc2…`）与基线；runner 在测试前后各执行一次，任一变化即失败并输出差异。

**前端 E2E 脚本**：`frontend/package.json` 的 `npm run test:e2e` 对应阶段 5 浏览器联调；正式批量运行请用后端 runner（它会同时启动隔离的后端与前端）。

**最新全量结果**：20 个场景全部通过（阶段 5 56+35+30、阶段 6 34+14、QA 26+15+13+13、R2 60+9）；前端构建成功；测试前后交付库校验均通过。

## QA 全面测试报告修复回归（本轮）

runner 场景 15–18（`npm run test:qa` 或 `npm run test:all`）：
- `qa-p0.test.mjs`：26 passed / 0 failed（P0-01 只读引用数据接口权限、最小字段、数据范围；管理接口权限不变）
- `qa-p1.test.mjs`：15 passed / 0 failed（P1-02/03/04/05/06/07）
- `qa-p2.test.mjs`：13 passed / 0 failed（P2-01/03/05 与 D-02）
- `qa-e2e.test.mjs`：13 passed / 0 failed（P0-01 下拉、P1-01 路由、P2-02 选择器、P2-08 铃铛跳转、P2-11 演示入口、阶段 6 占位）

**迁移基线更新为 006**：`006_qa_repair.sql` 幂等转换通知类型中文值为枚举码；`006_qa_repair.mjs` 在迁移事务内修复 latin1 误解码的附件文件名（仅转换成功且乱码特征减少的记录更新，条数写入 `system_configs.lastFilenameRepair`）。`delivery-check.mjs` 的迁移基线已含 006。

**端口/目录隔离**：runner 使用 3102 起 API 端口、5206 起 WEB 端口（QA 场景顺延），均不使用 3000/3200/5300；`CERTIMAX_DISABLE_JOBS=1`；测试前后交付库校验通过。

## 阶段 6（备份恢复 + 系统配置）

runner 场景 13–14（`npm run test:phase6` 或 `npm run test:all`）：
- `phase6.test.mjs`：34 passed / 0 failed（007 迁移与幂等、配置权限/区间/即时生效、健康检查、备份 Web 接口、备份包内容与脱敏、保留策略、恢复脚本独立库验证）
- `phase6-e2e.test.mjs`：14 passed / 0 failed（备份触发/下载/校验/删除、系统配置保存与审计、无 Web 恢复入口、控制台零错误）

**交付库基线更新为 007**：新增 `backups` 表并补齐 `system_configs` 种子（幂等）；`delivery-check.mjs` 已含 007。测试前后交付库校验通过，10 张业务表 0 行，两哈希不变。

**静态部署验证**：本机无 systemd-analyze/nginx，按 `docs/部署与运维指南.md` 在 Ubuntu 用 `systemd-analyze verify certimax.service` 与 `nginx -t` 验证；模板已人工核对关键指令。生产模式烟测用 `NODE_ENV=production CERTIMAX_DATA_DIR=<临时目录> PORT=3100`，`/api/health` 仅返回 `status/time`，管理员登录后的 `/api/health/detail` 返回数据库/磁盘/任务字段，登录 Set-Cookie 含 Secure。

## 第二轮测试修复回归（R2 报告，本轮）

runner 场景 17–18（`npm run test:r2` 或 `npm run test:all`）：
- `integration/r2-fixes.test.mjs`：覆盖 R2-01~R2-20 每项至少一个断言（批量归档真实生效/整批拒绝、恢复解压竞态 30 附件完整 + 缺失非 0 退出、加密备份 CMBAK1 非明文 + 同口令解密恢复、预警五级边界、备份失败 FAILED+通知+审计、部门删除 409、归属人姓名搜索、批量分类清空、详情离职标记、敏感变更记录、中文文件名、重复任务友好提示、RUNNING 清理、配置说明、前端日期/文案/死代码静态检查）。
- `integration/r2-e2e.test.mjs`：批量归档生效、逾期日期动态渲染、敏感类型中文标签、导入页文案、配置用途说明、控制台零错误。

**备份/恢复演练隔离**：R2-02/03 在独立临时目录用 `scripts/init-admin.js`/`backup.js`/`restore.js`（独立 `CERTIMAX_DATA_DIR`/`BOOTSTRAP_DIR`/`BACKUP_PASSPHRASE`，`CERTIMAX_DISABLE_JOBS=1`）执行，绝不触碰交付库；R2-05 通过运行中的独立后端 API 触发并恢复目录。

**迁移基线更新为 008**：`008_r2_repair.sql` 幂等更新系统配置 description；companion `008_r2_repair.mjs` 幂等修复历史 `import_batches.file_name` 中文乱码；`delivery-check.mjs` 基线含 008。交付库业务表 0 行、两哈希不变。
