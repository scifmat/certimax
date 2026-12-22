// 敏感信息查看授权最小骨架接口封装。
import request from '@/utils/request'

export const grantsApi = {
  list: () => request.get('/secret-grants'),
  set: (form) => request.post('/secret-grants', form)
}
