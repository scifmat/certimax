import { ElMessage } from 'element-plus'

// 同一条错误提示短时间内只弹一次（拦截器 + 页面 catch / 并发 403 去重）
const rawMessage = {
  error: ElMessage.error.bind(ElMessage),
  warning: ElMessage.warning.bind(ElMessage),
  success: ElMessage.success.bind(ElMessage),
  info: ElMessage.info.bind(ElMessage)
}
let lastMessage = { type: '', text: '', at: 0 }
export function showMessageOnce(type, text, ...rest) {
  const key = typeof text === 'string' ? text : ''
  const now = Date.now()
  if (key && lastMessage.type === type && lastMessage.text === key && now - lastMessage.at < 1500) return
  lastMessage = { type, text: key, at: now }
  return (rawMessage[type] || ((t, ...r) => ElMessage[t](t, ...r)))(text, ...rest)
}
export function resetMessageDedupe() {
  lastMessage = { type: '', text: '', at: 0 }
}

/**
 * 统一的操作执行包装：store 的业务动作在无权限、校验失败时会抛出 Error，
 * 页面用 run() 调用即可得到统一的错误提示，避免每个按钮都写 try/catch。
 *
 * @param {Function} fn 要执行的业务动作
 * @param {string} [successMsg] 成功提示；不传则不提示
 * @returns {*} 动作返回值；失败返回 undefined
 */
export function run(fn, successMsg) {
  try {
    const result = fn()
    if (successMsg) ElMessage.success(successMsg)
    return result
  } catch (e) {
    ElMessage.error((e && e.message) || '操作失败')
    return undefined
  }
}

/** 表单校验失败时提示第一条错误 */
export function showFirstError(errors) {
  const first = Object.values(errors || {})[0]
  if (first) ElMessage.error(first)
}
