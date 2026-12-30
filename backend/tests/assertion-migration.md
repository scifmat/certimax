# 测试分层迁移映射（E2E → API 集成）

本轮仅迁移**纯接口 / 权限 / 404 / 403 / 落库**断言到 `tests/integration/layered-api-assertions.test.mjs`；
UI 呈现、交互、布局、水印预览与打包、同标签切换等断言仍留在原 E2E 脚本。每条迁移断言在 API 层以原断言名 1:1 重建，总断言数只增不减。

| # | 原 E2E 断言 | 原 E2E 文件 | 新归属文件 |
|---:|---|---|---|
| 1 | P3-04 E2E 公共健康 status=up 且无主机详情 | alpha13-e2e.test.mjs | layered-api-assertions.test.mjs |
| 2 | P3-04 E2E 详细健康未登录 401 | alpha13-e2e.test.mjs | layered-api-assertions.test.mjs |
| 3 | P3-04 E2E 管理员可查看详细健康 | alpha13-e2e.test.mjs | layered-api-assertions.test.mjs |
| 4 | P3-01 非法规则未写入后端 | alpha13-e2e.test.mjs | layered-api-assertions.test.mjs |
| 5 | P3-02 越界配置保存被阻止 | alpha13-e2e.test.mjs | layered-api-assertions.test.mjs |
| 6 | 准备 E2E 凭证 | alpha13-e2e.test.mjs | layered-api-assertions.test.mjs |
| 7 | P2-04 归档原因写入审计 | alpha13-e2e.test.mjs | layered-api-assertions.test.mjs |
| 8 | P1-01 任务状态保持进行中 | alpha13-e2e.test.mjs | layered-api-assertions.test.mjs |
| 9 | P1-02 原任务不丢失且任务数不增 | alpha13-e2e.test.mjs | layered-api-assertions.test.mjs |
| 10 | P3-01 普通员工可读公开配置、管理配置仍 403 | alpha14-e2e.test.mjs | layered-api-assertions.test.mjs |
| 11 | API 创建四类凭证成功 | alpha17-e2e.test.mjs | layered-api-assertions.test.mjs |
| 12 | API 新建费用 CA 与 IP 权利证书成功 | alpha18-e2e.test.mjs | layered-api-assertions.test.mjs |
| 13 | 导出接口返回 Excel 且口径正常 | alpha18-e2e.test.mjs | layered-api-assertions.test.mjs |
| 14 | 准备多个顶级与多级子部门 | alpha22-e2e.test.mjs | layered-api-assertions.test.mjs |
| 15 | 准备图片/两页 PDF/过期附件 | alpha22-e2e.test.mjs | layered-api-assertions.test.mjs |
| 16 | 生成状态 COMPLETED 且输出包存在 | alpha22-e2e.test.mjs | layered-api-assertions.test.mjs |
| 17 | 准备测试凭证（2 条） | alpha24-e2e.test.mjs | layered-api-assertions.test.mjs |
| 18 | 导出文件可定位目标行 | alpha24-e2e.test.mjs | layered-api-assertions.test.mjs |
| 19 | 校验阶段不写库 | alpha24-e2e.test.mjs | layered-api-assertions.test.mjs |
| 20 | 确认导入只新增 1 条并展示统计 | alpha24-e2e.test.mjs | layered-api-assertions.test.mjs |
| 21 | 合法新文件确认导入成功 | alpha24-e2e.test.mjs | layered-api-assertions.test.mjs |
| 22 | 确认集合按凭证 ID 落库 | alpha25-e2e.test.mjs | layered-api-assertions.test.mjs |
| 23 | R2-13 逾期测试凭证创建成功 | r2-e2e.test.mjs | layered-api-assertions.test.mjs |
| 24 | R2-13 今日到期任务创建成功 | r2-e2e.test.mjs | layered-api-assertions.test.mjs |
| 25 | R2-01 批量归档 E2E 生效 | r2-e2e.test.mjs | layered-api-assertions.test.mjs |
| 26 | 超管 /me canViewSecret=true | ui-auth-e2e.test.mjs | layered-api-assertions.test.mjs |
| 27 | 准备平台账号凭证 | ui-auth-e2e.test.mjs | layered-api-assertions.test.mjs |
| 28 | 超管查看明文写审计 | ui-auth-e2e.test.mjs | layered-api-assertions.test.mjs |
| 29 | 授权仅写入 secret:view | ui-auth-e2e.test.mjs | layered-api-assertions.test.mjs |
| 30 | 接口拒绝把 secret:grant 分配给证书管理员 | ui-auth-e2e.test.mjs | layered-api-assertions.test.mjs |
| 31 | 模板下载成功 | phase5-e2e.test.mjs | layered-api-assertions.test.mjs |
| 32 | 导出接口返回 Excel | phase5-e2e.test.mjs | layered-api-assertions.test.mjs |
| 33 | 审计含导入/导出/续期动作 | phase5-e2e.test.mjs | layered-api-assertions.test.mjs |

> 说明：表中「准备…」类断言原为 E2E 中通过 API 验证测试数据准备成功的纯接口断言；迁移时仅移除 E2E 的 `ck(...)` 行，保留数据准备调用，不影响后续 UI 步骤。
