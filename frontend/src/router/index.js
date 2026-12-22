import { createRouter, createWebHashHistory } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import AppLayout from '@/layouts/AppLayout.vue'

// 全量业务路由表：登录后按后端返回的权限码动态注册。
const ALL_ROUTES = [
  { path: 'dashboard', name: 'dashboard', component: () => import('@/views/dashboard/Dashboard.vue'), meta: { title: '工作台', permission: 'dashboard:view', menu: true, icon: 'HomeFilled' } },
  { path: 'credentials', name: 'credentials', component: () => import('@/views/credentials/CredentialList.vue'), meta: { title: '凭证台账', permission: 'credential:view', menu: true, icon: 'Document' } },
  { path: 'credentials/:id', name: 'credential-detail', component: () => import('@/views/credentials/CredentialDetail.vue'), meta: { title: '凭证详情', permission: 'credential:view' } },
  { path: 'renewals', name: 'renewals', component: () => import('@/views/renewals/RenewalList.vue'), meta: { title: '续期任务', permission: 'renewal:view', menu: true, icon: 'RefreshRight' } },
  { path: 'notifications', name: 'notifications', component: () => import('@/views/notifications/NotificationCenter.vue'), meta: { title: '通知中心', permission: 'notification:view', menu: true, icon: 'Bell' } },
  { path: 'import-export', name: 'import-export', component: () => import('@/views/import-export/ImportExport.vue'), meta: { title: '导入导出', anyPermission: ['credential:import', 'credential:export'], menu: true, icon: 'Switch' } },
  { path: 'system/users', name: 'system-users', component: () => import('@/views/system/UserManage.vue'), meta: { title: '用户管理', permission: 'user:manage', system: true } },
  { path: 'system/departments', name: 'system-departments', component: () => import('@/views/system/DepartmentManage.vue'), meta: { title: '部门树管理', permission: 'dept:manage', system: true } },
  { path: 'system/roles', name: 'system-roles', component: () => import('@/views/system/RoleManage.vue'), meta: { title: '角色权限配置', permission: 'role:manage', system: true } },
  { path: 'system/alert-rules', name: 'system-alert-rules', component: () => import('@/views/system/AlertRules.vue'), meta: { title: '预警规则配置', permission: 'alert:manage', system: true } },
  { path: 'system/secret-grants', name: 'system-secret-grants', component: () => import('@/views/system/SecretGrant.vue'), meta: { title: '敏感信息查看权限', permission: 'secret:grant', system: true } },
  { path: 'system/audit-logs', name: 'system-audit-logs', component: () => import('@/views/system/AuditLogs.vue'), meta: { title: '审计日志', permission: 'audit:view', system: true } },
  { path: 'system/backups', name: 'system-backups', component: () => import('@/views/system/BackupManage.vue'), meta: { title: '备份管理', permission: 'backup:manage', system: true } },
  { path: 'system/configs', name: 'system-configs', component: () => import('@/views/system/SystemConfig.vue'), meta: { title: '系统基础配置', permission: 'config:manage', system: true } }
]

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

// 按权限动态注册业务路由（幂等）
let routesRegistered = false
export function registerAuthorizedRoutes() {
  if (routesRegistered) return
  const session = useSessionStore()
  const allowed = ALL_ROUTES.filter((r) => {
    const m = r.meta
    if (m.anyPermission) return m.anyPermission.some((p) => session.hasPermission(p))
    return session.hasPermission(m.permission)
  })
  allowed.forEach((r) => router.addRoute('layout', r))
  routesRegistered = true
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

  // 动态路由首次注册后，重新导航一次让 vue-router 匹配到真实组件（而非 catch-all）
  const routesWereJustRegistered = !routesRegistered
  registerAuthorizedRoutes()
  if (routesWereJustRegistered) {
    return { path: to.fullPath, replace: true }
  }

  if (to.meta.permission && !session.hasPermission(to.meta.permission)) {
    return { name: 'forbidden' }
  }
  if (to.meta.anyPermission && !to.meta.anyPermission.some((p) => session.hasPermission(p))) {
    return { name: 'forbidden' }
  }
  return true
})

router.afterEach((to) => {
  document.title = to.meta.title ? `${to.meta.title} · 企业凭证台账管理系统` : '企业凭证台账管理系统'
})

export default router
