// 凭证台账接口封装。
import request from '@/utils/request'

export const credentialsApi = {
  list: (params) => request.get('/credentials', { params }),
  get: (id) => request.get(`/credentials/${id}`),
  changeLogs: (id) => request.get(`/credentials/${id}/change-logs`),
  create: (form) => request.post('/credentials', form),
  update: (id, form) => request.put(`/credentials/${id}`, form),
  archive: (id, reason) => request.post(`/credentials/${id}/archive`, { reason }),
  restore: (id) => request.post(`/credentials/${id}/restore`, {}),
  batchEdit: (ids, patch) => request.post('/credentials/batch/edit', { ids, ...patch }),
  batchTransfer: (ids, patch) => request.post('/credentials/batch/transfer', { ids, ...patch }),
  batchArchive: (ids, reason) => request.post('/credentials/batch/archive', { ids, reason }),
  setSilence: (id, until, reason) => request.post(`/credentials/${id}/silence`, { until, reason }),
  clearSilence: (id) => request.post(`/credentials/${id}/clear-silence`, {})
}
