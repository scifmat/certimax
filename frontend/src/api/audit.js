// 审计日志接口封装。
import request from '@/utils/request'

export const auditApi = {
  list: (params) => request.get('/audit', { params }),
  exportUrl: (params) => {
    const q = new URLSearchParams()
    for (const [k, v] of Object.entries(params || {})) if (v) q.set(k, v)
    return `/api/audit/export${q.toString() ? '?' + q.toString() : ''}`
  }
}
