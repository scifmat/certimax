import { createRouter, createWebHashHistory } from 'vue-router'
import { useSessionStore, registerSessionClearHook } from '@/stores/session'
import { useBrandStore } from '@/stores/brand'
import { showMessageOnce } from '@/utils/feedback'
import AppLayout from '@/layouts/AppLayout.vue'

// 全量业务路由表：登录后按后端返回的权限码动态注册。
const ALL_ROUTES = [
  { path: 'dashboard', name: 'dashboard', component: () => import('@/views/dashboard/Dashboard.vue'), meta: { title: '工作台', permission: 'dashboard:view', menu: true, icon: 'HomeFilled' } },
  { path: 'credentials', name: 'credentials', component: () => import('@/views/credentials/CredentialList.vue'), meta: { title: '凭证台账', permission: 'credential:view', menu: true, icon: 'Document' } },
  { path: 'credentials/:id', name: 'credential-detail', component: () => import('@/views/credentials/CredentialDetail.vue'), meta: { title: '凭证详情', permission: 'credential:view' } },
  { path: 'renewals', name: 'renewals', component: () => import('@/views/renewals/RenewalList.vue'), meta: { title: '续期任务', permission: 'renewal:view', menu: true, icon: 'RefreshRight' } },
  { path: 'notifications', name: 'notifications', component: () => import('@/views/notifications/NotificationCenter.vue'), meta: { title: '通知中心', permission: 'notification:view', menu: true, icon: 'Bell' } },
  { path: 'import-export', name: 'import-export', component: () => import('@/views/import-export/ImportExport.vue'), meta: { title: '导入导出', anyPermission: ['credential:import', 'credential:export'], menu: true, icon: 'Switch' } },
  { path: 'import-export/certificate-exports/new', name: 'certificate-export-new', component: () => import('@/views/import-export/CertificateExportEditor.vue'), meta: { title: '新建证照导出', allPermissions: ['credential:export', 'file:download'] } },
  { path: 'import-export/certificate-exports/:id/edit', name: 'certificate-export-editor', component: () => import('@/views/import-export/CertificateExportEditor.vue'), meta: { title: '编辑证照导出草稿', allPermissions: ['credential:export', 'file:download'] } },
  { path: 'system/users', name: 'system-users', component: () => import('@/views/system/UserManage.vue'), meta: { title: '系统用户管理', permission: 'user:manage', system: true } },
  { path: 'system/departments', name: 'system-departments', component: () => import('@/views/system/DepartmentManage.vue'), meta: { title: '部门信息配置', permission: 'dept:manage', system: true } },
  { path: 'system/roles', name: 'system-roles', component: () => import('@/views/system/RoleManage.vue'), meta: { title: '角色权限配置', permission: 'role:manage', system: true } },
  { path: 'system/alert-rules', name: 'system-alert-rules', component: () => import('@/views/system/AlertRules.vue'), meta: { title: '预警规则配置', permission: 'alert:manage', system: true } },
  { path: 'system/secret-grants', name: 'system-secret-grants', component: () => import('@/views/system/SecretGrant.vue'), meta: { title: '敏感信息授权', permission: 'secret:grant', system: true } },
  { path: 'system/audit-logs', name: 'system-audit-logs', component: () => import('@/views/system/AuditLogs.vue'), meta: { title: '审计日志查看', permission: 'audit:view', system: true } },
  { path: 'system/backups', name: 'system-backups', component: () => import('@/views/system/BackupManage.vue'), meta: { title: '数据备份管理', permission: 'backup:manage', system: true } },
  { path: 'system/configs', name: 'system-configs', component: () => import('@/views/system/SystemConfig.vue'), meta: { title: '系统基础配置', permission: 'config:manage', system: true } }
]

// 静态权限索引：即使动态路由未注册，也能在守卫中先判定权限，避免先渲染页面再发接口
const STATIC_ROUTE_META = new Map(ALL_ROUTES.map((r) => [`/${r.path}`, r.meta]))

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/login', name: 'login', component: () => import('@/views/Login.vue'), meta: { public: true, title: '登录' } },
    { path: '/change-password', name: 'change-password', component: () => import('@/views/ChangePassword.vue'), meta: { title: '首次登录修改密码' } },
    { path: '/', name: 'layout', component: AppLayout, redirect: '/dashboard', children: [] },
    { path: '/forbidden', name: 'forbidden', component: () => import('@/views/Forbidden.vue'), meta: { title: '无权限' } },
    // 未匹配路径不再重定向到 /dashboard（会与动态路由形成循环），交给守卫处理
    { path: '/:pathMatch(.*)*', name: 'not-found', component: () => import('@/views/Forbidden.vue') }
  ],
  scrollBehavior: () => ({ top: 0 })
})

