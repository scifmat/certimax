// 凭证分类、字段、枚举与中文标签。与前端保持同源（需求第 4 章）。
// 显示名称无 A/B/C/D 前缀；历史枚举 code 与二级中文名全部保留兼容。

export const CATEGORIES = ['QUALIFICATION', 'PERSONAL', 'CA', 'PLATFORM', 'INTELLECTUAL_PROPERTY']
export const CATEGORY_LABEL = {
  QUALIFICATION: '资质证照',
  PERSONAL: '员工个人证书',
  CA: 'CA 数字证书',
  PLATFORM: '平台账号凭据',
  INTELLECTUAL_PROPERTY: '知识产权与授权许可'
}
// 旧版带前缀显示名兼容（导入模板与历史文档）
export const LEGACY_CATEGORY_LABEL = {
  'A. 资质证照': 'QUALIFICATION',
  'B. 员工个人证书': 'PERSONAL',
  'C. CA 数字证书': 'CA',
  'D. 平台账号凭据': 'PLATFORM'
}

export const SUBCATEGORIES = {
  QUALIFICATION: ['BIZ_QUALIFICATION', 'SYSTEM_CERT', 'PRODUCT_LICENSE'],
  PERSONAL: ['EDUCATION', 'PROFESSIONAL', 'SKILL'],
  CA: ['ORG_CA', 'SSL_TLS', 'DEVICE_CA', 'PERSONAL_CA'],
  // THIRD_PARTY 软废弃：保留兼容历史数据与旧导入，新表单/筛选不展示
  PLATFORM: ['GOV_PLATFORM', 'BIZ_CLOUD', 'THIRD_PARTY', 'DEV_ACCOUNT'],
  INTELLECTUAL_PROPERTY: ['IP_RIGHT', 'LICENSE_GRANT']
}
export const DEPRECATED_SUBCATEGORIES = new Set(['THIRD_PARTY'])
// 新表单/筛选展示的二级分类（不含已软废弃的 THIRD_PARTY）
export const ACTIVE_SUBCATEGORIES = Object.fromEntries(
  Object.entries(SUBCATEGORIES).map(([cat, subs]) => [cat, subs.filter((s) => !DEPRECATED_SUBCATEGORIES.has(s))])
)
// 导入旧二级名称/编码映射（不批量改历史数据）
export const SUBCATEGORY_MERGE = { THIRD_PARTY: 'BIZ_CLOUD' }
export const SUBCATEGORY_LABEL = {
  BIZ_QUALIFICATION: '经营资质', SYSTEM_CERT: '体系与合规认证', PRODUCT_LICENSE: '产品 / 业务许可',
  EDUCATION: '学历学位', PROFESSIONAL: '职称 / 执业资格', SKILL: '岗位 / 技能证书',
  ORG_CA: '机构 / 企业 CA', SSL_TLS: 'SSL/TLS 服务器证书', DEVICE_CA: '设备 / 系统证书', PERSONAL_CA: '个人 CA 证书',
  GOV_PLATFORM: '政务 / 监管平台', BIZ_CLOUD: '业务 / 云平台', THIRD_PARTY: '第三方服务账号', DEV_ACCOUNT: '代码 / 开发者账号',
  IP_RIGHT: '权利证书', LICENSE_GRANT: '授权许可'
}
// 历史中文别称（旧模板中体系认证名称）兼容
export const LEGACY_SUBCATEGORY_LABEL = { '体系认证': 'SYSTEM_CERT' }

export const EDUCATION_LEVELS = ['高中', '大专', '本科', '硕士', '博士', '其他']
export const CE_STATUS = ['未开始', '进行中', '已完成', '不适用']
export const CURRENCIES = ['CNY', 'USD', 'EUR', '其他']
export const ACCOUNT_TYPES = ['主账号', '子账号', '管理员', '只读', 'API 账号']
export const PERMISSION_LEVELS = ['高', '中', '低']
export const KEY_CUSTODY = ['自管', '第三方托管', '无私钥']
export const IP_RIGHT_TYPES = ['商标', '专利', '软件著作权', '作品著作权', '其他']
export const LICENSE_TYPES = ['品牌授权', '技术授权', '渠道授权', '特许经营', '软件许可', '其他']
export const IP_TYPES = [...new Set([...IP_RIGHT_TYPES, ...LICENSE_TYPES])]

// 通用字段（数据库列名）
export const COMMON_FIELDS = [
  'name', 'category', 'subcategory', 'owner_user_id', 'owner_dept_id', 'custodian_user_id',
  'effective_date', 'is_long_term', 'expiry_date', 'review_date', 'issuing_authority', 'tags', 'notes'
]

