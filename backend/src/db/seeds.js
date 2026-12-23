// 种子数据：四个内置角色+权限码、根部门、默认预警规则、系统配置。不导入任何业务演示凭证。
import { getDb, nowISO } from './index.js'
import { BUILTIN_ROLES, DEFAULT_ALERT_RULES, DEFAULT_NOTIFY_ROLES, DEFAULT_CONFIGS, SYSTEM_PERMISSION_CODES } from '../config/constants.js'

export function seedBaseData() {
  const db = getDb()
  const now = nowISO()
  const run = db.transaction(() => {
    // 1. 根部门
    const root = db.prepare('SELECT id FROM departments WHERE parent_id IS NULL LIMIT 1').get()
    if (!root) {
      db.prepare(`INSERT INTO departments (name, parent_id, manager_user_id, sort_order, created_at, updated_at)
                  VALUES (?, NULL, NULL, 0, ?, ?)`).run('总部', now, now)
    }

    // 2. 四个内置角色 + 权限码
    for (const role of BUILTIN_ROLES) {
      let row = db.prepare('SELECT id FROM roles WHERE code = ?').get(role.code)
      if (!row) {
        const info = db.prepare(`INSERT INTO roles (code, name, description, data_scope, is_builtin, is_locked, created_at, updated_at)
                                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
          role.code, role.name, role.description, role.data_scope, role.is_builtin, role.is_locked, now, now
        )
        row = { id: info.lastInsertRowid }
      }
      // 权限码：以种子为准补齐（系统管理员锁定角色也不随意删除，保证权限完整）
      for (const code of role.permissions) {
        db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_code) VALUES (?, ?)').run(row.id, code)
      }
    }
    // 决策加固：系统管理权限仅 SYS_ADMIN 角色可持有，幂等清理历史误配（修复已部署库）
    const sysRole = db.prepare("SELECT id FROM roles WHERE code = 'SYS_ADMIN'").get()
    if (sysRole) {
      const placeholders = SYSTEM_PERMISSION_CODES.map(() => '?').join(',')
      db.prepare(`DELETE FROM role_permissions WHERE role_id <> ? AND permission_code IN (${placeholders})`)
        .run(sysRole.id, ...SYSTEM_PERMISSION_CODES)
    }

    // 3. 默认预警规则
    const ruleCount = db.prepare('SELECT COUNT(*) AS n FROM alert_rules').get().n
    if (ruleCount === 0) {
      const ins = db.prepare(`INSERT INTO alert_rules (level, days_before, notify_roles, repeat_interval_days, enabled, sort_order, updated_by, updated_at)
                              VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`)
      for (const r of DEFAULT_ALERT_RULES) {
        ins.run(r.level, r.days_before, JSON.stringify(DEFAULT_NOTIFY_ROLES), r.repeat_interval_days, r.enabled, r.sort_order, now)
      }
    }

    // 4. 默认系统配置
    const cfgIns = db.prepare(`INSERT OR IGNORE INTO system_configs (config_key, config_value, value_type, description, updated_by, updated_at)
                               VALUES (?, ?, ?, ?, NULL, ?)`)
    for (const c of DEFAULT_CONFIGS) {
      cfgIns.run(c.config_key, c.config_value, c.value_type, c.description, now)
    }
  })
  run()
}
