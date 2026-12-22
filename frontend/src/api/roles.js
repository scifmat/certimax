// 角色权限接口封装。
import request from '@/utils/request'

export const rolesApi = {
  list: () => request.get('/roles'),
  create: (form) => request.post('/roles', form),
  update: (id, form) => request.put(`/roles/${id}`, form),
  remove: (id) => request.delete(`/roles/${id}`)
}
