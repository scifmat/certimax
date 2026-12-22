import { ElMessage } from 'element-plus'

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
