// 业务守卫：超级管理员保护（任何操作后启用状态的超管不得少于 1 人）。
import { getDb } from '../db/index.js'
import { Err } from './response.js'

export function countEnabledSuperAdmins(excludeUserId = null) {
  const sql = excludeUserId
    ? 'SELECT COUNT(*) AS n FROM users WHERE is_super_admin = 1 AND status = ? AND id <> ?'
    : 'SELECT COUNT(*) AS n FROM users WHERE is_super_admin = 1 AND status = ?'
  const row = excludeUserId
    ? getDb().prepare(sql).get('ENABLED', excludeUserId)
    : getDb().prepare(sql).get('ENABLED')
  return row.n
}

// 在会使目标用户失去"启用超管"身份的操作前调用：禁用、离职、取消超管、改角色、删除。
export function assertNotLastSuperAdmin(userId) {
  const user = getDb().prepare('SELECT id, is_super_admin, status FROM users WHERE id = ?').get(userId)
  if (!user) return
  if (user.is_super_admin === 1 && user.status === 'ENABLED') {
    if (countEnabledSuperAdmins(userId) < 1) {
      throw Err.conflict('不能使启用状态的超级管理员少于 1 人，请先指定新的超级管理员')
    }
  }
}

export function isSuperAdmin(userId) {
  const row = getDb().prepare('SELECT is_super_admin FROM users WHERE id = ?').get(userId)
  return !!row && row.is_super_admin === 1
}
