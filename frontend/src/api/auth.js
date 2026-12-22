// 认证接口封装。
import request from '@/utils/request'

export const authApi = {
  login: (account, password) => request.post('/auth/login', { account, password }),
  logout: () => request.post('/auth/logout'),
  me: (config = {}) => request.get('/auth/me', config),
  changePassword: (oldPassword, newPassword, confirmPassword) =>
    request.post('/auth/change-password', { oldPassword, newPassword, confirmPassword })
}
