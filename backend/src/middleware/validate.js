// Zod 参数校验：校验 body/query/params，失败返回 422 字段级错误。
import { AppError } from '../utils/response.js'

export function validate(schema) {
  return (req, res, next) => {
    const result = schema.safeParse({ body: req.body, query: req.query, params: req.params })
    if (!result.success) {
      const details = result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
      return next(new AppError(422, 'VALIDATION_ERROR', '字段校验失败', details))
    }
    // 把解析后的值写回（利用 Zod 的强制转换）
    if (result.data.body !== undefined) req.body = result.data.body
    if (result.data.query !== undefined) req.query = result.data.query
    if (result.data.params !== undefined) req.params = result.data.params
    next()
  }
}
