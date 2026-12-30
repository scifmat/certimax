// 导入模板列定义与导出列定义（与前端 utils/excel.js 同源）。
// 模板不含密码/PIN 等敏感字段；导出密码/PIN 显示 [已脱敏]。
export const TEMPLATE_COLUMNS = [
  { key: 'name', label: '凭证名称', required: true, example: '营业执照' },
  { key: 'category', label: '一级分类', required: true, example: '资质证照' },
  { key: 'subcategory', label: '二级分类', required: true, example: '经营资质' },
  { key: 'ownerUserName', label: '归属人', required: true, example: '张三' },
  { key: 'ownerDeptName', label: '归属部门', required: false, example: '留空则取归属人部门' },
  { key: 'custodianUserName', label: '保管人', example: '李四' },
  { key: 'effectiveDate', label: '生效日期', example: '2020-01-01' },
  { key: 'expiryDate', label: '到期日期', example: '2027-06-30' },
  { key: 'isLongTerm', label: '长期有效', example: '否' },
  { key: 'reviewDate', label: '复核日期', example: '' },
  { key: 'issuingAuthority', label: '签发机构', example: '市市场监督管理局' },
  { key: 'tags', label: '标签', example: '公司资质;重要' },
  { key: 'notes', label: '备注', example: '' },
  { key: 'certificateNumber', label: '证照/证书编号', example: '91320100MA1X8K2L7X' },
  { key: 'scope', label: '经营范围/许可范围', example: '' },
  { key: 'originalLocation', label: '原件存放位置', example: '行政部档案柜 A-1' },
  { key: 'holderName', label: '持证人姓名', example: '' },
  { key: 'majorOrSpecialty', label: '专业/工种', example: '' },
  { key: 'educationLevel', label: '学历层次', example: '' },
  { key: 'continuingEducationRequired', label: '需要继续教育', example: '' },
  { key: 'continuingEducationStatus', label: '继续教育状态', example: '' },
  { key: 'caBrand', label: 'CA品牌', example: '' },
  { key: 'certificateSerial', label: '证书序列号', example: '' },
  { key: 'fingerprintSha256', label: 'SHA256指纹', example: '' },
  { key: 'coveredDomains', label: '覆盖域名', example: '' },
  { key: 'purchasePlatform', label: '购买平台', example: '' },
  { key: 'cost', label: '费用', example: '' },
  { key: 'costCurrency', label: '币种', example: '' },
  { key: 'purchaseDate', label: '购买日期', example: '' },
  { key: 'renewalDate', label: '上次续期日期', example: '' },
  { key: 'autoRenewal', label: '自动续期', example: '' },
  { key: 'deploymentLocation', label: '部署位置', example: '' },
  { key: 'privateKeyLocation', label: '私钥/Key存放位置', example: '' },
  { key: 'pinPasswordHint', label: 'PIN存放位置提示', example: '' },
  { key: 'platformName', label: '平台名称', example: '' },
  { key: 'accountIdentifier', label: '账号/登录名', example: '' },
  { key: 'accountType', label: '账号类型', example: '' },
  { key: 'loginUrl', label: '登录地址', example: '' },
  { key: 'registrationInfo', label: '注册资料摘要', example: '' },
  { key: 'associatedPhone', label: '绑定手机', example: '' },
  { key: 'associatedEmail', label: '绑定邮箱', example: '' },
  { key: 'permissionLevel', label: '权限级别', example: '' },
  { key: 'mfaEnabled', label: '多因素认证', example: '' },
  { key: 'lastPasswordChange', label: '上次改密日期', example: '' },
  { key: 'accountOwnerUserName', label: '账号责任人', example: '' },
  // 010 新增列：仅追加，不重命名、不提高必填，旧模板仍可通过
  { key: 'keyCustody', label: '私钥保管方式', example: '' },
  { key: 'ipRegistrationNo', label: '注册/申请/授权编号', example: '' },
  { key: 'ipType', label: '知识产权/许可类型', example: '' },
  { key: 'rightHolder', label: '权利人', example: '' },
  { key: 'jurisdiction', label: '国家/地区', example: '' },
  { key: 'licensorName', label: '许可方', example: '' },
  { key: 'licenseScope', label: '授权内容', example: '' },
  { key: 'licenseRegion', label: '授权地域', example: '' },
  // alpha.24：导出文件含「编号」列，用于识别已有凭证；原样回导时自动跳过重复，不追加新记录
  { key: 'id', label: '编号', example: '' }
]

export const LABEL_TO_KEY = Object.fromEntries(TEMPLATE_COLUMNS.map((c) => [c.label, c.key]))
export const REQUIRED_LABELS = TEMPLATE_COLUMNS.filter((c) => c.required).map((c) => c.label)

