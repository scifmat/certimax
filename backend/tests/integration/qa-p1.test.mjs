// QA 报告 P1-01..07 回归：筛选/归档/导出/通知类型/详情字段/中文文件名。
import ExcelJS from 'exceljs'
import { getDb } from '../../src/db/index.js'
import { runAlertComputation } from '../../src/modules/alerts/service.js'
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000'
const INIT_PWD = process.env.INIT_ADMIN_PASSWORD || 'Init@Pass2026!X'
let pass = 0, fail = 0
const ck = (n, c, d = '') => { if (c) { pass++; console.log('ok  ', n, d ? '→ ' + d : '') } else { fail++; console.log('FAIL', n, d ? '→ ' + d : '') } }
function client() {
  let cookie = ''
  return {
    get cookie() { return cookie },
    async req(path, { method = 'GET', body } = {}) {
      const h = { 'X-Requested-With': 'XMLHttpRequest' }
      if (body !== undefined) h['Content-Type'] = 'application/json'
      if (cookie) h.Cookie = cookie
      const r = await fetch(BASE + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined })
      const sc = r.headers.get('set-cookie'); if (sc) { const m = sc.match(/certimax_session=([^;]+)/); if (m) cookie = `certimax_session=${m[1]}` }
      return { status: r.status, data: (await r.json().catch(() => null))?.data, message: (await r.json().catch(() => null))?.message }
    }
  }
}
async function login(c, account, password, np) {
  let r = await c.req('/api/auth/login', { method: 'POST', body: { account, password } })
  if (r.status === 200) {
    const me = await (await fetch(BASE + '/api/auth/me', { headers: { Cookie: c.cookie } })).json()
    if (me.data?.mustChangePassword) {
      await c.req('/api/auth/change-password', { method: 'POST', body: { oldPassword: password, newPassword: np, confirmPassword: np } })
      r = await c.req('/api/auth/login', { method: 'POST', body: { account, password: np } })
    }
  }
  return r
}
const addDays = (s, n) => { const d = new Date(Date.parse(s + 'T00:00:00Z')); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

async function run() {
  const db = getDb()
  const admin = client()
  await login(admin, 'admin', INIT_PWD, 'QaP1@Root2026!')
  const me = (await admin.req('/api/auth/me')).data
  const dept = me.dept.id
  const today = new Date().toISOString().slice(0, 10)
  const mk = async (name, extra = {}) => (await admin.req('/api/credentials', { method: 'POST', body: {
    category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name,
    owner_user_id: me.id, owner_dept_id: dept, expiry_date: addDays(today, 400), tags: [], ...extra
  } })).data.id

  // P1-02 状态筛选
  const expiredId = await mk('P1已过期', { expiry_date: addDays(today, -3) })
  const expiringId = await mk('P1即将到期', { expiry_date: addDays(today, 10) })
  const st = await admin.req('/api/credentials?displayStatus=EXPIRED&pageSize=100')
  ck('P1-02 状态筛选生效', st.status === 200 && st.data.items.some((c) => c.id === expiredId) && !st.data.items.some((c) => c.id === expiringId),
    `total=${st.data?.total}`)

  // P1-03 含已归档 + 恢复
  await admin.req(`/api/credentials/${expiringId}/archive`, { method: 'POST', body: { reason: 'P1测试归档' } })
  const all = await admin.req('/api/credentials?lifecycle=&pageSize=100')
  ck('P1-03 lifecycle 空串含已归档', all.status === 200 && all.data.items.some((c) => c.id === expiringId), `total=${all.data?.total}`)
  const restored = await admin.req(`/api/credentials/${expiringId}/restore`, { method: 'POST' })
  ck('P1-03 恢复成功', restored.status === 200 && restored.data.lifecycle === 'ACTIVE')

  // P1-04 导出字段完整
  const platformId = await mk('P1平台账号', { category: 'PLATFORM', subcategory: 'GOV_PLATFORM', is_long_term: true, expiry_date: null,
    platform_name: 'P1测试平台', account_identifier: 'p1_account', account_type: '主账号', account_owner_user_id: me.id, permission_level: '高' })
  const certId = await mk('P1证照', { certificate_number: 'P1-CERT-001' })
  const expRes = await fetch(BASE + '/api/import-export/export?ids=' + [platformId, certId].join(','), { headers: { Cookie: admin.cookie, 'X-Requested-With': 'XMLHttpRequest' } })
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(await expRes.arrayBuffer()))
  const rows = []
  wb.worksheets[0].eachRow((row, n) => { if (n === 1) return; const o = {}; row.values.slice(1).forEach((v, i) => { o[wb.worksheets[0].getRow(1).values[i + 1]] = v }); rows.push(o) })
  const p1row = rows.find((r) => r['凭证名称'] === 'P1平台账号')
  const c1row = rows.find((r) => r['凭证名称'] === 'P1证照')
  ck('P1-04 导出平台字段非空且账号已掩码', p1row && p1row['平台名称'] === 'P1测试平台' && !!p1row['账号/登录名'] && p1row['账号/登录名'] !== 'p1_account', JSON.stringify(p1row || {}).slice(0, 200))
  ck('P1-04 导出证照编号非空', c1row && c1row['证照/证书编号'] === 'P1-CERT-001', JSON.stringify(c1row || {}).slice(0, 200))
  ck('P1-04 导出归属人姓名', p1row && p1row['归属人'] === me.name, p1row?.['归属人'])
  ck('P1-04 导出脱敏仍生效', p1row && p1row['密码 / PIN'] === '[已脱敏]')

  // P1-05 通知类型枚举码 + 筛选
  runAlertComputation(new Date().toISOString().slice(0, 10))
  const types = db.prepare('SELECT DISTINCT type FROM notifications').all().map((r) => r.type)
  ck('P1-05 通知类型为枚举码', types.length > 0 && types.every((t) => ['EXPIRY','REVIEW','RENEWAL','SYSTEM'].includes(t)), types.join(','))
  const nf = await admin.req('/api/notifications?type=EXPIRY')
  ck('P1-05 类型筛选命中', nf.status === 200 && nf.data.total > 0, `total=${nf.data?.total}`)
  const nf2 = await admin.req('/api/notifications?type=' + encodeURIComponent('到期预警'))
  ck('P1-05 中文类型筛选不再使用', nf2.status === 200 && nf2.data.total === 0, `total=${nf2.data?.total}`)

  // P1-06 详情字段
  const detail = await admin.req(`/api/credentials/${platformId}`)
  ck('P1-06 详情返回 owner_name', detail.data?.owner_name === me.name, detail.data?.owner_name)
  ck('P1-06 详情返回 owner_dept_name', !!detail.data?.owner_dept_name, detail.data?.owner_dept_name)

  // P1-07 中文文件名
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF', 'utf-8')
  const fd = new FormData()
  fd.append('file', new Blob([pdf], { type: 'application/pdf' }), '中文附件-营业执照.pdf')
  const up = await fetch(BASE + `/api/files/credential/${platformId}`, { method: 'POST', headers: { Cookie: admin.cookie, 'X-Requested-With': 'XMLHttpRequest' }, body: fd })
  const upJson = await up.json()
  ck('P1-07 中文文件名上传成功', up.status === 200, `status=${up.status}`)
  const fname = db.prepare('SELECT file_name FROM credential_files WHERE id = ?').get(upJson.data?.id)?.file_name
  ck('P1-07 文件名无乱码', fname === '中文附件-营业执照.pdf', fname)
  const fileRows = await admin.req(`/api/files/credential/${platformId}`)
  ck('P1-07 附件列表返回原始文件名', JSON.stringify(fileRows.data).includes('中文附件-营业执照.pdf'))

  console.log(`\nP1 回归结果：${pass} passed / ${fail} failed`)
  if (fail) process.exitCode = 1
}
run().catch((e) => { console.error('测试异常', e); process.exit(1) })
