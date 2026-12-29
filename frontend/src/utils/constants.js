// 业务枚举、权限码与字段定义。
// 口径与《CertiMax 需求规格说明书（正式版）》第 4、12 章一致。

// ---------- 分类体系（4.2 / 12.3） ----------
// 仅移除 A./B./C./D. 显示前缀，枚举 code 全部保持兼容
export const CATEGORIES = [
  { value: 'QUALIFICATION', label: '资质证照', short: '资质证照' },
  { value: 'PERSONAL', label: '员工个人证书', short: '员工个人证书' },
  { value: 'CA', label: 'CA 数字证书', short: 'CA 数字证书' },
  { value: 'PLATFORM', label: '平台账号凭据', short: '平台账号凭据' },
  { value: 'INTELLECTUAL_PROPERTY', label: '知识产权与授权许可', short: '知识产权与授权许可' }
]

// 前端下拉统一使用 { value, label } 对象数组；后端 SUBCATEGORIES 仍为 code 字符串数组。
// 各视图（筛选、批量编辑、新建抽屉）与 rules.js 均按此结构消费，勿改回字符串数组。
export const SUBCATEGORIES = {
  QUALIFICATION: [
    { value: 'BIZ_QUALIFICATION', label: '经营资质' },
    { value: 'SYSTEM_CERT', label: '体系与合规认证' },
    { value: 'PRODUCT_LICENSE', label: '产品 / 业务许可' }
  ],
  PERSONAL: [
    { value: 'EDUCATION', label: '学历学位' },
    { value: 'PROFESSIONAL', label: '职称 / 执业资格' },
    { value: 'SKILL', label: '岗位 / 技能证书' }
  ],
  CA: [
    { value: 'ORG_CA', label: '机构 / 企业 CA' },
    { value: 'SSL_TLS', label: 'SSL/TLS 服务器证书' },
    { value: 'DEVICE_CA', label: '设备 / 系统证书' },
    { value: 'PERSONAL_CA', label: '个人 CA 证书' }
  ],
  // THIRD_PARTY 软废弃：新表单/筛选不展示，历史记录仍按原 code 与原中文名显示
  PLATFORM: [
    { value: 'GOV_PLATFORM', label: '政务 / 监管平台' },
    { value: 'BIZ_CLOUD', label: '业务 / 云平台' },
    { value: 'DEV_ACCOUNT', label: '代码 / 开发者账号' }
  ],
  INTELLECTUAL_PROPERTY: [
    { value: 'IP_RIGHT', label: '权利证书' },
    { value: 'LICENSE_GRANT', label: '授权许可' }
  ]
}

export const CATEGORY_LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.value, c.short]))
export const SUBCATEGORY_LABEL = Object.fromEntries(
  Object.values(SUBCATEGORIES).flat().map((s) => [s.value, s.label])
)
// 历史兼容：不批量修改历史数据，旧二级仍可读
export const LEGACY_SUBCATEGORY_LABEL = { THIRD_PARTY: '第三方服务账号' }
export const fullSubcategoryLabel = (code) => SUBCATEGORY_LABEL[code] || LEGACY_SUBCATEGORY_LABEL[code] || code || '—'

// ---------- 状态枚举（6.1 / 6.2 / 12.3） ----------
export const DISPLAY_STATUS = {
  NORMAL: '正常',
  EXPIRING: '即将到期',
  RENEWING: '续期中',
  EXPIRED: '已过期',
  ARCHIVED: '已归档'
}

export const TASK_STATUS = {
  PENDING: '待处理',
  IN_PROGRESS: '进行中',
  PENDING_VERIFY: '待验证',
  COMPLETED: '已完成',
  CANCELLED: '已取消'
}

export const OPEN_TASK_STATUSES = ['PENDING', 'IN_PROGRESS', 'PENDING_VERIFY']

export const TRIGGER_TYPES = {
  MANUAL: '手动发起',
  ALERT: '预警触发',
  REVIEW: '定期复核触发'
}

export const LEVELS = {
  REMIND: '提醒',
  ATTENTION: '关注',
  WARNING: '警告',
  URGENT: '紧急',
  EXPIRED: '已过期',
  INFO: '信息'
}

// 严重程度从低到高
export const LEVEL_SEVERITY = ['REMIND', 'ATTENTION', 'WARNING', 'URGENT', 'EXPIRED']

