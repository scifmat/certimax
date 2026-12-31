# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
The canonical version is stored in the root `VERSION` file; `scripts/version.mjs --sync`
propagates it to all `package.json` files.

## [Unreleased]

## [1.0.0-alpha.32] - 2026-12-31

### Added

- 凭证详情页 Tab 标签统一显示安全计数：「附件（N）」为当前凭证未软删除附件数，「敏感信息（N）」为当前凭证已录入敏感信息项数（无则显示「敏感信息（0）」）；与既有「变更历史（N）」「关联续期任务（N）」计数风格一致，不展示敏感明文、类型值或可推断信息，标签不换行、不截断（1366/1920 已校验）。
- `GET /api/credentials/:id` 补充只读安全计数字段 `attachmentCount` / `secretCount`：在已通过 `credentialScope` 校验的凭证 ID 上做纯读计数，不新增接口、不改表结构、不新增迁移、不放宽权限或扩大敏感信息可见性。
- 前端复用详情响应与 `FileManager` / `SecretField` 既有变更事件动态刷新计数：上传/软删除附件与录入/删除敏感信息即时 +1/-1，切换凭证详情时重新加载并清零旧计数，无需整页刷新。

### Tests

- 新增 `alpha32-counts.test.mjs`（13 项后端集成：计数口径与列表一致性、非泄露、数据范围与权限边界）与 `alpha32-e2e.test.mjs`（19 项浏览器 E2E：0→1→0 动态变化、凭证切换重置、无明文/类型泄露、1366/1920 布局、变更历史与关联续期任务不回归），注册进 `test:all` / `test:ci` / `test:e2e:all`。
- 实际运行：`test:ci`（28 场景）全绿；`test:e2e:all`（24 场景）中新增 `alpha32-e2e` 全绿，两项既有高负载时序敏感断言（`phase1-e2e` 登录后跳转、`alpha13-e2e` 头像坐标点击）单次偶发失败，单独复跑均 0 失败；`--phase=alpha32`（2 场景 / 32 断言）全绿；前端构建与交付库校验（012 迁移 / 10 业务表 0 行 / 两哈希不变）通过。

## [1.0.0-alpha.31] - 2026-12-31

### Fixed

- **QA30-01（P2）凭证台账部门筛选含下级**：`credentials/service.js` 列表查询对 `owner_dept_id` 复用 `deptTreeIds()` 展开子树，与台账导出、证照导出候选及数据范围 `DEPT_TREE` 统一口径，部门负责人不越权；前端筛选占位与下拉提示明确「含下级」，工作台部门点击跳转 `?deptId=` 自动带入部门筛选。
- **QA30-02（P2）敏感字段变更历史可见**：`logChange()` 对敏感字段写入 `敏感信息-<中文标签>`、新旧值均为「（已变更）」，沿用 `changeLogsOf()` 的 `敏感信息%` 白名单放行；覆盖账号登录名、绑定手机、绑定邮箱、私钥存放位置、PIN 存放位置提示、注册资料摘要，接口不返回明文。
- **QA30-03（P3）工作台分类占比饼图标签**：关闭外置标签仅保留底部 plain 自动换行图例，1366/125% 下分类名完整可读。
- **QA30-04（P3）续期新到期日允许等于今天**：`renewals/declaration.js` 改为 `< today` 拒绝，前端日期选择器放开当天并同步提示；定期复核任务 `newReviewDate` 仍按需求规格须晚于今天。
- **QA30-05（P3）伪造 PDF 上传阶段拦截**：新增 `files/validate.js` 的 `assertParseablePdf()`（pdf-lib 加载并校验页数），凭证附件与续期证据上传共用；明显伪造/损坏 PDF 返回 422 可读提示，正常单页/多页 PDF 与图片不受影响。
- **QA30-06（P3）复核日期不得晚于到期日**：`credentials/validate.js` 与前端 `rules.js` 同步增加 `review_date <= expiry_date`（长期有效除外），表单日期选择器禁用超界日期。
- **QA30-07（P3）证照导出清单 CSV 分类中文化**：`00_导出清单.csv` 一级/二级分类输出中文标签，末尾追加「分类码」列保留机器可读值，前 15 列列序保持兼容。
- **QA30-08（P3）确认导入批次 ID 口径**：`confirmImport` 返回数字批次 `id`（批次历史 ID）与 `stagingBatchId`（暂存 UUID），保留 `batchId` 兼容既有调用方。
- **QA30-09（P3）通知清理按上海自然日零点**：`cleanupNotifications` 改用 `shanghaiMidnightUtc()` 计算 cutoff 上界（当日 UTC 16:00），与「上海自然日保留 N 天」口径一致。
- **QA30-10（P3）越权提示去重**：路由守卫命中无权限直接跳转 Forbidden 页，不再弹重复全局 403 toast；接口 403 提示保持不变。
- **QA30-11（P3）审计日志表格 IP 列**：增加横向滚动容器与最小列宽，1366 下可完整查看 IP，只读不变。
- **QA30-12（P3）125% 缩放工作台断点**：双列断点下调至 1024px，1093 CSS 宽度仍保持双列且无横向溢出。
- **QA30-13（P3）通知正文去技术化**：到期通知移除「基准日期」，保留凭证名称、中文分类、到期日、剩余天数、当前状态与建议动作；复核提醒同样业务可读。

### Tests

- 新增 `alpha31-fixes.test.mjs`（31 项后端集成）与 `alpha31-e2e.test.mjs`（13 项浏览器 E2E），注册进 `test:all` / `test:ci` / `test:e2e:all`；同步更新受日期/PDF 规则影响的既有测试夹具与断言，断言总数不减。
- 实际运行：`test:all`（50 场景）、`test:e2e:all`（23 场景）、`test:ci`（27 场景）、前端构建与交付库校验（012 迁移 / 10 业务表 0 行 / 两哈希不变）全部通过。

## [1.0.0-alpha.30] - 2026-12-31

### Changed

- 重写根目录 `README.md`：统一产品名称为 CertiMax（中文正式全称「企业凭证台账管理系统」、界面品牌副名「企业凭证管理平台」），按「简介 → 核心功能 → 技术栈 → 快速开始 → 生产部署 → 配置 → 测试 → 目录结构 → 安全 → 版本与许可证 → 贡献」分层组织；精简部署清单、CI 内部说明、版本同步细节与本地目录说明，移除演示凭据。全部命令、路径与链接已逐项核对。
- 修复 `alpha25-fixes.test.mjs` 中 UTC/上海自然日断言的硬编码日期，改为按当日上海 00:00 动态计算，保证跨日运行稳定（断言语义与数量不变）。

## [1.0.0-alpha.29] - 2026-12-30

### Fixed

- **修复 alpha.28 的 CI workflow 语法错误**：`jobs.e2e.env` 中使用 `${{ runner.temp }}` 不被 GitHub Actions 允许（`(Line: 105, Col: 38): Unrecognized named-value: 'runner'`），导致 alpha.28 的 workflow 解析失败、0 job 运行。将 `CERTIMAX_TEST_FAILURE_SUMMARY` 移至具体 step 的 `env` 中（`runner` 上下文在 step 级可用），并用 `js-yaml` 本地校验：YAML 合法、main 12 步 / e2e 13 步。
- 保留 alpha.28 的全部证照导出 E2E 稳定性修复（条件等待、平台无关布局区间、字体校验、脱敏失败摘要）。

### Tests

- 本地 `js-yaml` 校验通过；`VERSION` 与 package/lock 同步至 1.0.0-alpha.29，前端构建成功，交付库校验通过（012 迁移 / 10 表 0 行 / 两哈希不变）。

## [1.0.0-alpha.28] - 2026-12-30

### Fixed

- **Ubuntu CI 证照导出 E2E（`alpha22-e2e` / `alpha23-e2e`）稳定性修复（不改业务功能语义、不减断言）**：
  - 测试等待：`backend/tests/helpers/e2e.mjs` 新增 `waitForNewBlobSrc()` 与 `waitForText()`，将两个 E2E 中预览图片、PDF 分页、参数刷新、草稿保存与生成打包处受 CPU/字体渲染速度影响的固定上限等待改为等待真实 `blob:` 源与「已生成」业务状态；所有 `ck(...)` 断言保留。
  - 平台无关断言：`alpha23-e2e` 中 6 处「底部贴近视口」像素区间由 Windows 微软雅黑下的 `16–24px` 放宽为 `10–32px`，兼容 Ubuntu Noto CJK 字体度量差异，仍严格保证贴近视口；`overflow <= 1`、`cardOverflow <= 1`、`actionsVisible`、`desc.y >= body.bottom` 等核心布局断言与 `alpha22-e2e` 全部断言不变。
  - CI 字体校验：`main` 与 `e2e` job 均新增 `Verify Noto CJK font for watermark rendering`（`fc-match` / `fc-list` + 字体文件存在性检查），确保 `fonts-noto-cjk` 实际可用。
  - CI 诊断增强：`backend/tests/run-all.mjs` 支持 `CERTIMAX_TEST_FAILURE_SUMMARY` 输出脱敏失败断言摘要（仅场景名与断言名，剥离 `→` 后实际值，不含密码/密钥/数据库/上传文件）；e2e job 失败时打印摘要并上传 `e2e-failure-summary` artifact。保留 `continue-on-error: true` 直至连续绿。

