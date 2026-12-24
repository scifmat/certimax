// 续期任务接口封装（阶段 5）：任务列表/详情/流转/改派/证据附件。
import request from '@/utils/request'

export const renewalsApi = {
  list: (params) => request.get('/renewals', { params }),
  creatableCredentials: () => request.get('/renewals/creatable-credentials'),
  get: (id) => request.get(`/renewals/${id}`),
  create: (form) => request.post('/renewals', form),
  batchCreate: (form) => request.post('/renewals/batch-create', form),
  start: (id) => request.post(`/renewals/${id}/start`),
  saveDeclaration: (id, form) => request.post(`/renewals/${id}/declaration`, form || {}),
  submit: (id, form) => request.post(`/renewals/${id}/submit`, form || {}),
  complete: (id, form) => request.post(`/renewals/${id}/complete`, form),
  reject: (id, reason) => request.post(`/renewals/${id}/reject`, { reason }),
  cancel: (id, reason) => request.post(`/renewals/${id}/cancel`, { reason }),
  reassign: (id, assigneeUserId) => request.post(`/renewals/${id}/reassign`, { assigneeUserId }),
  files: (taskId) => request.get(`/renewals/${taskId}/files`),
  uploadFile: (taskId, file, onProgress) => {
    const form = new FormData()
    form.append('file', file)
    return request.post(`/renewals/${taskId}/files`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: onProgress
    })
  },
  previewUrl: (fileId) => `/api/renewals/files/${fileId}/preview`,
  downloadUrl: (fileId) => `/api/renewals/files/${fileId}/download`,
  removeFile: (fileId) => request.delete(`/renewals/files/${fileId}`)
}