export const NOTIF_TYPES = {
  EXPIRY: '到期预警',
  REVIEW: '复核提醒',
  RENEWAL: '续期任务',
  SYSTEM: '系统消息'
}

export const LINK_TYPES = {
  CREDENTIAL: '凭证详情',
  TASK: '续期任务详情',
  NONE: '无跳转'
}

// R2-15：键名与后端 secret_type（小写）一致，避免回退显示原始字段名
export const SECRET_TYPES = {
  platform_password: '平台账号密码',
  ca_pin: 'CA PIN / Key 口令',
  other: '其他',
  // 兼容历史大写枚举码（审计详情等场景）
  PLATFORM_PASSWORD: '平台账号密码',
  CA_PIN: 'CA PIN / Key 口令',
  OTHER: '其他'
}

export const DATA_SCOPES = {
  ALL: '全部数据',
  DEPT_TREE: '本部门及下级部门',
  SELF: '仅本人'
}

export const USER_STATUS = { ENABLED: '启用', DISABLED: '禁用' }
export const EMPLOYMENT_STATUS = { ACTIVE: '在职', LEFT: '离职' }

// 预警通知对象角色（5.6.2）
export const NOTIFY_ROLES = [
  { value: 'OWNER', label: '归属人' },
  { value: 'CUSTODIAN', label: '保管人' },
  { value: 'ACCOUNT_OWNER', label: '账号责任人' },
  { value: 'DEPT_MANAGER', label: '部门负责人' },
  { value: 'CERT_ADMIN', label: '证书管理员' },
  { value: 'SYS_ADMIN', label: '系统管理员' }
]

// ---------- 字段类枚举（12.3） ----------
export const ACCOUNT_TYPES = ['主账号', '子账号', '管理员', '只读', 'API 账号']
export const PERMISSION_LEVELS = ['高', '中', '低']
export const EDUCATION_LEVELS = ['高中', '大专', '本科', '硕士', '博士', '其他']
export const CE_STATUS = ['未开始', '进行中', '已完成', '不适用']
export const CURRENCIES = ['CNY', 'USD', 'EUR', '其他']
export const KEY_CUSTODY = ['自管', '第三方托管', '无私钥']
export const IP_RIGHT_TYPES = ['商标', '专利', '软件著作权', '作品著作权', '其他']
export const LICENSE_TYPES = ['品牌授权', '技术授权', '渠道授权', '特许经营', '软件许可', '其他']
export const IP_TYPES = [...new Set([...IP_RIGHT_TYPES, ...LICENSE_TYPES])]

// ---------- 权限码（3.3.2 / 12.4） ----------
export const PERMISSION_GROUPS = [
  { menu: '工作台', items: [{ code: 'dashboard:view', label: '查看仪表盘' }] },
  {
    menu: '凭证台账',
    items: [
      { code: 'credential:view', label: '列表、详情、变更历史' },
      { code: 'credential:create', label: '新建凭证' },
      { code: 'credential:edit', label: '编辑凭证、设置静默' },
      { code: 'credential:archive', label: '归档、恢复' },
      { code: 'credential:batch', label: '批量修改分类 / 部门 / 标签' },
      { code: 'credential:transfer', label: '批量转移归属人 / 保管人 / 账号责任人' }
    ]
  },
  {
    menu: '导入导出',
    items: [
      { code: 'credential:import', label: '模板导入' },
      { code: 'credential:export', label: '导出' }
    ]
  },
  {
    menu: '附件',
    items: [
      { code: 'file:upload', label: '上传附件与证据' },
      { code: 'file:download', label: '预览、下载附件' },
      { code: 'file:delete', label: '删除附件（软删除）' }
    ]
  },
  {
    menu: '敏感信息',
    items: [
      { code: 'secret:manage', label: '录入 / 更新 / 删除敏感信息' },
      { code: 'secret:view', label: '查看明文（在"敏感信息授权"中单独授权）', special: true }
    ]
  },
  {
    menu: '续期任务',
    items: [
      { code: 'renewal:view', label: '查看任务' },
      { code: 'renewal:create', label: '创建任务' },
      { code: 'renewal:handle', label: '接单、提交待验证、上传证据' },
      { code: 'renewal:verify', label: '验证通过、退回、取消' }
    ]
  },
  { menu: '通知中心', items: [{ code: 'notification:view', label: '查看本人通知、标记已读' }] },
  {
    menu: '系统管理',
    items: [
      { code: 'user:manage', label: '系统用户管理' },
      { code: 'dept:manage', label: '部门信息配置' },
      { code: 'role:manage', label: '角色权限配置' },
      { code: 'alert:manage', label: '预警规则配置、立即执行计算' },
      { code: 'secret:grant', label: '敏感信息查看授权管理（仅系统管理员）' },
      { code: 'audit:view', label: '审计日志查看与导出' },
      { code: 'backup:manage', label: '数据备份管理' },
      { code: 'config:manage', label: '系统基础配置' }
    ]
  }
]

