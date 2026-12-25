// 统一 Axios 实例与响应拦截器。
// 401 → 跳登录；403 PASSWORD_CHANGE_REQUIRED → 改密页；422 → 字段错误；429 → 限流提示；500 → 通用错误。
import axios from 'axios'
import { ElMessage } from 'element-plus'
import { showMessageOnce } from './feedback'

const request = axios.create({
  baseURL: '/api',
  withCredentials: true,
  timeout: 30000,
  headers: { 'X-Requested-With': 'XMLHttpRequest' }
})

let onUnauthorized = null
let onPasswordChangeRequired = null

export function setAuthHandlers({ unauthorized, passwordChangeRequired }) {
  if (unauthorized) onUnauthorized = unauthorized
  if (passwordChangeRequired) onPasswordChangeRequired = passwordChangeRequired
}

request.interceptors.response.use(
  (response) => {
    const body = response.data
    if (body && typeof body === 'object' && 'code' in body) {
      if (body.code === 0) return body.data
      return Promise.reject({ code: body.code, message: body.message, details: body.data })
    }
    return body
  },
  (error) => {
    const status = error.response?.status
    const body = error.response?.data
    const code = body?.code
    const message = body?.message
    if (status === 401) {
      // silentAuth：路由守卫恢复会话时用，401 只清状态不导航，避免与守卫重定向冲突
      if (!error.config?.silentAuth) {
        if (onUnauthorized) onUnauthorized()
        else ElMessage.error('登录已过期，请重新登录')
      }
    } else if (status === 403 && code === 'PASSWORD_CHANGE_REQUIRED') {
      if (onPasswordChangeRequired) onPasswordChangeRequired()
      else ElMessage.warning('首次登录必须先修改密码')
    } else if (status === 403) {
      showMessageOnce('error', message || '无权限')
    } else if (status === 429) {
      const retryHeader = error.response?.headers?.['retry-after']
      const retrySeconds = Number(error.response?.data?.data?.retryAfterSeconds ?? retryHeader)
      const fallback = message || '操作过于频繁，请稍后再试'
      const text = Number.isFinite(retrySeconds) && retrySeconds > 0 && !/\d+\s*秒后再试/.test(fallback)
        ? `${fallback}（请 ${Math.ceil(retrySeconds)} 秒后再试）`
        : fallback
      showMessageOnce('warning', text)
    } else if (status === 422) {
      const details = body?.data
      const first = Array.isArray(details) ? details[0]?.message : null
      showMessageOnce('error', first || message || '字段校验失败')
    } else if (status === 409) {
      // 业务冲突（如缺证据、重复创建续期任务）必须有明确可读提示
      showMessageOnce('error', message || '操作冲突，请刷新后重试')
    } else if (status === 500) {
      showMessageOnce('error', '服务内部错误')
    } else if (status !== 401 && status !== 403) {
      showMessageOnce('error', message || '网络错误，请稍后重试')
    }
    const retryAfterSeconds = Number(error.response?.data?.data?.retryAfterSeconds ?? error.response?.headers?.['retry-after']) || undefined
    return Promise.reject({ status, code, message, details: body?.data, retryAfterSeconds })
  }
)

export default request