// 导入专用列 → 数据库列
export const IMPORT_FIELD_MAP = {
  name: 'name', category: 'category', subcategory: 'subcategory',
  effectiveDate: 'effective_date', expiryDate: 'expiry_date', isLongTerm: 'is_long_term',
  reviewDate: 'review_date', issuingAuthority: 'issuing_authority', tags: 'tags', notes: 'notes',
  certificateNumber: 'certificate_number', scope: 'scope', originalLocation: 'original_location',
  holderName: 'holder_name', majorOrSpecialty: 'major_or_specialty', educationLevel: 'education_level',
  continuingEducationRequired: 'continuing_education_required', continuingEducationStatus: 'continuing_education_status',
  caBrand: 'ca_brand', certificateSerial: 'certificate_serial', fingerprintSha256: 'fingerprint_sha256',
  coveredDomains: 'covered_domains', purchasePlatform: 'purchase_platform', cost: 'cost_cents',
  costCurrency: 'cost_currency', purchaseDate: 'purchase_date', renewalDate: 'renewal_date',
  autoRenewal: 'auto_renewal', deploymentLocation: 'deployment_location',
  privateKeyLocation: 'private_key_location', pinPasswordHint: 'pin_password_hint',
  platformName: 'platform_name', accountIdentifier: 'account_identifier', accountType: 'account_type',
  loginUrl: 'login_url', registrationInfo: 'registration_info', associatedPhone: 'associated_phone',
  associatedEmail: 'associated_email', permissionLevel: 'permission_level', mfaEnabled: 'mfa_enabled',
  lastPasswordChange: 'last_password_change',
  keyCustody: 'key_custody', ipRegistrationNo: 'ip_registration_no', ipType: 'ip_type',
  rightHolder: 'right_holder', jurisdiction: 'jurisdiction', licensorName: 'licensor_name',
  licenseScope: 'license_scope', licenseRegion: 'license_region'
}

export const BOOL_KEYS = ['isLongTerm', 'continuingEducationRequired', 'autoRenewal', 'mfaEnabled']
export const DATE_KEYS = ['effectiveDate', 'expiryDate', 'reviewDate', 'purchaseDate', 'renewalDate', 'lastPasswordChange']

// 导出列（键为前端展示别名，label 为 Excel 表头）
export const EXPORT_COLUMNS = [
  { key: 'id', label: '编号' }, { key: 'name', label: '凭证名称' },
  { key: 'categoryLabel', label: '一级分类' }, { key: 'subcategoryLabel', label: '二级分类' },
  { key: 'displayStatus', label: '状态' }, { key: 'ownerUserName', label: '归属人' },
  { key: 'ownerDeptName', label: '归属部门' }, { key: 'custodianUserName', label: '保管人' },
  { key: 'effectiveDate', label: '生效日期' }, { key: 'expiryDate', label: '到期日期' },
  { key: 'daysLeftText', label: '剩余天数' }, { key: 'isLongTermText', label: '长期有效' },
  { key: 'reviewDate', label: '复核日期' }, { key: 'issuingAuthority', label: '签发机构' },
  { key: 'tagsText', label: '标签' }, { key: 'notes', label: '备注' },
  { key: 'certificateNumber', label: '证照/证书编号' }, { key: 'scope', label: '经营范围/许可范围' },
  { key: 'originalLocation', label: '原件存放位置' }, { key: 'holderName', label: '持证人姓名' },
  { key: 'majorOrSpecialty', label: '专业/工种' }, { key: 'educationLevel', label: '学历层次' },
  { key: 'continuingEducationRequired', label: '需要继续教育' }, { key: 'continuingEducationStatus', label: '继续教育状态' },
  { key: 'caBrand', label: 'CA品牌' }, { key: 'certificateSerial', label: '证书序列号' },
  { key: 'fingerprintSha256', label: 'SHA256指纹' }, { key: 'coveredDomains', label: '覆盖域名' },
  { key: 'purchasePlatform', label: '购买平台' }, { key: 'cost', label: '费用' },
  { key: 'costCurrency', label: '币种' }, { key: 'purchaseDate', label: '购买日期' },
  { key: 'renewalDate', label: '上次续期日期' }, { key: 'autoRenewal', label: '自动续期' },
  { key: 'deploymentLocation', label: '部署位置' }, { key: 'privateKeyLocation', label: '私钥/Key存放位置' },
  { key: 'pinPasswordHint', label: 'PIN存放位置提示' }, { key: 'platformName', label: '平台名称' },
  { key: 'accountIdentifier', label: '账号/登录名' }, { key: 'accountType', label: '账号类型' },
  { key: 'loginUrl', label: '登录地址' }, { key: 'registrationInfo', label: '注册资料摘要' },
  { key: 'associatedPhone', label: '绑定手机' }, { key: 'associatedEmail', label: '绑定邮箱' },
  { key: 'permissionLevel', label: '权限级别' }, { key: 'mfaEnabled', label: '多因素认证' },
  { key: 'lastPasswordChange', label: '上次改密日期' }, { key: 'accountOwnerUserName', label: '账号责任人' },
  { key: 'secretText', label: '密码 / PIN' }, { key: 'filesText', label: '附件清单' },
  { key: 'keyCustody', label: '私钥保管方式' }, { key: 'ipRegistrationNo', label: '注册/申请/授权编号' },
  { key: 'ipType', label: '知识产权/许可类型' }, { key: 'rightHolder', label: '权利人' },
  { key: 'jurisdiction', label: '国家/地区' }, { key: 'licensorName', label: '许可方' },
  { key: 'licenseScope', label: '授权内容' }, { key: 'licenseRegion', label: '授权地域' }
]

export const MAX_IMPORT_ROWS = 2000
export const MAX_EXPORT_ROWS = 10000
export const STAGING_TTL_MINUTES = 30