export const ALL_PERMISSION_CODES = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.code))
// 系统管理权限仅 SYS_ADMIN 角色可持有/行使，与后端 config/constants.js 同源
export const SYSTEM_PERMISSION_CODES = [
  'user:manage', 'dept:manage', 'role:manage', 'alert:manage',
  'secret:grant', 'audit:view', 'backup:manage', 'config:manage'
]
export const PERMISSION_LABEL = Object.fromEntries(
  PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => [i.code, i.label]))
)

// ---------- 审计动作（5.11.2） ----------
// 与后端 config/constants.js 的 AUDIT_ACTIONS 保持同源，覆盖全部实际写入的审计动作
export const AUDIT_ACTIONS = {
  LOGIN: '登录成功',
  LOGIN_SUCCESS: '登录成功',
  LOGIN_FAIL: '登录失败',
  LOGIN_LOCK: '登录锁定',
  LOGOUT: '退出登录',
  PASSWORD_CHANGE: '修改本人密码',
  INIT_ADMIN: '初始化管理员',
  FORBIDDEN: '越权尝试',
  USER_CREATE: '创建用户',
  USER_UPDATE: '编辑用户',
  USER_DISABLE: '禁用用户',
  USER_ENABLE: '启用用户',
  USER_LEFT: '离职标记',
  USER_RESET_PWD: '重置密码',
  USER_SET_SUPER: '超级管理员标记变更',
  USER_SYNC_DEPT: '同步名下凭证部门',
  DEPT_CREATE: '新增部门',
  DEPT_UPDATE: '编辑部门',
  DEPT_DELETE: '删除部门',
  DEPT_SAVE: '部门变更',
  ROLE_CREATE: '新建角色',
  ROLE_UPDATE: '编辑角色',
  ROLE_DELETE: '删除角色',
  ROLE_SAVE: '角色权限变更',
  SECRET_GRANT: '敏感信息授权',
  SECRET_REVOKE: '取消敏感信息授权',
  SECRET_VIEW: '查看敏感信息',
  SECRET_CREATE: '录入敏感信息',
  SECRET_UPDATE: '更新敏感信息',
  SECRET_SAVE: '录入/更新敏感信息',
  SECRET_DELETE: '删除敏感信息',
  CRED_CREATE: '新建凭证',
  CRED_UPDATE: '编辑凭证',
  CRED_ARCHIVE: '归档凭证',
  CRED_RESTORE: '恢复凭证',
  CRED_BATCH: '批量操作',
  CRED_TRANSFER: '转移归属',
  CRED_SILENCE: '静默设置',
  CRED_SILENCE_SET: '设置静默',
  CRED_SILENCE_CLEAR: '取消静默',
  FILE_UPLOAD: '上传附件',
  FILE_DELETE: '删除附件',
  TASK_CREATE: '创建续期任务',
  TASK_BATCH_CREATE: '批量创建续期任务',
  TASK_START: '接单',
  TASK_DECLARE: '申报续期结果',
  TASK_SUBMIT: '提交待验证',
  TASK_COMPLETE: '验证完成',
  TASK_REJECT: '退回',
  TASK_CANCEL: '取消',
  TASK_REASSIGN: '改派',
  TASK_FILE_UPLOAD: '上传证据',
  TASK_FILE_DELETE: '删除证据',
  IMPORT: '导入',
  EXPORT: '导出',
  ALERT_RULE: '预警规则变更',
  ALERT_RULE_UPDATE: '预警规则变更',
  ALERT_JOB: '执行预警计算',
  ALERT_JOB_RUN: '执行预警计算',
  CONFIG: '系统配置变更',
  CONFIG_UPDATE: '系统配置变更',
  BACKUP_CREATE: '创建备份',
  BACKUP_DELETE: '删除备份',
  BACKUP_VERIFY: '校验备份',
  BACKUP_DOWNLOAD: '下载备份',
  BACKUP_RESTORE: '备份恢复',
  BACKUP_CLEANUP: '清理旧备份',
  CERT_EXPORT_CREATE: '新建证照导出项目', CERT_EXPORT_DRAFT_SAVE: '保存证照导出草稿',
  CERT_EXPORT_PREVIEW: '预览证照水印', CERT_EXPORT_GENERATE: '生成证照导出包',
  CERT_EXPORT_REGENERATE: '重新生成证照导出包', CERT_EXPORT_DOWNLOAD: '下载证照导出包',
  CERT_EXPORT_DELETE: '删除证照导出项目'
}

