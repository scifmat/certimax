// 附件接口封装。
import request from '@/utils/request'

export const filesApi = {
  list: (credentialId) => request.get(`/files/credential/${credentialId}`),
  upload: (credentialId, file, onProgress) => {
    const form = new FormData()
    form.append('file', file)
    return request.post(`/files/credential/${credentialId}`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: onProgress
    })
  },
  previewUrl: (fileId) => `/api/files/${fileId}/preview`,
  downloadUrl: (fileId) => `/api/files/${fileId}/download`,
  remove: (fileId) => request.delete(`/files/${fileId}`)
}
