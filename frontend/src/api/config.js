// 系统配置接口（仅 config:manage/系统管理员）。
import request from '@/utils/request'

export const configApi = {
  get: () => request.get('/config'),
  save: (changes) => request.put('/config', { changes })
}
