// 权限码、角色种子、枚举与默认值。与前端 frontend/src/utils/constants.js 保持同源。

export const ALL_PERMISSION_CODES = [
  'dashboard:view',
  'credential:view', 'credential:create', 'credential:edit', 'credential:archive',
  'credential:batch', 'credential:transfer', 'credential:import', 'credential:export',
  'file:upload', 'file:download', 'file:delete',
  'secret:manage', 'secret:view',
  'renewal:view', 'renewal:create', 'renewal:handle', 'renewal:verify',
  'notification:view',
  'user:manage', 'dept:manage', 'role:manage', 'alert:manage', 'secret:grant',
  'audit:view', 'backup:manage', 'config:manage'
]

// 系统管理权限仅 SYS_ADMIN 角色可持有/行使，不得分配给其他角色
export const SYSTEM_PERMISSION_CODES = [
  'user:manage', 'dept:manage', 'role:manage', 'alert:manage',
  'secret:grant', 'audit:view', 'backup:manage', 'config:manage'
]

// 系统管理员拥有除 secret:view 外的全部权限（超管默认可查看明文由 canViewSecret 判定）
const sysPerms = ALL_PERMISSION_CODES.filter((c) => c !== 'secret:view')
const certPerms = [
  'dashboard:view', 'credential:view', 'credential:create', 'credential:edit',
  'credential:archive', 'credential:batch', 'credential:transfer', 'credential:import',
  'credential:export', 'file:upload', 'file:download', 'file:delete', 'secret:manage',
  'renewal:view', 'renewal:create', 'renewal:handle', 'renewal:verify', 'notification:view'
]
const mgrPerms = [
  'dashboard:view', 'credential:view', 'credential:export', 'file:download',
  'renewal:view', 'renewal:create', 'renewal:handle', 'renewal:verify', 'notification:view'
]
const empPerms = [
  'dashboard:view', 'credential:view', 'file:upload', 'file:download',
  'renewal:view', 'renewal:create', 'renewal:handle', 'notification:view'
]

export const BUILTIN_ROLES = [
  { code: 'SYS_ADMIN', name: '系统管理员', description: '用户、部门、角色权限、预警规则、敏感信息授权、审计日志、备份、系统配置', data_scope: 'ALL', is_builtin: 1, is_locked: 1, permissions: sysPerms },
  { code: 'CERT_ADMIN', name: '证书管理员', description: '凭证全生命周期维护、敏感信息录入、续期任务经办与验证、导入导出', data_scope: 'ALL', is_builtin: 1, is_locked: 0, permissions: certPerms },
  { code: 'DEPT_MANAGER', name: '部门负责人', description: '查看本部门及下级部门凭证与任务、确认续期完成、导出本部门报表', data_scope: 'DEPT_TREE', is_builtin: 1, is_locked: 0, permissions: mgrPerms },
  { code: 'EMPLOYEE', name: '普通员工', description: '查看本人相关凭证、上传扫描件、发起续期申请、办理指派给自己的续期任务', data_scope: 'SELF', is_builtin: 1, is_locked: 0, permissions: empPerms }
]

export const DATA_SCOPES = { ALL: '全部数据', DEPT_TREE: '本部门及下级部门', SELF: '仅本人' }

// 默认预警规则（需求 5.6）：提醒60/关注30/警告14/紧急7/已过期0
export const DEFAULT_ALERT_RULES = [
  { level: 'REMIND', days_before: 60, repeat_interval_days: 0, enabled: 1, sort_order: 1 },
  { level: 'ATTENTION', days_before: 30, repeat_interval_days: 7, enabled: 1, sort_order: 2 },
  { level: 'WARNING', days_before: 14, repeat_interval_days: 3, enabled: 1, sort_order: 3 },
  { level: 'URGENT', days_before: 7, repeat_interval_days: 1, enabled: 1, sort_order: 4 },
  { level: 'EXPIRED', days_before: 0, repeat_interval_days: 1, enabled: 1, sort_order: 5 }
]
// 预警通知对象：各级默认通知全部相关角色
export const DEFAULT_NOTIFY_ROLES = ['OWNER', 'CUSTODIAN', 'ACCOUNT_OWNER', 'DEPT_MANAGER', 'CERT_ADMIN']

// 默认系统配置（运行参数以此为准，环境变量只决定初始化默认值）
// description 为用途说明（与页面 label 不重复，R2-20）
export const DEFAULT_CONFIGS = [
  { config_key: 'siteName', config_value: '企业凭证台账管理系统', value_type: 'string', description: '显示在登录页与页面标题' },
  { config_key: 'sessionTtlHours', config_value: '8', value_type: 'number', description: '登录后会话的最长有效时长' },
  { config_key: 'sessionIdleMinutes', config_value: '30', value_type: 'number', description: '无操作达到该时长自动退出' },
  { config_key: 'loginMaxFailures', config_value: '5', value_type: 'number', description: '连续输错密码达到该次数后锁定账号' },
  { config_key: 'loginLockMinutes', config_value: '15', value_type: 'number', description: '账号锁定时长，超时后自动解锁' },
  { config_key: 'uploadMaxSizeMb', config_value: '20', value_type: 'number', description: '单个附件允许上传的最大体积' },
  { config_key: 'allowedFileTypes', config_value: 'pdf,jpg,png', value_type: 'array', description: '允许上传的附件格式白名单' },
  { config_key: 'filesPerCredential', config_value: '20', value_type: 'number', description: '单条凭证可挂载的附件数量上限' },
  { config_key: 'alertJobTime', config_value: '08:00', value_type: 'string', description: '每天自动计算到期预警的时间' },
  { config_key: 'reviewDaysBefore', config_value: '30', value_type: 'number', description: '复核日期提前多少天开始提醒' },
  { config_key: 'notificationReadRetentionDays', config_value: '180', value_type: 'number', description: '已读通知保留多少天后自动清理' },
  { config_key: 'backupKeepCount', config_value: '30', value_type: 'number', description: '自动保留的最近备份份数' }
]

