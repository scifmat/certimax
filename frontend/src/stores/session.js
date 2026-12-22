// 真实会话状态：当前用户、权限码、数据范围、登录态。由后端 /auth/me 提供，与 mock store 并存。
import { defineStore } from 'pinia'
import { authApi } from '@/api/auth'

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
      this.initialized = true
    },
    async login(account, password) {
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
