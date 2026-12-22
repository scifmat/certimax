// 部门树接口封装。
import request from '@/utils/request'

export const departmentsApi = {
  tree: () => request.get('/departments/tree'),
  list: () => request.get('/departments'),
  create: (form) => request.post('/departments', form),
  update: (id, form) => request.put(`/departments/${id}`, form),
  remove: (id) => request.delete(`/departments/${id}`)
}
