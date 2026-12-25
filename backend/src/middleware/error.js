// 统一错误处理：不向客户端返回堆栈；日志脱敏。
import { AppError } from '../utils/response.js'
import { configNumber } from '../db/index.js'

export function notFoundHandler(req, res) {
  res.status(404).json({ code: 404, message: '接口不存在', data: null })
}

export function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  let status = 500
  let code = 'INTERNAL_ERROR'
  let message = '服务内部错误'
  let details = null

  if (err instanceof AppError) {
    status = err.status; code = err.code; message = err.message; details = err.details
  } else if (err && err.name === 'ZodError') {
    status = 422; code = 'VALIDATION_ERROR'; message = '字段校验失败'
    details = err.issues?.map((i) => ({ path: i.path.join('.'), message: i.message }))
  } else if (err && err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
    status = 409; code = 'CONFLICT'; message = '唯一性冲突，记录已存在'
  } else if (err && err.code === 'SQLITE_CONSTRAINT') {
    status = 409; code = 'CONFLICT'; message = '操作违反数据约束'
  } else if (err && err.code === 'SQLITE_BUSY') {
    status = 409; code = 'CONFLICT'; message = '数据库繁忙，请稍后重试'
  } else if (err && err.code === 'LIMIT_FILE_SIZE') {
    status = 422; code = 'VALIDATION_ERROR'
    // 与公开配置 /api/ref/config 及前端附件提示同源，明确告知当前上限
    message = `文件大小超过系统配置的上限（${configNumber('uploadMaxSizeMb', 20)}MB）`
  } else if (err && err.code === 'LIMIT_UNEXPECTED_FILE') {
    status = 422; code = 'VALIDATION_ERROR'; message = '一次只能上传一个文件'
  }

  // 不打印敏感信息：仅记录方法、路径、状态码、错误码
  console.error(`[ERROR] ${req.method} ${req.path} status=${status} code=${code} msg=${message}`)
  if (res.headersSent) return next(err)
  res.status(status).json({ code, message, data: details })
}