### Tests

- 本地等价 CI 验证（`CERTIMAX_TEST_SKIP_BUILD=1`、`CERTIMAX_TEST_WORKERS=1`、日志 `warn`）：`alpha22-e2e` 与 `alpha23-e2e` 各连续 2 次全绿（23/22 断言）；`test:e2e:all` 22 场景 / 400 断言 / 0 构建全绿；`test:ci` 26 场景 / 806 断言全绿；`test:all` 48 场景 / 1206 断言 / 1 次构建全绿；交付库校验通过（012 迁移 / 10 表 0 行 / 两哈希不变）。

## [1.0.0-alpha.27] - 2026-12-30

### Fixed

- **CI 远端 Browser E2E job `sh: 1: vite: not found`**：
  - `backend/tests/run-all.mjs` 支持 `CERTIMAX_TEST_SKIP_BUILD=1` 或 `--skip-build` 跳过整轮前端构建，且仅在 `frontend/dist/index.html` 存在时允许跳过；dist 缺失即报错中止，避免误用旧产物；跳过时输出「复用已有 dist，跳过前端构建」。`--phase=e2e`、`--phase=all`、`--only` 行为一致，`test:ci` 全 API 场景不受影响。
  - `phase1-e2e`（登录页 `isDev` 首次使用提示）与 `alpha20-ui`（动态 `import('/src/utils/user-format.js')`）两个场景依赖 Vite dev server：CI e2e job 恢复 `frontend npm ci`（依赖安装，不重复构建，npm 缓存由 setup-node 复用），并在 dist 下载后校验 `frontend/dist/index.html`；runner 对缺少 `frontend/node_modules/vite/bin/vite.js` 的情况给出明确报错。
  - `actions/upload-artifact@v4` 增加 `if-no-files-found: error`，确保构建产物缺失时 main job 立即失败。本轮 CI e2e job 仍保留 `continue-on-error: true` 以观察远端稳定性。

### Tests

- 本地等价 e2e job 验证：`CERTIMAX_TEST_SKIP_BUILD=1 npm run test:e2e:all` 跳过构建（0 次 build）、22 场景 / 400 断言全部通过；dist 改名后同命令报错中止（RC=1）；`npm run test:ci` / `npm run test:all` / `npm run test:e2e:all` 与交付库校验均通过，断言数不减。
- 顺带加固 `alpha20-ui.test.mjs` 两处等待（登录跳转改 `waitForURL`、关键字过滤前等待目标行可见），消除高负载下的偶发提前断言，断言内容与数量不变。

## [1.0.0-alpha.26] - 2026-12-30

### Changed

- **测试基础设施加速（不改变任何业务功能与生产安全默认参数）**：
  - `backend/tests/run-all.mjs` 整轮仅执行一次前端生产构建（原 14 次）；绝大多数 E2E 由 Express 同源托管 `frontend/dist`，不再逐场景启动 Vite dev。仅两个依赖 dev 模式行为的断言（`phase1-e2e` 登录页开发提示、`alpha20-ui` 源码模块动态导入）保留独立 Vite dev 场景，断言语义不变。
  - 新增双变体测试模板 SQLite（`backend/scripts/test-template.mjs`）：预迁移 012 + 种子 + 独立随机 `master.key` + WAL checkpoint；`changed` 变体含四角色预置账号（`must_change_password=0`），`initial` 变体保留首次强制改密语义，每场景复制到独立临时 `CERTIMAX_DATA_DIR`，交付库绝对不动。
  - 共享 Chromium 进程（`launchServer` + `connect`），每场景独立 context；`backend/tests/helpers/e2e.mjs` 提供请求计数 + 静默窗口的确定性等待，替换 45 处 `networkidle` 与 446 处固定 `waitForTimeout`（仅 `qa-e2e` 一处 el-tree 折叠动画保留固定等待并标注原因）；`reducedMotion: 'reduce'`、测试日志 `warn`。
  - 非认证类 E2E 通过真实 `/api/auth/login` 注入会话 Cookie；33 条纯接口/权限/404/403/落库断言迁入 `backend/tests/integration/layered-api-assertions.test.mjs`，逐条映射见 `backend/tests/assertion-migration.md`，总断言数只增不减。
  - 补齐原 `test:all` 漏跑的 3 个脚本（`system-perms`、`ui-auth-e2e`、`alpha14-ratelimit-e2e`），`test:all` 现等于 `test:ci ∪ test:e2e:all`；修正 `--only` 跳过构建与 `--phase=5|phase5` 命名一致性；新增 `CERTIMAX_TEST_WORKERS` 开关（默认 1，破坏性场景固定串行组，不共享 SQLite 写库）。
  - CI 拆分为 `Build & Backend Integration` 与 `Browser E2E` 两个 job，上传/复用 `frontend/dist` artifact，缓存 Playwright Chromium；E2E job 本轮保留 `continue-on-error: true` 以观察稳定性。

### Tests

- **优化前后对比（本机 Windows / Node 22）**：
  - `test:all`：44 场景 / 1150 断言 / 14 次构建 / 883.3s → **48 场景 / 1206 断言 / 1 次构建 / 598.6s（-32.2%）**。
  - `test:ci`：25 场景 / 771 断言 / 114.3s → **26 场景 / 806 断言 / 81.4s（-28.8%）**。
  - `test:e2e:all`：22 场景 / 433 断言 / 730.8s → **22 场景 / 400 断言 / 518.5s 与 517.3s（连续两次全绿，-29.1%）**；E2E 减少的 33 条断言已 1:1 迁入 API 层，总断言数 1204 → 1206。
- 前端构建成功；交付库校验通过（012 迁移 / 10 业务表 0 行 / 两哈希不变）；Argon2 生产参数、通知 60 秒轮询与 Cookie Secure 生产默认值均未改变。

## [1.0.0-alpha.25] - 2026-12-30

### Fixed

- **导入编号严格解析与判重绕过（P1-01）**：凭证编号仅接受无前导零的十进制正整数文本，`001`/`1e0`/`+1`/空格等非规范编号给出「编号格式非法，已按业务键判重」提示；ID 查询未命中时继续执行分类业务键、掩码兼容键与组合键判重，不再因不存在正整数编号提前返回而绕过查重；校验报告 `duplicateRows` 增加 `matchType`（`id`/`businessKey`）区分命中方式，导入页展示非法编号提示。
- **历史分类与导出脱敏字段回导重复（P1-02）**：组合键将历史 `THIRD_PARTY` 与 `BIZ_CLOUD` 归一化等价，长期有效凭证空到期日以空串一致参与；新增平台账号掩码兼容索引与脱敏值跳过规则，使「导出 → 清空编号 → 原样回导」仍能识别重复，零新增。
- **证照导出过期口径统一（P2-01）**：后端 `expiredTagOf` 与前端编辑页统一改为 `daysLeft(expiry_date, todayLocal()) < 0` 自然日口径，与 `credentialState`/台账一致；到期当天（含北京时 00:00–08:00）不再误标【已过期】。
- **过期证照逐张二次确认（P2-02）**：`expired_confirmed` 从单布尔升级为按凭证 ID 集合（复用 `watermark_config_json` 的 `__expiredConfirmedIds`，无新增迁移），每勾选一张过期证照单独确认；草稿保存与生成校验按集合判断；旧布尔 `expired_confirmed=1` 兼容映射为当时已选过期项集合。
- **部门编辑上级不存在返回 500（P2-03）**：`updateDept` 补齐上级存在性、同级重名与空名称校验，并捕获 `SQLITE_CONSTRAINT` 转可读业务错误；错误上级返回 422「上级部门不存在」，不再裸露 500。
- **证照导出候选部门筛选含下级（P2-04）**：`getCandidates` 的 `deptId` 改用 `deptTreeIds` 展开下级，与台账筛选和数据范围一致，筛选占位更新为「归属部门（含下级）」。
- **`generatedPages` 跨附件作用域风险（P2-05）**：抽出 `renderPdfPages`，页缓冲完全局部化并在 `finally` 清空；单份 PDF 中途渲染失败只标记该附件失败，不污染下一份 PDF。
- **备份 manifest 版本动态化（P3-01）**：`schemaVersion` 从 `schema_migrations` 最大版本读取，不再硬编码 `009`。
- **复核提醒去重与日期口径（P3-02）**：`REVIEW` 通知按接收人+凭证+复核日期去重，多次手动执行预警不再重复生成；`shouldGenerate` 与 `cleanupNotifications` 统一使用 Asia/Shanghai 自然日，消除跨零点偏一天。
- **手动预警成功文案（P3-03）**：`POST /api/alerts/run` 仅在 `result.skipped === true`（锁冲突）时返回「任务正在执行中」，成功执行返回「预警计算已执行」，不再把跳过通知数误判为锁冲突。
- **部门同级重名 409 文案（P3-04）**：与创建部门一致返回「同级下部门名称已存在」。
- **工作台分类占比图例截断（P3-05）**：ECharts 图例由 `scroll` 改为自动换行的 `plain` 布局并调整环形图位置，1366 视口下分类名可读。

