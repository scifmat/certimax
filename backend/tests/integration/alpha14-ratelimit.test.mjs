// Alpha 14 登录限流回归（后端集成）：429 文案含等待秒数、Retry-After 与 body 同源、等待后恢复。
// 本场景后端以 CERTIMAX_LOGIN_RATE_LIMIT=2、CERTIMAX_LOGIN_RATE_WINDOW_MS=3000 启动，避免长等待。
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000'
let pass = 0, fail = 0
const ck = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('ok  ', name, detail ? '→ ' + detail : '') }
  else { fail++; console.log('FAIL', name, detail ? '→ ' + detail : '') }
}
async function loginReq(password) {
  const res = await fetch(BASE + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ account: 'admin', password })
  })
  return { status: res.status, retryAfter: res.headers.get('retry-after'), json: await res.json().catch(() => null) }
}

async function run() {
  const first = await loginReq('Wrong@Pass123!')
  ck('首次错误密码返回 401（非限流）', first.status === 401 && !first.json?.message?.includes('频繁'), `${first.status} ${first.json?.message}`)
  const limited = await loginReq('Wrong@Pass123!')
  const retryHeader = Number(limited.retryAfter)
  const retryBody = limited.json?.data?.retryAfterSeconds
  ck('P3-05 触发登录限流返回 429', limited.status === 429, `status=${limited.status}`)
  ck('P3-05 429 文案含等待秒数', /\d+\s*秒后再试/.test(String(limited.json?.message || '')), limited.json?.message)
  ck('P3-05 Retry-After 头与 body retryAfterSeconds 同源', Number.isInteger(retryHeader) && retryHeader >= 1 && retryHeader === retryBody,
    `header=${retryHeader} body=${retryBody}`)
  await new Promise((r) => setTimeout(r, (retryHeader || 3) * 1000 + 400))
  const recovered = await loginReq(process.env.INIT_ADMIN_PASSWORD || 'Init@Pass2026!X')
  ck('P3-05 等待后登录恢复（账号锁定策略由 alpha13 回归覆盖）', recovered.status === 200, `status=${recovered.status} ${recovered.json?.message}`)
  console.log(`\n==== Alpha 14 登录限流回归：${pass} passed, ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
}
run().catch((e) => { console.error('测试异常：', e.stack); process.exit(1) })
