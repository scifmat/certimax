// 统一响应结构 { code, message, data } 与业务错误类型。
export class AppError extends Error {
  constructor(status, code, message, details = null) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

export const ok = (res, data = null, message = 'ok') => res.status(200).json({ code: 0, message, data })

export const fail = (res, status, code, message, details = null) =>
  res.status(status).json({ code, message, data: details })

// 常用错误
export const Err = {
  badRequest: (msg = '请求格式错误') => new AppError(400, 'BAD_REQUEST', msg),
  unauthorized: (msg = '未登录或会话失效') => new AppError(401, 'UNAUTHORIZED', msg),
  passwordChangeRequired: () => new AppError(403, 'PASSWORD_CHANGE_REQUIRED', '首次登录必须先修改密码'),
  forbidden: (msg = '无权限') => new AppError(403, 'FORBIDDEN', msg),
  notFound: (msg = '资源不存在') => new AppError(404, 'NOT_FOUND', msg),
  conflict: (msg = '操作冲突') => new AppError(409, 'CONFLICT', msg),
  validation: (msg = '字段校验失败', details = null) => new AppError(422, 'VALIDATION_ERROR', msg, details),
  tooMany: (msg = '操作过于频繁，请稍后再试') => new AppError(429, 'RATE_LIMITED', msg),
  internal: (msg = '服务内部错误') => new AppError(500, 'INTERNAL_ERROR', msg)
}