### Tests

- 新增 `alpha25-fixes.test.mjs`（43 项后端集成）与 `alpha25-e2e.test.mjs`（9 项浏览器 E2E），注册进 `test:all`、`test:e2e:all`、`test:ci`；覆盖 12 项修复与旧布尔兼容、故障注入页缓冲隔离、失败页不串页、逐张确认、部门树含下级、图例布局等；`test:all`、`test:e2e:all`、`test:ci`、前端构建与交付库校验全通过，交付库保持 12 迁移 / 10 业务表 0 行 / 两哈希不变。

## [1.0.0-alpha.24] - 2026-12-30

### Fixed

- **台账导出后原样导入导致重复追加**：导出文件含「编号」列但导入解析未识别，且校验仅做格式检查、不查库内是否已存在，确认导入无条件插入全部暂存行（开发库实测 21 → 38，+17 重复）。现新增导入去重模块 `duplicate.js`，默认「仅新增并跳过重复」，不覆盖已有数据。
- **重复检测规则**：优先按导出「编号」（凭证 ID）匹配已有凭证；无有效 ID 时按业务键匹配——平台账号 `platform_name + account_identifier`（并兼容导出掩码后的组合键兜底）、CA `certificate_serial` 或 `ca_brand + certificate_serial`、知识产权 `ip_registration_no`、资质/个人证书 `certificate_number`，无编号时用 `category + subcategory + name + owner_user_id + expiry_date` 组合键；同时检测文件内重复行。重复行不写入，在校验报告与错误明细中标注「重复：已存在凭证 #N」「重复：文件内第 N 行相同业务键」。
- **批次统计与前端导入页**：校验报告区分可新增 / 跳过重复 / 错误行，错误明细增加「类型」列并支持下载；全部为重复或错误时确认按钮禁用，确认导入拒绝且不产生新数据；批次历史展示新增 / 跳过重复 / 错误三列统计（从错误明细文件读取，无需新增数据库迁移）；确认导入仍保持原子性，平台账号唯一索引冲突转为可读业务错误而非 500；仅真正新增的凭证写「来源=导入」变更历史与审计。
- **模板兼容**：导入模板追加可选「编号」列与跳过重复说明，旧模板与合法新凭证导入不受影响。
- **登录页标题竞态（CI `e2e-phase1`）**：`main.js` 在路由首次解析完成后再按当前路由标题应用公开品牌信息，避免慢速 `/api/branding` 响应覆盖「登录 · ...」页面标题；`frontend-e2e.test.mjs` 增加 600ms 品牌接口延迟回归断言。

### Tests

- 新增 `alpha24-import-dedupe.test.mjs`（20 项后端集成）与 `alpha24-e2e.test.mjs`（16 项浏览器 E2E），注册进 `test:all`、`test:e2e:all`、`test:ci`；覆盖原样回导零新增、四类业务键与编号去重、文件内重复、修改后合法新增、批次三列统计、错误明细下载、原子性、平台账号唯一可读提示与界面按钮状态；开发库真实浏览器走查 14/14 通过，测试数据已清理。

## [1.0.0-alpha.23] - 2026-12-29

### Fixed

- **部门负责人证照导出预览 500**：`credentialScope(user, 'c')` 已带 `c.` 前缀，`certificate-exports/service.js` 三处又重复拼接 `c.$1` 导致 `c.c.owner_dept_id` SQL 错误；保持现有角色权限与数据范围不变（部门负责人拥有 `credential:export` + `file:download` 与 `DEPT_TREE` 范围），移除多余替换，部门负责人候选/预览/草稿/生成全部正常，越权访问返回 404 可读提示。
- **新建页直接生成结果丢失与组件复用**：`AppLayout.vue` 的 `router-view` 按 `$route.path` 设置 key，避免 `/:id/edit` → `/new` 复用组件残留上次项目结果；`generate()` 改为生成完成后再跳转编辑路由，避免组件重建导致下载入口丢失。已生成项目改动配置后再生成给出「请新建导出项目」提示，避免 409 冲突。

### Changed

- **水印配置改为项目信息勾选 + 无水印导出**：移除自由文本输入与两段说明；水印内容提供项目名称/项目用途/日期/操作人 4 个选项，默认勾选项目名称与项目用途；新增「启用水印」总开关，关闭或内容全不选即输出无水印文件（预览与原始附件字节一致，清单/README 标注「无水印」）。旧 `text` 字段仅作历史草稿兼容保留，不丢失历史自定义文字。
- **水印渲染与参数增强**：新增水印字号（12–36px）、整体水印缩放（50%–200%，与字号独立）、水印颜色选择器（默认 `#475569`，6 个预设色）；平铺步长改为按 `ctx.measureText(label).width` 实测包围盒自适应计算，长项目名/用途或多项附加内容叠加时同行不再首尾叠字；预览、草稿保存与正式生成仍完全同源。
- **右侧预览区 UI 调整**：标题由「水印预览（后端同源）」改为「水印预览」；预览卡片高度按 `calc(100vh - 130px)` 延伸并配合 sticky 与两列网格布局（操作栏归入左侧区域），底部距视口约 23px；内部图片/PDF 按实际比例动态展示不拉伸，空状态提示居中于预览区，说明文字与 PDF 翻页控件位置固定不被遮挡；1366 上下布局、1920 左右分栏、125% 等效视口均无溢出与错位。

### Tests

- 新增 `alpha23-certificate-exports.test.mjs`（23 项后端集成）与 `alpha23-e2e.test.mjs`（22 项浏览器 E2E），更新 `alpha22-e2e.test.mjs` 断言；覆盖部门负责人权限与范围、长水印防重叠步长、无水印导出、字号/缩放/颜色、旧配置兼容、预览标题与底部对齐、JPG/PDF 单页翻页、空状态、1366/1920/125% 布局及新建页生成下载入口；`test:all`、`test:e2e:all`、`test:ci`、前端构建与交付库校验全通过。

## [1.0.0-alpha.22] - 2026-12-29

### Fixed

- **证照导出预览 500 与异常业务化**：修复开发库演示附件为占位假字节（`JPEG-demo-bytes` / 假 PDF）导致 `loadImage`、`pdfjs` 抛错冒泡成裸 500「服务内部错误」；`@napi-rs/canvas` / `pdfjs-dist` 渲染、字体注册、图片魔数与 PDF 头校验统一捕获并转换为可读中文业务错误（422/404），不向前端暴露裸 500；预览按「当前附件 + 当前页 + 当前表单水印配置」实时请求同源水印 PNG（`no-store`、不落盘），支持 250ms 防抖与过期请求丢弃。
- **归属部门筛选改为完整部门树**：证照选择筛选区复用统一 `DeptTreeSelect` 与 `/api/ref/departments/tree` 完整树，所有顶级与子级可展开（手风琴、点名称选本级、点箭头展开下级、可清空），替换原先仅平铺一级 `el-option` 导致只能看到首个顶级的下拉；1366/1920 下拉不溢出、不被遮挡。
- **水印文字改为自由文本 + 可选自动附加信息**：「文字模板」改为「水印文字」自由输入（默认「仅供对外提供使用」，≤200 字符，花括号/竖线/特殊字符按原文渲染不报错）；项目名/用途/日期/操作人改为 4 个独立复选开关并默认关闭，勾选后由后端按「 · 」自动附加到自由文本后，预览、草稿保存与正式生成完全同源；空文字统一回退默认值并在生成前提示。
- **旧水印配置兼容**：读取历史 `watermark_config_json` 中的 `{项目名}` `{用途}` `{日期}` `{操作人}` 占位符时安全降级为「自由文本 + 对应自动附加开关」，预览与生成不再出现占位符残留或 500；清单与 README 输出解析后的实际水印文案。
- **体验中发现并修复的附加问题**：过期确认弹窗凭证名称显示 `undefined`；删除已选预览项后预览残留；新建页直接生成时草稿路由未就绪导致保存失败；同目录同名附件因序号前缀使 `_2` 重名处理失效，改为按清洗后的原始文件名判重（如 `01_高新证书.png` / `02_高新证书_2.png`）；开发库演示附件替换为真实可渲染的 JPG/PDF（记录与文件名不变，`file_size`/`sha256` 同步）。

