// 备份管理接口：触发/列表/下载/校验/删除；不提供恢复接口。
import request from '@/utils/request'

export const backupApi = {
  list: (params) => request.get('/backups', { params }),
  create: () => request.post('/backups'),
  verify: (id) => request.post(`/backups/${id}/verify`),
  remove: (id) => request.delete(`/backups/${id}`),
  downloadUrl: (id) => `/api/backups/${id}/download`
}