export const AUDIT_TARGETS = {
  USER: '用户',
  DEPT: '部门',
  DEPARTMENT: '部门',
  ROLE: '角色',
  CREDENTIAL: '凭证',
  FILE: '附件',
  TASK: '续期任务',
  SECRET: '敏感信息',
  CONFIG: '配置',
  BACKUP: '备份',
  SYSTEM: '系统'
}

// ---------- 字段定义（4.3 / 4.4 / 4.5） ----------
// type: text | textarea | number | date | select | switch | user
export const COMMON_FIELDS = [
  { key: 'name', label: '凭证名称', type: 'text', required: true },
  { key: 'category', label: '一级分类', type: 'select', required: true },
  { key: 'subcategory', label: '二级分类', type: 'select', required: true },
  { key: 'ownerUserId', label: '归属人', type: 'user', required: true },
  { key: 'ownerDeptId', label: '归属部门', type: 'dept', required: true },
  { key: 'custodianUserId', label: '保管人', type: 'user' },
  { key: 'effectiveDate', label: '生效日期', type: 'date' },
  { key: 'isLongTerm', label: '长期有效', type: 'switch' },
  { key: 'expiryDate', label: '到期日期', type: 'date' },
  { key: 'reviewDate', label: '复核 / 年检日期', type: 'date' },
  { key: 'issuingAuthority', label: '签发机构 / 平台方', type: 'text' },
  { key: 'tags', label: '标签', type: 'tags' },
  { key: 'notes', label: '备注', type: 'textarea' }
]