### Tests

- 新增 `alpha22-certificate-exports.test.mjs`（29 项后端集成）与 `alpha22-e2e.test.mjs`（26 项浏览器 E2E），注册进 `test:all`、`test:e2e:all`、`test:ci`；覆盖自由文本与特殊字符、自动附加、旧模板兼容、损坏图片/PDF/缺失文件业务错误、部门树展开与过滤、JPG/PDF 单页预览、草稿恢复、完整打包与解压检查。

## [1.0.0-alpha.21] - 2026-12-29

### Added

- **证照导出功能（v2 方案落地）**：面向投标/对外提供证照，导入导出页新增一级页签「证照导出」（原「台账导入导出」内容原样保留），支持新建导出项目、勾选资质证照与员工个人证书附件、水印配置与后端同源预览、草稿保存/恢复、同步生成并打包下载、输出包缺失「需重新生成」。
- 依赖新增 `@napi-rs/canvas`、`pdfjs-dist`、`pdf-lib`（不降级矢量水印）；图片输出带平铺斜向中文水印 PNG，源 PDF 逐页栅格化叠水印后合成多页纯图 PDF（无矢量文本层，不能单独删除水印层；纯图提高篡改成本但不替代加密签名）。
- 压缩包按一级分类与人员中间层组织：`01_资质证照/<凭证ID>_<清洗后凭证名>/`、`02_员工个人证书/<人员分组名>_<人员唯一标识>/<凭证ID>_<清洗后凭证名>/`；附 UTF-8 BOM `00_导出清单.csv` 与 `README.txt`；输出包保留 30 天且**不纳入每日备份**（派生产物可重新生成）。
- 迁移 `012_certificate_exports.sql`（只增不改、幂等、迁移前自动备份）：新增 `certificate_export_projects`、`certificate_export_items` 与索引；交付库升至 012 后 10 张业务表 0 行、两哈希不变。
- 审计动作新增 `CERT_EXPORT_CREATE` / `DRAFT_SAVE` / `PREVIEW` / `GENERATE` / `REGENERATE` / `DOWNLOAD` / `DELETE`（前后端中文映射）；新增预览 60 次/分钟/IP、生成 5 次/分钟/IP 限流（测试可用环境变量放宽）与单进程串行锁。
- 前端独立新建/编辑页采用左右分栏工作台与粘性同源预览，支持过期二次确认与【已过期】标注、无附件禁止勾选、未保存离开提醒、1366 上下布局 / 1920 左右分栏；路由支持 `?tab=certificate` 保持页签，仅 `credential:export` + `file:download` 可见。
- Ubuntu CI 与部署指南要求安装 `fonts-noto-cjk`，启动仅警告，预览/生成前严格检测中文字体并明确报错阻断。

### Fixed

- 动态路由改为增量幂等注册，避免导航中重注册导致匹配到 catch-all；新增独立新建/编辑路由。

### Tests

- 新增 `alpha21-certificate-exports.test.mjs`（32 项后端集成）与 `alpha21-e2e.test.mjs`（19 项浏览器 E2E），注册进 `test:all`、`test:ci`、`test:e2e:all`；覆盖迁移幂等、权限与范围、候选标记、同源预览、纯图多页 PDF、人员中间层、同名不同标识不合并、过期确认与标注、串行锁、输出缺失重新生成、清理任务、备份不含 exports、字体缺失报错与 1366/1920 布局。

## [1.0.0-alpha.20] - 2026-12-28

### Fixed

- **顶栏用户头像首字母**：新增统一 `avatarInitial()`（优先姓名/显示名，其次登录账号；英文字母转大写，中文/数字/符号原样，全空兜底 `?`），顶栏头像复用后 admin 显示 `A` 而非小写 `a`，中文名与特殊字符不报错。
- **系统管理二级菜单图标**：8 个二级菜单补齐 Element Plus 语义图标（User / OfficeBuilding / Key / AlarmClock / Unlock / Tickets / FolderOpened / Setting），子菜单图标略小并缩进对齐，1366/1920 下不换行不截断；菜单名称、路由、权限码不变。
- **顶栏全局搜索框接入真实查询**：Enter 或点击搜索图标跳转凭证台账并携带 `keyword`，列表读取 `route.query.keyword` 初始化与响应筛选；空字符串即时清空 URL 参数并恢复列表；已选筛选与关键字兼容、输入框回显、无权限提示与无结果空态正常；结果受既有数据范围限制。

### Tests

- 新增 `tests/integration/alpha20-ui.test.mjs`（15 项浏览器 E2E），注册进 `test:all`、`test:e2e:all`，覆盖头像规则、8 个菜单图标与对齐、全局搜索联动与清空恢复。

## [1.0.0-alpha.19] - 2026-12-28

### Changed

- **命名分层与界面文案统一**：正式全称「企业凭证台账管理系统」保留用于 README、版权说明与文档；界面产品副名统一为「企业凭证管理平台」（侧边栏顶部、登录页顶部、浏览器标题），英文主品牌保持 `CertiMax`。
- 登录页副标题改为涵盖五类凭证；首张卡片标题改为「多类凭证统一台账」，副文改为「资质证照 · 个人证书 · CA 证书 · 平台账号 · 知识产权」；胶囊、主标题、其余三张卡片与动态版权行保留。
- 浏览器标题统一为「页面名 · CertiMax 企业凭证管理平台」，登录页为「登录 · CertiMax 企业凭证管理平台」；品牌接口加载后同步更新，失败回退默认。
- 侧边栏底部用户信息去重：姓名与角色名称相同或姓名为空时第一行显示登录账号，第二行显示「角色 · 数据范围」，1366 下无截断；顶栏用户 chip 同步去重。
- 系统基础配置页补充站点中英文名称用途说明；README 中的「四类凭证」表述同步为「五类 / 多类凭证」。

### Added

- 迁移 `011_branding_copy.sql` + `.mjs`（只增不改、幂等、迁移前自动备份）：仅当 `siteNameZh` 为旧默认（「企业凭证台账管理系统」或「企业凭证台账管理」）时更新为「企业凭证管理平台」，用户自定义值不覆盖；旧 `siteName` 保留兼容；交付库升至 011 后业务表仍 0 行、两哈希不变。

### Tests

- 新增 `alpha19-branding.test.mjs`（011 迁移幂等与自定义保护）与 `alpha19-e2e.test.mjs`（登录页/侧边栏/标题/用户信息去重/配置联动/1366 布局），注册进 `test:all`、`test:ci`、`test:e2e:all`；同步更新 alpha13/alpha15/frontend-e2e 中站点名与标题断言。

## [1.0.0-alpha.18] - 2026-12-28

### Fixed

- **凭证台账筛选区与批量修改弹窗「二级分类」下拉空白**：alpha.17 将前端 `SUBCATEGORIES` 从 code 字符串数组改为 `{ value, label }` 对象数组以适配新建抽屉，但 `CredentialList.vue` 两处仍按旧字符串数组消费（`:key="s" :value="s" :label="SUBCATEGORY_LABEL[s]"`），导致选项对象无 label、v-model 被写入对象。统一改为 `:key="s.value" :value="s.value" :label="s.label"`，并在 `utils/constants.js` 标注前端数据结构契约，防止再次漂移。
- 开发库历史费用数据更正：`湖北省政府采购平台CA`（#20）`cost_cents` 由 `258`（按元误存为分）更正为 `25800`（258.00 CNY），并写入变更历史与审计日志说明原因；交付库未改动。

### Tests

- 新增 `tests/integration/alpha18-e2e.test.mjs`（24 项浏览器 E2E），注册进 `test:all`、`test:e2e:all`：覆盖 5 个一级分类切换后二级下拉选项与查询联动、重置禁用、批量修改弹窗与新建抽屉二级联动、部门树筛选联动、1366/1920/125% 等效视口无溢出与无遮挡，以及 Alpha 17 分类/字段/费用/前缀综合补测。

