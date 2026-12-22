// 用户管理接口封装。
import request from '@/utils/request'

export const usersApi = {
  list: () => request.get('/users'),
  get: (id) => request.get(`/users/${id}`),
  create: (form) => request.post('/users', form),
  update: (id, form) => request.put(`/users/${id}`, form),
  setStatus: (id, form) => request.post(`/users/${id}/status`, form),
  resetPassword: (id) => request.post(`/users/${id}/reset-password`),
  setSuper: (id, flag) => request.post(`/users/${id}/super`, { flag }),
  openTasks: (id) => request.get(`/users/${id}/open-tasks`),
  syncDept: (id) => request.post(`/users/${id}/sync-dept`)
}
