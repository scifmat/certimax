// 只读引用数据接口：登录即可访问，返回最小字段并按数据范围过滤。
import request from '@/utils/request'

export const refApi = {
  users: () => request.get('/ref/users'),
  departmentsTree: () => request.get('/ref/departments/tree'),
  publicConfig: () => request.get('/ref/config')
}