let routesRegistered = false

// 移除全部动态注册的业务路由（按唯一 name），供登出/切换账号彻底重置
export function resetAuthorizedRoutes() {
  for (const r of ALL_ROUTES) {
    if (router.hasRoute(r.name)) router.removeRoute(r.name)
  }
  routesRegistered = false
}

// 按当前会话权限动态注册业务路由（增量幂等：只在需要增删时改路由表，避免导航中重注册导致匹配到 catch-all）
export function registerAuthorizedRoutes() {
  const session = useSessionStore()
  const allowed = ALL_ROUTES.filter((r) => {
    const m = r.meta
    if (m.system && !session.isSysAdmin) return false
    if (m.anyPermission) return m.anyPermission.some((p) => session.hasPermission(p))
    if (m.allPermissions) return m.allPermissions.every((p) => session.hasPermission(p))
    return session.hasPermission(m.permission)
  })
  const allowedNames = new Set(allowed.map((r) => r.name))
  for (const r of ALL_ROUTES) {
    const has = router.hasRoute(r.name)
    if (has && !allowedNames.has(r.name)) router.removeRoute(r.name)
    else if (!has && allowedNames.has(r.name)) router.addRoute('layout', r)
  }
  routesRegistered = true
}

// session.clear() 时同步清理动态路由，确保同标签切换账号不残留上一账号路由
registerSessionClearHook(resetAuthorizedRoutes)

function denied(session, meta) {
  if (meta.system && !session.isSysAdmin) return true
  if (meta.permission && !session.hasPermission(meta.permission)) return true
  if (meta.anyPermission && !meta.anyPermission.some((p) => session.hasPermission(p))) return true
  if (meta.allPermissions && !meta.allPermissions.every((p) => session.hasPermission(p))) return true
  return false
}

router.beforeEach(async (to) => {
  const session = useSessionStore()

  if (to.meta.public) {
    if (to.name === 'login' && session.isLoggedIn) return '/dashboard'
    return true
  }

  // 首次进入且未初始化：尝试恢复会话
  if (!session.initialized) {
    try {
      await session.fetchMe()
    } catch {
      session.clear()
    }
  }

  if (!session.isLoggedIn) {
    return { path: '/login', query: to.fullPath !== '/dashboard' ? { redirect: to.fullPath } : {} }
  }

  if (session.mustChangePassword && to.name !== 'change-password') {
    return { name: 'change-password' }
  }
  if (to.name === 'change-password' && !session.mustChangePassword) {
    return '/dashboard'
  }

  // 证照导出页签直达 URL：普通员工无 credential:export + file:download 时进 forbidden
  if (to.path === '/import-export' && to.query.tab === 'certificate'
    && (!session.hasPermission('credential:export') || !session.hasPermission('file:download'))) {
    showMessageOnce('error', '无权限：当前角色缺少该操作权限')
    return { name: 'forbidden' }
  }

  // 先按静态权限表判定：无权限直接跳 Forbidden，不渲染页面、不发接口
  const meta = (to.meta.permission || to.meta.anyPermission || to.meta.allPermissions) ? to.meta : STATIC_ROUTE_META.get(to.path)
  if (meta && denied(session, meta)) {
    showMessageOnce('error', '无权限：当前角色缺少该操作权限')
    return { name: 'forbidden' }
  }

  // 动态路由首次注册后，重新导航一次让 vue-router 匹配到真实组件（而非 catch-all）
  const routesWereJustRegistered = !routesRegistered
  registerAuthorizedRoutes()
  if (routesWereJustRegistered) {
    return { path: to.fullPath, replace: true }
  }

  if (to.meta.permission || to.meta.anyPermission) {
    if (denied(session, to.meta)) {
      showMessageOnce('error', '无权限：当前角色缺少该操作权限')
      return { name: 'forbidden' }
    }
  }
  return true
})

router.afterEach((to) => {
  // 统一由品牌状态维护 document.title：页面名 · 英文名 中文名
  useBrandStore().applyTitle(to.meta.title)
})

export default router
