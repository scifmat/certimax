// 真实会话状态：当前用户、权限码、数据范围、登录态。由后端 /auth/me 提供。
import { defineStore } from 'pinia'
import { authApi } from '@/api/auth'
import { resetMessageDedupe } from '@/utils/feedback'

const clearHooks = []
export function registerSessionClearHook(fn) {
  if (typeof fn === 'function' && !clearHooks.includes(fn)) clearHooks.push(fn)
}

export const useSessionStore = defineStore('session', {
  state: () => ({
    user: null,
    permissions: [],
    dataScope: null,
    loading: false,
    initialized: false
  }),

  getters: {
    isLoggedIn: (s) => !!s.user,
    mustChangePassword: (s) => !!s.user?.mustChangePassword,
    account: (s) => s.user?.account || '',
    name: (s) => s.user?.name || '',
    isSuperAdmin: (s) => !!s.user?.isSuperAdmin,
    isSysAdmin: (s) => !!s.user?.isSuperAdmin || s.user?.role?.code === 'SYS_ADMIN',
    hasPermission: (s) => (code) => s.permissions.includes(code),
    roleName: (s) => s.user?.role?.name || '—',
    scopeName: (s) => ({ ALL: '全部数据', DEPT_TREE: '本部门及下级部门', SELF: '仅本人' })[s.dataScope] || '—'
  },

  actions: {
    applyMe(me) {
      this.user = me
      this.permissions = me.permissions || []
      this.dataScope = me.dataScope
      this.initialized = true
    },
    clear() {
      this.user = null
      this.permissions = []
      this.dataScope = null
      this.loading = false
      this.initialized = true
      resetMessageDedupe()
      try {
        for (const k of Object.keys(localStorage)) if (/^certimax[_-]/i.test(k)) localStorage.removeItem(k)
        for (const k of Object.keys(sessionStorage)) if (/^certimax[_-]/i.test(k)) sessionStorage.removeItem(k)
      } catch { /* 隐私模式可能禁用 storage */ }
      for (const fn of clearHooks) {
        try { fn() } catch (e) { console.error('[session] clear hook failed', e) }
      }
    },
    async login(account, password) {
      // 登录前彻底重置上一账号状态与动态路由，避免同标签切换权限误报
      this.clear()
      this.loading = true
      try {
        const data = await authApi.login(account, password)
        this.applyMe(data.me)
        return { ok: true, mustChangePassword: data.mustChangePassword }
      } finally {
        this.loading = false
      }
    },
    async fetchMe() {
      // 静默请求：401 不触发全局跳转，由路由守卫决定去向，避免重定向死循环
      const me = await authApi.me({ silentAuth: true })
      this.applyMe(me)
      return me
    },
    async logout() {
      try { await authApi.logout() } catch { /* 忽略退出接口错误 */ }
      this.clear()
    },
    async changePassword(oldPassword, newPassword, confirmPassword) {
      await authApi.changePassword(oldPassword, newPassword, confirmPassword)
      this.clear()
    }
  }
})
