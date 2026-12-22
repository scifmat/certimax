// 导入导出接口封装（阶段 5）。模板、校验、错误明细、确认导入、批次、脱敏导出。
import request from '@/utils/request'

export const importExportApi = {
  templateUrl: () => '/api/import-export/template',
  validate: (file) => {
    const form = new FormData()
    form.append('file', file)
    return request.post('/import-export/validate', form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 })
  },
  errorUrl: (batchId, staging = false) => staging
    ? `/api/import-export/errors/staging/${batchId}`
    : `/api/import-export/errors/${batchId}`,
  // R2-12：以 blob 方式下载，文件不存在时抛出可提示的错误（而非静默 404）
  downloadErrorsBlob: (batchId, staging = false) => request.get(
    staging ? `/import-export/errors/staging/${batchId}` : `/import-export/errors/${batchId}`,
    { responseType: 'blob' }
  ),
  confirm: (batchId) => request.post('/import-export/confirm', { batchId }),
  batches: () => request.get('/import-export/batches'),
  exportPreview: (params) => request.get('/import-export/export/preview', { params }),
  exportUrl: (params) => {
    const q = new URLSearchParams()
    for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== '') q.set(k, String(v))
    return `/api/import-export/export${q.toString() ? '?' + q.toString() : ''}`
  }
}

// 与后端 utils/mask.js 同源（前端展示用）
export function isMasked(v) {
  return typeof v === 'string' && (v.includes('****') || v.includes('已脱敏'))
}
