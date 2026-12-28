// 系统配置元数据（需求 5.12.1 / FR-CFG-02）：可配置项、区间校验与固定项。
// 固定项（密码策略/时区/导入上限/批量上限）在 MVP 阶段不可配置，仅只读展示。
export const CONFIG_SPECS = [
  // 品牌配置：旧 siteName 保留在库中兼容历史数据，不再作为可编辑项展示
  { key: 'siteNameEn', label: '站点英文名称', type: 'string', minLength: 1, maxLength: 50, group: '站点与品牌', description: '英文主品牌，显示在侧边栏、登录页与浏览器标题' },
  { key: 'siteNameZh', label: '站点中文名称', type: 'string', minLength: 1, maxLength: 50, group: '站点与品牌', description: '界面产品副名，显示在侧边栏、登录页与浏览器标题' },
  { key: 'siteLogo', label: '站点 Logo', type: 'brandLogo', group: '站点与品牌' },
  { key: 'uploadMaxSizeMb', label: '单文件上传上限（MB）', type: 'number', min: 1, max: 100, group: '站点与附件' },
  { key: 'allowedFileTypes', label: '允许的文件类型', type: 'array', allowed: ['pdf', 'jpg', 'png'], minItems: 1, group: '站点与附件' },
  { key: 'sessionTtlHours', label: '会话绝对有效期（小时）', type: 'number', min: 1, max: 24, group: '登录与会话' },
  { key: 'sessionIdleMinutes', label: '会话空闲超时（分钟）', type: 'number', min: 5, max: 240, group: '登录与会话' },
  { key: 'loginMaxFailures', label: '登录失败次数上限', type: 'number', min: 1, max: 20, group: '登录与会话' },
  { key: 'loginLockMinutes', label: '账号锁定时长（分钟）', type: 'number', min: 1, max: 1440, group: '登录与会话' },
  { key: 'alertJobTime', label: '预警计算执行时间', type: 'time', group: '预警与通知' },
  { key: 'reviewDaysBefore', label: '复核提醒提前天数', type: 'number', min: 1, max: 365, group: '预警与通知' },
  { key: 'notificationReadRetentionDays', label: '已读通知保留天数', type: 'number', min: 1, max: 3650, group: '预警与通知' },
  { key: 'backupKeepCount', label: '备份保留份数', type: 'number', min: 1, max: 365, group: '备份' }
]

export const FIXED_CONFIGS = [
  { label: '密码策略', value: '长度 10–64 位，至少包含 3 类字符；不得包含登录账号' },
  { label: '系统时区', value: 'Asia/Shanghai' },
  { label: '单次导入行数上限', value: '2000 行' },
  { label: '单次批量操作上限', value: '500 条' },
  { label: '单次导出行数上限', value: '10000 行' }
]

const CONFIG_MAP = Object.fromEntries(CONFIG_SPECS.map((s) => [s.key, s]))
export const configSpec = (key) => CONFIG_MAP[key] || null
