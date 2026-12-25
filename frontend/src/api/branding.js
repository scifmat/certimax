// 品牌接口封装：公开只读品牌信息 + 仅 config:manage 的 Logo 上传/恢复默认。
import request from '@/utils/request'

export const brandApi = {
  get: () => request.get('/branding'),
  uploadLogo: (file) => {
    const fd = new FormData()
    fd.append('file', file)
    return request.post('/branding/logo', fd, { headers: { 'Content-Type': 'multipart/form-data' } })
  },
  resetLogo: () => request.delete('/branding/logo')
}
