// 预警级别与通知类型常量（需求 5.6）。

export const LEVEL_SEVERITY = { REMIND: 1, ATTENTION: 2, WARNING: 3, URGENT: 4, EXPIRED: 5 }
export const LEVEL_LABEL = {
  REMIND: '提醒', ATTENTION: '关注', WARNING: '警告', URGENT: '紧急', EXPIRED: '已过期', INFO: '信息'
}
// 通知类型统一为枚举码（需求 12.3）；中文展示由前端 StatusTag/NOTIF_TYPE_LABEL 映射。
export const NOTIF_TYPE = {
  EXPIRY: 'EXPIRY', REVIEW: 'REVIEW', RENEWAL: 'RENEWAL', SYSTEM: 'SYSTEM'
}
export const NOTIF_TYPE_LABEL = {
  EXPIRY: '到期预警', REVIEW: '复核提醒', RENEWAL: '续期任务', SYSTEM: '系统消息'
}
export const LINK_TYPE = { CREDENTIAL: 'CREDENTIAL', TASK: 'TASK', NONE: 'NONE' }

// 各级别追加的通知对象角色：基础对象（归属人/保管人/账号责任人）之外按级别递增
export const LEVEL_EXTRA_ROLES = {
  REMIND: [],
  ATTENTION: ['DEPT_MANAGER'],
  WARNING: ['CERT_ADMIN'],
  URGENT: ['CERT_ADMIN'],
  EXPIRED: ['CERT_ADMIN', 'SYS_ADMIN']
}