## [1.0.0-alpha.17] - 2026-12-28

分类与扩展字段增强 + 相关缺陷修复（Step 1–3 合并发布）。

### Added

- **新增一级分类「知识产权与授权许可」`INTELLECTUAL_PROPERTY` 与 2 个二级**：`IP_RIGHT` 权利证书（商标/专利/软著/著作权登记）、`LICENSE_GRANT` 授权许可（品牌/技术/渠道/特许经营/软件许可）；支持到期预警、续期、筛选、导出与批量操作。
- **分类扩展字段增强**：新增 `key_custody`（私钥保管方式：自管 / 第三方托管 / 无私钥）与 IP 专属 7 个结构化列（`ip_registration_no`、`ip_type`、`right_holder`、`jurisdiction`、`licensor_name`、`license_scope`、`license_region`）；`ext_json` 继续不启用。
- 迁移 `010_category_extension.sql` + `010_category_extension.mjs`（只增不改、幂等、迁移前自动备份）：新增 8 个列与 3 个索引，不修改/删除 001–009 对象，不重写既有分类值；交付库升至 010，10 张业务表仍 0 行，主密钥与初始密码文件哈希不变。
- 表单与详情页扩展字段按分类分组渲染（证书信息 / 密钥与口令 / 采购与部署 / 账号信息 / 安全与风险 / 注册与绑定 / 权利证书 / 授权范围），二级相关分组按当前二级收窄展示。
- 导入模板仅追加 8 列并更新填写说明与枚举取值（费用列注明“元”、私钥保管方式、知识产权/许可类型、第三方服务账号合并说明）；兼容旧模板表头与旧分类名称（含 `A./B./C./D.` 前缀与旧二级名称）。

### Changed

- 移除一级分类下拉显示的 `A./B./C./D.` 前缀，全站统一无前缀中文名；**所有既有 `category`/`subcategory` 枚举 code 保持不变**。
- `THIRD_PARTY`（第三方服务账号）软废弃并合并到 `BIZ_CLOUD`：新表单/筛选不展示，历史记录保留原 code 与原中文名显示，导入旧名称自动映射到 `BIZ_CLOUD`，不批量改历史数据。
- `private_key_location` 由全 CA 必填改为 `key_custody=自管` 时条件必填；历史记录 `key_custody` 留空视为未声明、不强制回填；`purchase_platform` 停用（列保留兼容旧模板与历史数据）。
- `mfa_enabled` 改为非必填，未开启时在详情显示「否（未开启 MFA，存在风险）」风险提示；`last_password_change` 标签明确为「上次改密 / 密钥轮换日期」。
- 后端 `CURRENCIES` 补齐「其他」、`CHANGE_LOG_FIELDS` 补齐全部扩展字段，与前端统一；条件必填 422 报错统一使用中文字段标签。
- `INSURANCE` 保险保单、`DOMAIN_FILING` 域名与网站备案、`EQUIPMENT_CERT` 设备证照留二期评估，不纳入首期。

### Fixed

- **费用单位口径不一致**：新建/编辑/导入按“元”输入（最多两位小数），后端统一归一化 ×100 存整数分，详情与导出按元展示（带币种）；修复填 1200.50 元被 422、填 1200 元存为 12 元、导出直接显示分数等问题。
- **单条编辑切换分类未清空不适用扩展字段**：补齐清空逻辑并与新分类必填校验同源；批量改分类后按新分类校验必填项，失败整批回滚。
- 后端条件必填报错直接输出数据库键名（如 `ca_brand为必填项`）改为中文标签；`getCredential` 关键字搜索覆盖 IP 编号/权利人/许可方。

### Tests

- 新增 `tests/integration/alpha17-category.test.mjs`（51 项后端集成）与 `alpha17-e2e.test.mjs`（14 项浏览器 E2E），注册进 `test:all`、`test:ci`、`test:e2e:all`；适配 `r2-fixes.test.mjs` 批量改分类必填校验断言；`delivery-check.mjs` 迁移基线升至 010。
- 覆盖费用元→分→元全链路、单条/批量换分类、IP 两类、`key_custody`、`mfa_enabled`、`THIRD_PARTY` 兼容、前缀一致性、010 迁移幂等与交付库约束。

## [1.0.0-alpha.16] - 2026-12-25

### Fixed

- **系统配置页「上传 / 替换 Logo」按钮无响应**：`v-for` 内的模板 ref 被 Vue 收集为数组，直接调用 `logoInputRef.click()` 抛 `TypeError`；新增 `triggerLogoPick()` 兼容数组与单元素，点击按钮可正常唤起文件选择器并上传。
- `alpha15-e2e` 改为真实点击按钮并通过 `filechooser` 选文件，断言无未捕获异常，防止回归。

## [1.0.0-alpha.15] - 2026-12-25

### Added

- **品牌配置化**：`siteNameEn`（默认 `CertiMax`）、`siteNameZh`（默认 `企业凭证台账管理系统`）、`siteLogo` 三项系统配置；公开只读接口 `GET /api/branding` 与 `GET /api/branding/logo`（登录前可访问，仅返回品牌字段）；`config:manage` 可上传/替换/恢复默认 Logo，存于 `data/branding/` 并纳入备份/恢复。
- 迁移 `009_branding.sql`（只增不改、幂等）：旧 `siteName` 保留兼容，作为 `siteNameZh` 初始值，界面不再以旧单字段为主；历史审计对象列仍显示中文配置项名。

### Changed

- **系统管理菜单展示文案**：用户管理→系统用户管理、部门树管理→部门信息配置、敏感信息查看权限→敏感信息授权、审计日志→审计日志查看、备份管理→数据备份管理；路由 URL、权限码、接口与审计动作/对象语义不变。
- **全站品牌联动**：新增全局品牌状态，登录前拉取公开品牌接口，失败回退默认；侧边栏、登录页（含版权行）、`document.title`（统一「页面名 · 英文名 · 中文名」）、favicon 随配置即时生效；Logo 版本参数确保缓存失效。
- 系统基础配置页增加站点英文/中文名称校验（必填、1–50 字符、去首尾空格）与 Logo 预览/上传/恢复默认，支持 SVG/PNG/JPG/WebP ≤ 1MB，SVG 严格拒绝脚本/事件属性/DOCTYPE/ENTITY 并带 CSP `sandbox` 与 `nosniff` 响应头。

### Tests

- 新增 `tests/integration/alpha15-fixes.test.mjs`（25 项后端集成）与 `alpha15-e2e.test.mjs`（17 项浏览器 E2E），注册进 `test:all`、`test:ci`、`test:e2e:all`；同步更新 `ui-auth-e2e` 菜单文案断言；交付库升级至 `009_branding`，10 张业务表 0 行、两哈希不变。

## [1.0.0-alpha.14] - 2026-12-25

### Added

- **P3-01 公开配置子集接口 `GET /api/ref/config`**：所有已登录用户可读，仅白名单返回 `uploadMaxSizeMb` 与 `allowedFileTypes`，不暴露会话/审计/备份/预警等管理配置项；`GET/PUT /api/config` 权限与行为不变（仅 `config:manage`）。

### Fixed

- **P3-01 附件上传上限/类型提示硬编码**：`FileManager.vue` 改为读取 `/api/ref/config` 动态展示「仅支持 X / Y / Z，单文件 ≤ N MB」与隐藏 file input 的 `accept`；加载失败回退默认值并给轻量提示与重试入口，不阻塞上传。上传超限时后端 422 文案补充当前上限（如「文件大小超过系统配置的上限（1MB）」），与界面提示同源。
- **P3-02 重复输入已选标签按回车取消该标签**：`CredentialForm.vue` 在回车捕获阶段接管标签提交，已选标签重复回车不触发 el-select toggle-off，清空输入并提示「该标签已添加」，原有标签保留；单次回车即可新增合法标签。
- **P3-04 标签达 10 个上限无可见提示**：移除 `:multiple-limit="10"` 由 `onTagsUpdate` 统一兜底，回车与选择路径均即时提示「标签最多 10 个」，总数保持 10、已有标签不清空。
- **P3-05 登录限流提示不含等待秒数**：`loginLimiter` 429 响应文案改为「登录请求过于频繁，请 X 秒后再试」，同源设置 `Retry-After` 头与 `data.retryAfterSeconds`；默认 10 次/分钟/IP 策略与账号 5 次错误锁定提示均不变。前端 `request.js` / `Login.vue` 展示含秒数提示，响应无秒数时保留原兜底文案。
- **P3-03 部署运维指南健康检查说明**：`docs/部署与运维指南.md`（不入库）同步为 `/api/health` 仅返回 `status/time` 用于冒烟、详细健康使用仅超管可访问的 `/api/health/detail`；仓库内 `README.md`、`backend/README.md` 与部署脚本注释已核对一致。