export const EXTENSION_FIELDS = {
  QUALIFICATION: [
    { key: 'certificateNumber', label: '证照编号 / 统一社会信用代码', type: 'text' },
    { key: 'scope', label: '经营范围 / 许可范围', type: 'textarea' },
    { key: 'originalLocation', label: '原件存放位置', type: 'text' }
  ],
  PERSONAL: [
    { key: 'certificateNumber', label: '证书编号', type: 'text' },
    { key: 'holderName', label: '持证人姓名', type: 'text', required: true },
    { key: 'majorOrSpecialty', label: '专业 / 工种', type: 'text' },
    { key: 'educationLevel', label: '学历层次', type: 'select', options: EDUCATION_LEVELS, requiredWhen: { subcategory: 'EDUCATION' } },
    { key: 'continuingEducationRequired', label: '需要继续教育', type: 'switch' },
    { key: 'continuingEducationStatus', label: '继续教育状态', type: 'select', options: CE_STATUS }
  ],
  CA: [
    { key: 'caBrand', label: 'CA 品牌 / 签发机构', type: 'text', required: true },
    { key: 'certificateSerial', label: '证书序列号', type: 'text', required: true },
    { key: 'fingerprintSha256', label: 'SHA-256 指纹', type: 'text' },
    { key: 'coveredDomains', label: '覆盖域名 / IP / 主体', type: 'textarea', requiredWhen: { subcategory: 'SSL_TLS' } },
    { key: 'purchasePlatform', label: '购买平台', type: 'text', deprecated: true },
    { key: 'cost', label: '费用（元）', type: 'number' },
    { key: 'costCurrency', label: '币种', type: 'select', options: CURRENCIES },
    { key: 'purchaseDate', label: '购买日期', type: 'date' },
    { key: 'renewalDate', label: '上次续期日期', type: 'date' },
    { key: 'autoRenewal', label: '支持自动续期', type: 'switch' },
    { key: 'deploymentLocation', label: '部署位置', type: 'text' },
    { key: 'keyCustody', label: '私钥保管方式', type: 'select', options: KEY_CUSTODY,
      tip: '选择“自管”时，必须填写私钥 / Key 存放位置。历史记录留空视为未声明，不强制回填。' },
    {
      key: 'privateKeyLocation',
      label: '私钥 / Key 存放位置',
      type: 'text',
      requiredWhen: { field: 'keyCustody', value: '自管' },
      tip: '只记录存放位置。系统不提供私钥文件上传，禁止填写或粘贴私钥内容。'
    },
    {
      key: 'pinPasswordHint',
      label: 'PIN / 口令存放位置提示',
      type: 'text',
      tip: '只填写存放位置，不得填写口令明文。'
    }
  ],
  PLATFORM: [
    { key: 'platformName', label: '平台名称', type: 'text', required: true },
    { key: 'accountIdentifier', label: '账号 / 登录名', type: 'text', required: true },
    { key: 'accountType', label: '账号类型', type: 'select', options: ACCOUNT_TYPES, required: true },
    { key: 'loginUrl', label: '登录地址', type: 'text' },
    { key: 'registrationInfo', label: '注册资料摘要', type: 'textarea' },
    { key: 'associatedPhone', label: '绑定手机', type: 'text' },
    { key: 'associatedEmail', label: '绑定邮箱', type: 'text' },
    { key: 'permissionLevel', label: '权限级别', type: 'select', options: PERMISSION_LEVELS, required: true },
    { key: 'mfaEnabled', label: '已开启多因素认证', type: 'switch',
      tip: '非必填；未开启时台账将提示安全风险。' },
    { key: 'lastPasswordChange', label: '上次改密 / 密钥轮换日期', type: 'date' },
    { key: 'accountOwnerUserId', label: '账号责任人', type: 'user', required: true }
  ],
  INTELLECTUAL_PROPERTY: [
    { key: 'ipRegistrationNo', label: '注册/申请/授权编号', type: 'text',
      requiredWhen: { subcategory: 'IP_RIGHT' } },
    { key: 'ipType', label: '知识产权/许可类型', type: 'select',
      optionsFn: 'ipTypeOptions', requiredWhen: { subcategory: 'IP_RIGHT' } },
    { key: 'rightHolder', label: '权利人', type: 'text' },
    { key: 'jurisdiction', label: '国家/地区', type: 'text' },
    { key: 'licensorName', label: '许可方', type: 'text',
      requiredWhen: { subcategory: 'LICENSE_GRANT' } },
    { key: 'licenseScope', label: '授权内容', type: 'textarea',
      requiredWhen: { subcategory: 'LICENSE_GRANT' } },
    { key: 'licenseRegion', label: '授权地域', type: 'text' }
  ]
}

// 分类扩展字段分组（表单与详情共用）；when.subcategory 用于按二级分类收窄展示
export const EXTENSION_GROUPS = {
  QUALIFICATION: [
    { title: '证照信息', keys: ['certificateNumber', 'scope'] },
    { title: '保管信息', keys: ['originalLocation'] }
  ],
  PERSONAL: [
    { title: '证书信息', keys: ['certificateNumber', 'holderName', 'majorOrSpecialty'] },
    { title: '学历信息', when: { subcategory: 'EDUCATION' }, keys: ['educationLevel'] },
    { title: '继续教育', keys: ['continuingEducationRequired', 'continuingEducationStatus'] }
  ],
  CA: [
    { title: '证书信息', keys: ['caBrand', 'certificateSerial', 'fingerprintSha256', 'coveredDomains'] },
    { title: '密钥与口令', keys: ['keyCustody', 'privateKeyLocation', 'pinPasswordHint'] },
    { title: '采购与部署', keys: ['deploymentLocation', 'autoRenewal', 'cost', 'costCurrency', 'purchaseDate', 'renewalDate'] }
  ],
  PLATFORM: [
    { title: '账号信息', keys: ['platformName', 'accountIdentifier', 'accountType', 'accountOwnerUserId', 'loginUrl'] },
    { title: '安全与风险', keys: ['permissionLevel', 'mfaEnabled', 'lastPasswordChange'] },
    { title: '注册与绑定', keys: ['registrationInfo', 'associatedPhone', 'associatedEmail'] }
  ],
  INTELLECTUAL_PROPERTY: [
    { title: '权利/授权信息', keys: ['ipRegistrationNo', 'ipType'] },
    { title: '权利证书', when: { subcategory: 'IP_RIGHT' }, keys: ['rightHolder', 'jurisdiction'] },
    { title: '授权范围', when: { subcategory: 'LICENSE_GRANT' }, keys: ['licensorName', 'licenseScope', 'licenseRegion'] }
  ]
}