// 审计操作类型中文（与需求附录一致）
export const AUDIT_ACTIONS = {
  LOGIN: '登录成功', LOGIN_FAIL: '登录失败', LOGIN_LOCK: '登录锁定', LOGOUT: '退出登录',
  PASSWORD_CHANGE: '修改密码', USER_RESET_PWD: '重置密码', USER_CREATE: '创建用户',
  USER_UPDATE: '编辑用户', USER_DISABLE: '禁用用户', USER_ENABLE: '启用用户',
  USER_SET_SUPER: '设置超级管理员', DEPT_CREATE: '新增部门', DEPT_UPDATE: '编辑部门',
  DEPT_DELETE: '删除部门', ROLE_CREATE: '新建角色', ROLE_UPDATE: '编辑角色',
  ROLE_DELETE: '删除角色', DEMO_RESET: '重置演示数据', EXPORT: '导出',
  SECRET_VIEW: '查看敏感信息', SECRET_CREATE: '录入敏感信息', SECRET_UPDATE: '更新敏感信息',
  SECRET_DELETE: '删除敏感信息', SECRET_GRANT: '敏感信息授权变更',
  FILE_UPLOAD: '上传附件', FILE_DELETE: '删除附件',
  ALERT_JOB_RUN: '执行预警计算', ALERT_RULE_UPDATE: '预警规则变更',
  CRED_SILENCE_SET: '设置静默', CRED_SILENCE_CLEAR: '取消静默',
  CRED_CREATE: '新建凭证', CRED_UPDATE: '编辑凭证', CRED_ARCHIVE: '归档凭证',
  CRED_RESTORE: '恢复凭证', CRED_BATCH: '批量操作凭证',
  INIT_ADMIN: '初始化管理员', MIGRATE: '数据库迁移', FORBIDDEN: '越权尝试',
  CONFIG: '系统配置变更', CONFIG_UPDATE: '系统配置变更',
  BACKUP_CREATE: '创建备份', BACKUP_DELETE: '删除备份',
  BACKUP_VERIFY: '校验备份', BACKUP_DOWNLOAD: '下载备份', BACKUP_RESTORE: '从备份恢复',
  BACKUP_CLEANUP: '清理旧备份', HEALTH_CHECK: '健康检查',
  ALERT_RULE: '预警规则变更', ALERT_JOB: '执行预警计算',
  IMPORT: '导入', EXPORT: '导出',
  SECRET_GRANT: '敏感信息授权', SECRET_REVOKE: '取消敏感信息授权',
  SECRET_SAVE: '录入/更新敏感信息', SECRET_CREATE: '录入敏感信息', SECRET_UPDATE: '更新敏感信息',
  USER_LEFT: '离职标记', USER_SYNC_DEPT: '同步名下凭证部门',
  CRED_TRANSFER: '转移归属', CRED_SILENCE: '静默设置',
  DEPT_SAVE: '部门变更', ROLE_SAVE: '角色权限变更',
  TASK_CREATE: '创建续期任务', TASK_BATCH_CREATE: '批量创建续期任务',
  TASK_START: '接单', TASK_DECLARE: '申报续期结果', TASK_SUBMIT: '提交待验证',
  TASK_COMPLETE: '验证完成', TASK_REJECT: '退回', TASK_CANCEL: '取消', TASK_REASSIGN: '改派',
  TASK_FILE_UPLOAD: '上传证据', TASK_FILE_DELETE: '删除证据',
  CERT_EXPORT_CREATE: '新建证照导出项目', CERT_EXPORT_DRAFT_SAVE: '保存证照导出草稿',
  CERT_EXPORT_PREVIEW: '预览证照水印', CERT_EXPORT_GENERATE: '生成证照导出包',
  CERT_EXPORT_REGENERATE: '重新生成证照导出包', CERT_EXPORT_DOWNLOAD: '下载证照导出包',
  CERT_EXPORT_DELETE: '删除证照导出项目'
}

export const AUDIT_TARGETS = {
  USER: '用户', DEPT: '部门', DEPARTMENT: '部门', ROLE: '角色', CREDENTIAL: '凭证',
  FILE: '附件', SECRET: '敏感信息', BACKUP: '备份',
  SYSTEM: '系统', TASK: '续期任务', CONFIG: '配置'
}