### Tests

- 新增 `tests/integration/alpha14-fixes.test.mjs`（13 项后端集成）、`alpha14-ratelimit.test.mjs`（5 项限流回归）、`alpha14-e2e.test.mjs`（11 项浏览器 E2E）、`alpha14-ratelimit-e2e.test.mjs`（登录页秒数提示与恢复），注册进 `test:all`、`test:ci`、`test:e2e:all`。

## [1.0.0-alpha.13] - 2026-12-25

### Fixed

- **P1-01 续期「提交待验证」缺少证据时反馈不可见**：`POST /api/renewals/:id/submit` 409 文案明确为「请先上传至少 1 个证据附件，再提交待验证」并附 `details.code=EVIDENCE_REQUIRED`；请求拦截器显式处理 409 业务冲突；前端提交前校验证据数量，不足时 toast 提示并滚动/聚焦证据区与就地错误，不产生无效提交请求；后端 409 同样展示可见错误并定位证据区。
- **P1-02 同一凭证重复创建续期任务无提示**：`POST /api/renewals` 409 文案包含已有未关闭任务号（如「该凭证已有未关闭续期任务 #1…」）并附 `details.openTaskIds`；创建弹窗展示冲突提示与「查看已有任务 #N」跳转入口，弹窗不静默关闭，原任务不丢失、任务列表数量不增。
- **P2-01 标签超 20 字符静默丢弃并清空已选标签**：`CredentialForm` 改为在 `update:model-value` 阶段拦截非法标签，拒绝超长标签时保留原有合法标签并提示「单个标签不能超过 20 字符」，保持去重与最多 10 个；修复 `allow-create` 创建项路径导致的已选数组覆盖。
- **P2-02 手动执行预警计算后不刷新执行记录、无成功提示**：根因是成功结果中的 `skipped` 为「跳过凭证数」（数字）却被当成锁重入布尔值判断，导致提前 return 且不调用 `loadDraft()`；改为仅 `skipped === true` 视为重入，执行按钮 loading 防重复，成功后 toast「预警计算已完成：扫描 X · 生成 Y · 跳过 Z · 失败 W」并显式刷新 `/api/alerts/runs` 执行记录，失败明确提示。
- **P2-03 右上角用户菜单点击热区与键盘可达性**：触发器改为原生 `<button class="cm-user-chip">` 且子元素不拦截指针事件，整块头像/姓名/箭头区域点击稳定展开 `el-dropdown`（鼠标与键盘 Enter/Space/方向键均回归）；个人中心/修改密码/退出登录入口可正常打开。
- **P2-04 归档确认框「归档原因」无标签/占位**：凭证详情与台账列表归档弹窗统一为带「归档原因（必填）」标签与 `请输入归档原因` 占位的确认框，未填就地校验；取消操作不再误弹错误提示；归档原因写入审计。
- **P2-05 取消敏感信息授权不采集原因、审计为固定文案**：角色授权与用户补充授权的取消均改为必填原因输入（标签、占位、就地校验），后端对空原因返回 422 并写入审计真实原因，不再使用固定文案。
- **P2-06 重置密码后账号仍显示「锁定中」**：后端 `resetUserPassword` 自基线起已清空 `failed_login_count` 与 `locked_until`；本次补齐前端重置后自动刷新用户列表（锁定标记即时消失）与确认文案说明，并新增「5 次错误锁定 → 管理员重置 → 临时密码立即登录且强制改密」回归用例锁定该行为。
- **P3-01 预警规则级别语义倒置**：后端与前端均按「提醒 > 关注 > 警告 > 紧急」级别顺序校验提前天数严格递减（EXPIRED 条件固定为 0），不符合返回明确字段错误，不再仅按天数排序静默接受。
- **P3-02 复核提醒提前天数 366 被静默钳制**：`/api/alerts/rules` 补 `reviewDaysBefore` 1–365 区间校验；前端系统配置与预警规则页移除静默上限钳制，改为超限即时提示并阻止保存。
- **P3-03 审计 CSV 时间为 ISO UTC、部分「操作对象」为空**：导出时间统一按 `Asia/Shanghai` 格式化为 `YYYY-MM-DD HH:mm:ss`；新增共享 `auditObjectLabel` 从审计详情与主表补全角色名、用户账号、中文配置项名称等可读对象，列表与 CSV 同源；保持 UTF-8 BOM 与导出写审计。
- **P3-04 `/api/health` 未鉴权暴露主机与进程信息**：公共 `/api/health` 收敛为 `{ status, time }`，移除 pid、uptime、磁盘容量、最近任务详情等；详细健康信息迁移至仅超级管理员可访问的 `GET /api/health/detail`，部署冒烟/CI/E2E 仍可校验 `status=up`。
- 续期退回/取消确认框增加提交防重入，避免弹窗关闭后残留校验提示。

### Changed

- 体验补充：低分辨率（960×632）下长下拉与用户菜单自适应滚动/视口内定位，不改变 1366/1920 正常布局；统一关键操作成功反馈（配置保存、备份创建/校验/删除、通知标记已读等已有 toast 经回归确认）。
- 同步更新 README 与后端 README 的健康检查接口说明。

### Tests

- 新增 `tests/integration/alpha13-fixes.test.mjs`（52 项后端集成断言）与 `tests/integration/alpha13-e2e.test.mjs`（44 项浏览器 E2E 断言），并注册进 `test:all`、`test:ci`、`test:e2e:all`；适配 `r2-fixes`、`phase6`、`ui-auth-e2e` 既有断言。
- 全量回归 `npm run test:all`、`npm run test:ci`、`npm run test:e2e:all` 与 `frontend npm run build` 全部通过。

## [1.0.0-alpha.12] - 2026-12-24

### Fixed

- **凭证详情「分类扩展字段」显示数据库键名与日期时间未格式化**：改为按当前分类 `EXTENSION_FIELDS` 白名单渲染并取其中文标签；`custodian_name`、`last_notify_at`、`cost_cents` 等非扩展/展示字段不再混入扩展字段；CA 费用按「元 + 币种」展示（如 `1200.00 CNY`），ISO 时间戳统一格式化为 `YYYY-MM-DD HH:mm`，布尔字段统一显示「是 / 否」，账号责任人显示姓名而非编号。
- **审计日志动作、对象与详情键名未完全中文化**：前后端 `AUDIT_ACTIONS`、`AUDIT_TARGETS` 补齐全部实际写入的 `TASK_*`、`DEPARTMENT` 等映射（含后端审计 CSV 导出）；`AuditLogs.vue` 补齐 `DETAIL_LABELS` 并对详情中的 ISO 时间戳做本地格式化。
- 补充 `credentials-e2e`（四类凭证扩展字段中文标签、无键名与 ISO 时间直显）及 `phase5-e2e`（审计动作与详情中文化）回归断言。

## [1.0.0-alpha.11] - 2026-12-24

### Changed

- **续期流程优化：经办人申报结果 + 验证人核验确认**（不强制经办人与验证人为不同人，状态机、权限码、数据范围、「同一凭证唯一未关闭任务」与逾期规则不变；**零数据库迁移**，复用 `renewal_tasks` 现有字段）：
  - 申报前移：`IN_PROGRESS` 阶段任务详情抽屉展示「续期结果申报」表单，经办人可填写/暂存/更新新到期日或长期有效、实际费用与币种（金额 ≥ 0、两位小数）、完成说明、下次复核日期（新增 `POST /api/renewals/:id/declaration` 暂存接口）；「提交待验证」校验证据 ≥ 1 且申报完整合法后写入 `renewal_tasks` 并进入 `PENDING_VERIFY`，抽屉只读展示申报值（修复此前 `PENDING_VERIFY` 阶段不显示新到期日的问题）；退回（`PENDING_VERIFY → IN_PROGRESS`）保留已申报值供经办人修改重提。
  - 核验确认：「验证完成」弹窗预填经办人申报值，验证人可直接确认或修改；只有确认完成后才回写凭证到期日/长期有效或复核日期、同步 CA `renewal_date`、写续期回写 `change_logs`、解除自动静默并发送完成通知；未修改最终值时校验仍按规则执行。
  - 允许验证人修正并留痕：验证人修改任一申报字段时必须填写「修正说明」（前端弹窗条件展示并必填，后端校验非空、≤500 字符）；原申报值、修正后值、修正说明、操作人与时间写入 `audit_logs.detail_json`（关联 `target_type='TASK'`、`TASK_COMPLETE`）与 `change_logs`（`核验修正-<字段>` 与 `核验修正说明`，`change_source='RENEWAL'`），任务详情按任务编号回查展示修正说明。