const fieldLabelMap = {}
for (const f of COMMON_FIELDS) fieldLabelMap[f.key] = f.label
for (const list of Object.values(EXTENSION_FIELDS)) {
  for (const f of list) fieldLabelMap[f.key] = f.label
}
Object.assign(fieldLabelMap, {
  lifecycle: '生命周期',
  silenceUntil: '静默截止日期',
  silenceReason: '静默原因',
  secret: '敏感信息',
  archiveReason: '归档原因',
  costCents: '费用',
  ownerName: '归属人',
  ownerDeptName: '归属部门',
  custodianName: '保管人',
  accountOwnerName: '账号责任人',
  lastNotifyAt: '最近通知时间',
  createdAt: '创建时间',
  updatedAt: '更新时间',
  changedAt: '变更时间'
})

// 兼容后端 snake_case 字段名（凭证详情/变更历史直接使用接口字段）
const toSnake = (s) => s.replace(/([A-Z])/g, '_$1').toLowerCase()
for (const [k, v] of Object.entries({ ...fieldLabelMap })) {
  const snake = toSnake(k)
  if (!fieldLabelMap[snake]) fieldLabelMap[snake] = v
}

export const FIELD_LABEL = fieldLabelMap

// 变更历史只记录这些关键字段（5.11.1 FR-LOG-02）
export const CHANGE_LOG_FIELDS = [
  'category',
  'subcategory',
  'name',
  'ownerUserId',
  'ownerDeptId',
  'custodianUserId',
  'accountOwnerUserId',
  'expiryDate',
  'isLongTerm',
  'reviewDate',
  'lifecycle',
  'silenceUntil',
  'silenceReason',
  'certificateNumber',
  'scope',
  'originalLocation',
  'holderName',
  'majorOrSpecialty',
  'educationLevel',
  'continuingEducationRequired',
  'continuingEducationStatus',
  'caBrand',
  'certificateSerial',
  'fingerprintSha256',
  'coveredDomains',
  'purchasePlatform',
  'cost',
  'costCurrency',
  'purchaseDate',
  'renewalDate',
  'autoRenewal',
  'deploymentLocation',
  'privateKeyLocation',
  'pinPasswordHint',
  'platformName',
  'accountIdentifier',
  'accountType',
  'loginUrl',
  'registrationInfo',
  'associatedPhone',
  'associatedEmail',
  'permissionLevel',
  'mfaEnabled',
  'lastPasswordChange',
  'keyCustody', 'ipRegistrationNo', 'ipType', 'rightHolder', 'jurisdiction',
  'licensorName', 'licenseScope', 'licenseRegion'
]

// 敏感字段分级（4.6）：L2 导出时掩码，L3 永不导出
export const L2_FIELDS = [
  'accountIdentifier',
  'associatedPhone',
  'associatedEmail',
  'privateKeyLocation',
  'pinPasswordHint',
  'registrationInfo'
]

// ---------- 默认参数（12.5） ----------
export const LIMITS = {
  PAGE_SIZES: [20, 50, 100],
  BATCH_MAX: 500,
  IMPORT_MAX_ROWS: 2000,
  EXPORT_MAX_ROWS: 10000,
  FILES_PER_CREDENTIAL: 20,
  DEFAULT_FILE_MAX_MB: 20,
  SECRET_VIEW_SECONDS: 30,
  SECRET_CONFIRM_FAIL_MAX: 5,
  SECRET_CONFIRM_BLOCK_MINUTES: 30,
  NOTIF_POLL_SECONDS: 60
}

export const ALLOWED_FILE_TYPES = ['pdf', 'jpg', 'png']
export const FILE_ACCEPT = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png'