// 分类扩展字段（数据库列名）；purchase_platform 停用例外由 DEPRECATED_FIELDS 标注，列与导入兼容保留
export const EXTENSION_FIELDS = {
  QUALIFICATION: ['certificate_number', 'scope', 'original_location'],
  PERSONAL: ['certificate_number', 'holder_name', 'major_or_specialty', 'education_level',
    'continuing_education_required', 'continuing_education_status'],
  CA: ['ca_brand', 'certificate_serial', 'fingerprint_sha256', 'covered_domains', 'purchase_platform',
    'cost_cents', 'cost_currency', 'purchase_date', 'renewal_date', 'auto_renewal',
    'deployment_location', 'key_custody', 'private_key_location', 'pin_password_hint'],
  PLATFORM: ['platform_name', 'account_identifier', 'account_type', 'login_url', 'registration_info',
    'associated_phone', 'associated_email', 'permission_level', 'mfa_enabled', 'last_password_change',
    'account_owner_user_id'],
  INTELLECTUAL_PROPERTY: ['ip_registration_no', 'ip_type', 'right_holder', 'jurisdiction',
    'licensor_name', 'license_scope', 'license_region']
}

export const ALL_CRED_FIELDS = [...new Set([...COMMON_FIELDS, ...Object.values(EXTENSION_FIELDS).flat()])]
// 已停用但仍保留列与旧模板兼容的字段（表单与新增展示隐藏）
export const DEPRECATED_FIELDS = new Set(['purchase_platform'])

// 变更历史记录的关键字段（与前端 CHANGE_LOG_FIELDS 语义同源）
export const CHANGE_LOG_FIELDS = [
  'category', 'subcategory', 'name', 'owner_user_id', 'owner_dept_id', 'custodian_user_id',
  'account_owner_user_id', 'effective_date', 'is_long_term', 'expiry_date', 'review_date',
  'issuing_authority', 'tags', 'notes', 'lifecycle', 'silence_until', 'silence_reason', 'archive_reason',
  ...ALL_CRED_FIELDS.filter((f) => !['category', 'subcategory', 'name', 'owner_user_id', 'owner_dept_id',
    'custodian_user_id', 'account_owner_user_id', 'effective_date', 'is_long_term', 'expiry_date',
    'review_date', 'issuing_authority', 'tags', 'notes'].includes(f))
]

// 字段中文标签（用于变更历史展示与后端校验报错）
export const FIELD_LABEL = {
  name: '凭证名称', category: '一级分类', subcategory: '二级分类',
  owner_user_id: '归属人', owner_dept_id: '归属部门', custodian_user_id: '保管人',
  account_owner_user_id: '账号责任人', effective_date: '生效日期', is_long_term: '长期有效',
  expiry_date: '到期日期', review_date: '复核日期', issuing_authority: '签发机构',
  tags: '标签', notes: '备注', certificate_number: '证照编号', scope: '经营范围 / 许可 / 认证范围',
  original_location: '原件存放位置', holder_name: '持证人姓名', major_or_specialty: '专业 / 工种',
  education_level: '学历层次', continuing_education_required: '需要继续教育',
  continuing_education_status: '继续教育状态', ca_brand: 'CA 品牌', certificate_serial: '证书序列号',
  fingerprint_sha256: 'SHA-256 指纹', covered_domains: '覆盖域名', purchase_platform: '购买平台',
  cost_cents: '费用', cost_currency: '币种', purchase_date: '购买日期', renewal_date: '上次续期日期',
  auto_renewal: '自动续期', deployment_location: '部署位置', key_custody: '私钥保管方式',
  private_key_location: '私钥存放位置', pin_password_hint: 'PIN 存放位置提示',
  platform_name: '平台名称', account_identifier: '账号登录名',
  account_type: '账号类型', login_url: '登录地址', registration_info: '注册资料摘要',
  associated_phone: '绑定手机', associated_email: '绑定邮箱', permission_level: '权限级别',
  mfa_enabled: '多因素认证', last_password_change: '上次改密 / 密钥轮换日期', lifecycle: '生命周期',
  silence_until: '静默截止日期', silence_reason: '静默原因', archive_reason: '归档原因',
  ip_registration_no: '注册/申请/授权编号', ip_type: '知识产权/许可类型',
  right_holder: '权利人', jurisdiction: '国家/地区', licensor_name: '许可方',
  license_scope: '授权内容', license_region: '授权地域'
}

// L2 敏感字段：变更历史只记录"已变更"，不记录值
export const SENSITIVE_FIELDS = new Set([
  'account_identifier', 'associated_phone', 'associated_email', 'private_key_location',
  'pin_password_hint', 'registration_info'
])

export const DISPLAY_STATUS = { NORMAL: '正常', EXPIRING: '即将到期', EXPIRED: '已过期', RENEWING: '续期中', ARCHIVED: '已归档' }