- **下次复核日期通用化**：`REVIEW` 任务必填，完成回写 `credentials.review_date` 并留痕；`MANUAL` / `ALERT` 任务可选，填了回写 `review_date` 并写变更历史、不填保留凭证原有复核日期不覆盖；默认不自动填值，输入框 placeholder 为「建议为新到期日提前 30 天，或沿用原复核日期」；统一校验晚于今天，非长期有效时不得晚于新到期日（长期有效不限制上限）。
- **通知补派单人**：提交待验证通知派单人（`created_by`）+ 证书管理员/部门负责人验证角色（去重、跳过禁用/离职用户），正文含凭证名称、任务编号、申报结果摘要与跳转链接；完成时通知派单人、归属人、保管人、经办人（去重、跳过禁用/离职），正文含最终结果摘要；退回/取消维持原通知对象并补充派单人、经办人，改派补充派单人与原经办人（均复用 `RENEWAL` 通知类型）。

### Fixed

- **`归属部门` 下拉框在行内筛选表单中塌缩为清空按钮宽度**：`DeptTreeSelect` 宽度固定到根容器，文本正常省略显示；涉及凭证台账、导入导出、用户管理（筛选宽度调至 220px），凭证台账查询区重排为等宽栅格，窄屏自适应换行。
- **发起续期 / 批量创建续期任务弹窗下拉无数据且「取消」关不掉**：`CreateTaskDialog` 与 `BatchCreateTaskDialog` 契约为 `visible`/`update:visible`，修正 `CredentialDetail.vue` 与 `CredentialList.vue` 误用 `v-model`（`modelValue`）导致的属性透传与事件失联问题。

### Tests

- 新增 `tests/integration/renewal-declare.test.mjs`（56 项：暂存与提交校验、只读申报展示、未修改直接确认与修改修正说明必填/审计/变更历史留痕、下次复核日期回写与保留、退回重提、通知收件人与禁用/离职跳过、权限/状态机/唯一任务/逾期不回归），注册进 phase 5 与 CI 回归。
- 适配 `phase5-renewals-import`、`phase5-regression` 提交申报参数断言；扩展 `phase5-e2e` 覆盖申报表单、本地必填拦截、暂存草稿、只读申报展示、预填核验、修改显示修正说明与未填拦截、回写与 `1366`/`1920` 视口无横向溢出；`frontend-e2e` 版本徽章断言改为读取根目录 `VERSION` 计算期望值（去除硬编码 `Alpha 10`）；审计日志详情补充新审计键中文标签。

## [1.0.0-alpha.10] - 2026-12-23

### Changed

- **确认产品决策范围（沿用 alpha.09，不回退）**：8 项系统管理权限全部收归 `SYS_ADMIN` 角色专属，部门负责人（`DEPT_MANAGER`）等其他角色不再单独持有审计日志查看、预警规则配置、系统配置等系统管理权限；需开通敏感信息明文查看时统一通过「系统管理 → 敏感信息查看权限」页面授予 `secret:view`。此决策为最终产品口径，后端 422 校验、`requirePermission`/`requireSuperAdmin` 守卫与启动幂等清理保持不变。

### Fixed

- **角色权限配置「系统管理」空分组标题体验缺陷**：`RoleManage.vue` 非系统管理员角色编辑时直接不渲染空的「系统管理」分组，仅在矩阵顶部保留简短说明与「系统管理 → 敏感信息查看权限」入口引导；登录页顶部版本徽章调整为右对齐。仅调整前端展示与文案，未开放任何权限码，后端守卫与幂等清理不变。
- 补充 `ui-auth-e2e` 与 `e2e-phase1` 断言（不渲染空的系统管理分组、无系统管理权限勾选项、顶部入口提示、登录页版本徽章右对齐、无控制台错误）；同步版本至 `1.0.0-alpha.10`。

## [1.0.0-alpha.09] - 2026-12-23

### Changed

- **系统管理权限收归系统管理员专属**（决策加固，覆盖角色权限配置中对系统管理权限的自由勾选）：新增前后端同源常量 `SYSTEM_PERMISSION_CODES`（`user:manage`、`dept:manage`、`role:manage`、`alert:manage`、`secret:grant`、`audit:view`、`backup:manage`、`config:manage`）。仅 `SYS_ADMIN` 角色/超管可持有与行使；`secret:grant` 页面标签明确为「敏感信息查看授权管理（仅系统管理员）」，避免与「敏感信息查看授权（`secret:view`）」混淆。启动种子会幂等清理非 SYS_ADMIN 角色历史误配的系统管理权限码，已部署库重启即生效，无需手工改库。

### Fixed

- **证书管理员被赋予 `secret:grant` 后进入「敏感信息查看权限」报错且表格空白**：根因是角色权限配置把系统管理权限 `secret:grant` 分配给了 `CERT_ADMIN`，导致侧边栏/路由放行，但页面并行调用的 `/api/roles`、`/api/users` 等管理接口被后端拒绝、`Promise.all` 整体失败。修复：后端角色创建/编辑拒绝分配系统管理权限码、`requirePermission`/`requireSuperAdmin` 双保险拦截历史误配、`/api/secret-grants` 增加超管守卫、`/api/auth/me` 过滤非超管的系统管理权限码；前端侧边栏系统管理与系统路由要求 `isSysAdmin`、角色权限配置隐藏系统管理权限勾选项、`SecretGrant.load()` 容错加载辅助列表。
- 补充 `ci-system-perms` 后端回归（覆盖 8 个系统管理权限码的历史误配拦截、审计与启动幂等清理）与 `ui-auth-e2e` 复现场景；同步版本至 `1.0.0-alpha.09`。

## [1.0.0-alpha.08] - 2026-12-23

### Changed

- **决策变更：超级管理员默认允许查看敏感信息明文**（`backend/src/middleware/permission.js`、`backend/src/modules/auth/service.js`）：`canViewSecret()` 现对 `is_super_admin=1` 或 `SYS_ADMIN` 角色直接放行，其他角色仍须角色授权或用户补充授权；`/api/auth/me` 的 `canViewSecret` 与后端判定同源。二次确认本人密码、审计日志、查看限流、30 秒自动遮罩等安全措施全部保留。覆盖原需求「超管不自动获得 secret:view」。
- 同步更新「敏感信息查看权限」页说明与角色授权状态展示（系统管理员显示「超管默认允许」），授权操作仍只写 `secret:view`，不扩大系统管理权限。

### Fixed

- **DeptTreeSelect 宽度塌缩与下拉异常**（`frontend/src/components/DeptTreeSelect.vue`）：根容器在 `el-form-item__content`（flex）内缺少 `width:100%` 导致塌缩为清空按钮宽度；补齐根容器与内部选择器 `100%` 宽度，并区分外层 `.el-popper` 与内层 `.el-select-dropdown` 宽度限制（240–460px），保留默认展开/手风琴/选本级/箭头展开/提示文案行为。
- **凭证「标签」下拉显示「无数据」**（`frontend/src/views/credentials/CredentialForm.vue`）：设置 `no-data-text="输入内容后按回车创建新标签"`，加载现有凭证标签作为可选项，新增标签去重与单标签 ≤20 字符即时过滤；保留 `multiple + filterable + allow-create + default-first-option`、最多 10 个及前后端校验规则不变。
- **证书管理员被授权敏感查看后菜单/403 重复提示**：`SecretGrant` 路由与侧边栏菜单仅绑定系统管理权限 `secret:grant`；路由守卫改为按静态权限表先行判定，无权限直接跳 `/forbidden`；全局错误提示去重（拦截器 + 页面 catch / 并发 403 只弹一次）。
- **同标签切换账号权限误报**（`frontend/src/router/index.js`、`frontend/src/stores/session.js`）：`session.clear()` 重置全部会话状态并触发清理钩子，移除全部动态注册路由后再按新账号权限重新注册；登录前亦先清理上一账号状态，动态路由注册幂等且可重复执行；清理 `certimax*` 本地缓存与提示去重状态。
- 新增 `ui-auth-e2e` 浏览器回归场景，覆盖超管敏感查看、DeptTreeSelect/标签、授权后菜单与 403 单次提示、同标签多轮账号切换及 1366/1920/125% 视口；同步版本至 `1.0.0-alpha.08`。

