// 证照导出接口（凭证导出 + 附件下载权限）
import request from '@/utils/request'

export const certificateExportsApi = {
  list: () => request.get('/certificate-exports'),
  candidates: (params) => request.get('/certificate-exports/candidates', { params }),
  get: (id) => request.get(`/certificate-exports/${id}`),
  create: (body) => request.post('/certificate-exports', body),
  saveDraft: (id, body) => request.put(`/certificate-exports/${id}/draft`, body),
  previewTemporary: async (body) => {
    const res = await fetch('/api/certificate-exports/preview', {
      method: 'POST', credentials: 'include', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify(body)
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.message || '水印预览失败')
    }
    return { blob: await res.blob(), numPages: Number(res.headers.get('X-PDF-Pages')) || 1 }
  },
  previewSaved: async (id, itemId, page, watermarkConfig = null) => {
    const q = new URLSearchParams({ itemId: String(itemId), page: String(page) })
    if (watermarkConfig) q.set('watermarkConfig', JSON.stringify(watermarkConfig))
    const res = await fetch(`/api/certificate-exports/${id}/preview?${q.toString()}`, {
      credentials: 'include', cache: 'no-store', headers: { 'X-Requested-With': 'XMLHttpRequest' }
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.message || '水印预览失败')
    }
    return { blob: await res.blob(), numPages: Number(res.headers.get('X-PDF-Pages')) || 1 }
  },
  generate: (id) => request.post(`/certificate-exports/${id}/generate`, {}, { timeout: 180000 }),
  regenerate: (id) => request.post(`/certificate-exports/${id}/regenerate`, {}, { timeout: 180000 }),
  downloadUrl: (id) => `/api/certificate-exports/${id}/download`,
  remove: (id) => request.delete(`/certificate-exports/${id}`)
}
