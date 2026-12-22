// Express 4 不自动捕获 async 路由中的 Promise rejection；用此包装转发到错误中间件。
export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next)
  }
}