## [1.0.0-alpha.07] - 2026-12-23

### Fixed

- **用户下拉统一格式，消除「· —」「· 一」后缀**：`GET /api/ref/users` 现 `LEFT JOIN departments` 返回完整子部门名称 `deptName`（仍按登录用户数据范围过滤且仅返回最小字段）；新增前端统一格式化函数 `formatUserName()`（有部门显示「姓名（部门名）」，无部门只显示「姓名」），覆盖凭证归属人/保管人/账号责任人、筛选、批量转移、续期经办人/改派/批量创建、授权与部门负责人选择器。
- **用户管理所属部门显示「—」与子部门回显**：`UserManage.vue` 的 `deptName()` 原本只查顶级部门，现递归查找任意层级部门并回退接口 `dept_name`；`/api/users` 创建、编辑、列表及引用接口对子部门 `dept_id` 的保存与返回全链路核对通过，筛选与编辑回显同步生效。

### Changed

- **统一部门树选择器 `DeptTreeSelect.vue`**：默认展开首个顶级（或已选部门所在顶级）、顶级手风琴折叠、点击部门名称选中本级、点击箭头展开下级（`check-strictly` + `expand-on-click-node=false` + `render-after-expand=false`），下拉顶部提示「点击部门名称选择本级，点击箭头展开下级」；复用至凭证归属部门、用户管理所属部门与筛选、部门上级部门、导入导出部门筛选。保留「归属人变更后归属部门自动跟随、可手工修改」逻辑。
- 补充 `qa-p0` 后端子部门链路断言与 `qa-e2e` 前端联动回归；同步版本至 `1.0.0-alpha.07`。

## [1.0.0-alpha.06] - 2026-12-23

### Changed

- **部署版登录页左侧现代化重设计**（`frontend/src/views/Login.vue`）：按顶部品牌区 / 中部主视觉区 / 底部版权区三段式 flex 布局重排，解决内容全部居中堆叠的问题；深海军蓝渐变背景叠加低透明度网格、径向蓝光晕与纯 CSS/SVG 几何圆环斜线；主视觉改为中文胶囊标签 + 两行渐变高亮标题 + 2×2 玻璃能力卡片（统一图标容器、字号与间距）；版本徽章与版权行均读取单一来源版本；补齐 1366×768、1920×1080、125% 缩放及 ≤1024px 响应式适配。右侧登录功能与提示保持不变，不引入外部图片/字体/CDN。

### Fixed

- **个人中心「最近登录」显示「—」**：根因是 `backend/src/modules/auth/service.js` 的 `getMe()` 未返回 `lastLoginAt` 字段（登录成功时 `users.last_login_at` 已写 UTC 时间戳，前端 `session` 与 `AppLayout` 已按 `lastLoginAt` + Asia/Shanghai 格式化绑定）。现由登录响应与 `/api/auth/me` 统一返回 `lastLoginAt`，登录、刷新、首次初始化管理员改密重登后均可正常显示 `YYYY-MM-DD HH:mm`；`auth-flow` 与前端联调 E2E 补充对应断言。

## [1.0.0-alpha.05] - 2026-12-23

### Fixed

- **CI 浏览器 E2E job 全部通过却被超时取消（仓库首页红叉）**：根因是 Linux 上前端通过
  `npm run dev` 启动，`npm → sh → vite` 孙进程在 `stopAll()` 只杀 `npm` 后仍存活，
  并继承 stdout/stderr 管道，导致 GitHub Actions 一直等待管道关闭直至 25 分钟超时
  （日志末尾 `Error: The operation was canceled.`）。
  - `run-all.mjs` 改为直接启动 `node_modules/vite/bin/vite.js`（去掉 npm/sh 中间层）；
  - Linux 下 `spawn` 使用 `detached: true` 建立独立进程组，`stopAll()` 整组 SIGTERM/SIGKILL
    并主动销毁管道；Windows 沿用 `taskkill /T /F`；
  - `main()` 结束时显式 `process.exit()`，杜绝残留句柄挂起。

## [1.0.0-alpha.04] - 2026-12-22

### Fixed

- **CI 浏览器 E2E job 仍失败（CHROME_PATH 未传递）**：`>> $GITHUB_ENV` 只对后续 step 生效，
  导致同一 step 内 `npm run test:e2e:all` 读不到 `CHROME_PATH` 而回退到 Windows 默认路径。
  改为在本 step 内 `export CHROME_PATH`，并优先用 `npx playwright install chromium --with-deps`
  安装的浏览器；E2E 脚本增加浏览器路径存在性校验，缺失时给出明确提示。
- **P0-2 前端生产构建失败**：`vite.config.js` 把 `publicDir:false` 写在 `build` 下，
  Vite 6.x 不识别（应读 `build.copyPublicDir`），受限文件系统上内置 copyDir 触发 EPERM。
  改为 `build.copyPublicDir:false`，保留顶层 `publicDir` 以支持 `/logo.png` 解析。
- **P1-3 恢复脚本 EPERM 与数据丢失窗口**：新增公共工具 `src/utils/fs-robust.js`
  （`copyFileRobust`/`copyDirRobust`），`restore.js` 与 `migrate.js` 统一复用；
  恢复时先把快照复制为 staged 文件并校验可读，再原子替换原库，失败回滚，避免"原库已移走、新库未写入"。
- **P2-5 内网 HTTP 仍下发 HSTS**：`app.js` 按 `config.cookieSecure` 控制 helmet hsts，
  `CERTIMAX_COOKIE_SECURE=0` 时关闭 HSTS（已验证响应头消失）。
- **P2-6 README CI 徽章**：`certimax/certimax` → `scifmat/certimax`。

### Added

- README 增加「Ubuntu 生产部署清单（systemd）」：创建 `certimax` 用户、复制 `.env`、
  目录授权、`systemctl` 启停与健康检查的完整命令序列。

## [1.0.0-alpha.03] - 2026-12-22

### Fixed

- **CI 浏览器 E2E job 失败红叉**：8 个 E2E 测试文件此前硬编码本机绝对路径
  `file:///E:/xiangmu/certimax/prototype/node_modules/playwright-core/index.mjs`，
  Linux runner 上导入失败。现改为从 `playwright-core` 包导入（已加入 backend devDependencies），
  并将 `CHROME_PATH` 改为环境变量可覆盖（本机 Chrome / CI Chromium）。
- CI e2e job 改用新增的 `npm run test:e2e:all`（`--phase=e2e`，仅 8 个浏览器场景），
  不再跑全量 `test:all` 重复后端测试；job 保持 `continue-on-error`，不影响主 CI 结果。
- **阶段 5 E2E 偶发点击超时**：日期选择器弹层偶发遮挡"确认完成"按钮，改为先失焦关闭弹层再点击，消除 flaky。

### Changed

- `run-all.mjs` 新增 `--phase=e2e`（跳过交付库校验，供 CI 独立 job 使用）；`package.json` 新增 `test:e2e:all`。

## [1.0.0-alpha.02] - 2026-12-22

### Fixed

- **P1-01 部署模板路径**：`certimax.service` / `nginx.conf` / `crontab.example` 中的
  `/opt/certimax/app/...` 统一为 `/opt/certimax/backend` 与 `/opt/certimax/frontend/dist`，
  与仓库实际布局一致；README 补充目录约定。
- **P1-02 systemd 启动绕过 ABI 探测**：`ExecStart` 改为 `node scripts/dev.js --no-watch`，
  保留 `better-sqlite3` 原生模块 ABI 自动切换；dev.js 增加 SIGTERM/SIGINT 转发，
  保证 systemd 停止时服务进程优雅退出。
- **P2-01 托管模式文档不一致**：明确推荐 Express 同源托管 `dist/`（无需 Nginx）为默认形态，
  Nginx 模板改为纯反向代理（静态资源仍由 Express 托管），避免重复托管；README 与 backend README 同步。
- **P2-02 Cookie Secure 陷阱**：`.env.example` 补充醒目注释并将 `CERTIMAX_COOKIE_SECURE=0`
  作为内网 HTTP 可直接复制的示例，说明公网 HTTPS 应保持 1。
- **P3-01 受限文件系统兼容**：迁移前数据库备份与 `vite build` 复制 `public/` 时，
  `copyFileSync` 抛 `EPERM/ENOSYS/EOPNOTSUPP` 自动降级为 `readFileSync + writeFileSync`，
  兼容只读挂载/沙箱/网络文件系统。

### Changed

- `scripts/version.mjs --sync` 现同时同步 `package-lock.json` 的根版本与 `packages[""].version`，
  避免发版后锁文件版本不一致。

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
