// QA 报告 P2-01/03/05 与 D-02 回归：台账筛选、变更历史、通知正文、导入部门默认。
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
      return { status: r.status, data: (await r.json().catch(() => null))?.data }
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
  await login(admin, 'admin', INIT_PWD, 'QaP2@Root2026!')
  const me = (await admin.req('/api/auth/me')).data
  const today = new Date().toISOString().slice(0, 10)
  const mk = async (name, extra = {}) => (await admin.req('/api/credentials', { method: 'POST', body: {
    category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name,
    owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: addDays(today, 400), tags: ['qa'], ...extra
  } })).data.id

  // P2-01 台账筛选
  const target = await mk('P2筛选目标', { custodian_user_id: me.id, account_owner_user_id: me.id, is_long_term: true, expiry_date: null, tags: ['特殊标签'] })
  const other = await mk('P2筛选其他', { tags: [] })
  const byCust = await admin.req('/api/credentials?custodian_user_id=' + me.id + '&pageSize=100')
  ck('P2-01 保管人筛选', byCust.data.items.some((c) => c.id === target) && !byCust.data.items.some((c) => c.id === other), `total=${byCust.data.total}`)
  const byAccount = await admin.req('/api/credentials?account_owner_user_id=' + me.id + '&pageSize=100')
  ck('P2-01 账号责任人筛选', byAccount.data.items.some((c) => c.id === target), `total=${byAccount.data.total}`)
  const byLong = await admin.req('/api/credentials?is_long_term=true&pageSize=100')
  ck('P2-01 长期有效筛选', byLong.data.items.some((c) => c.id === target) && !byLong.data.items.some((c) => c.id === other), `total=${byLong.data.total}`)
  const byTags = await admin.req('/api/credentials?tags=' + encodeURIComponent('特殊标签') + '&pageSize=100')
  ck('P2-01 标签筛选', byTags.data.items.some((c) => c.id === target), `total=${byTags.data.total}`)
  const byRange = await admin.req('/api/credentials?expiry_from=' + addDays(today, 399) + '&expiry_to=' + addDays(today, 401) + '&pageSize=100')
  ck('P2-01 到期日范围筛选', byRange.data.items.some((c) => c.id === other), `total=${byRange.data.total}`)
  await admin.req(`/api/credentials/${other}/silence`, { method: 'POST', body: { until: addDays(today, 10), reason: 'P2测试' } })
  const bySilence = await admin.req('/api/credentials?is_silenced=true&pageSize=100')
  ck('P2-01 静默筛选', bySilence.data.items.some((c) => c.id === other), `total=${bySilence.data.total}`)

  // P2-03 变更历史
  const logs = await admin.req(`/api/credentials/${other}/change-logs`)
  ck('P2-03 变更人姓名', (logs.data || []).some((l) => l.changed_by_name === me.name), JSON.stringify(logs.data || []).slice(0, 180))
  ck('P2-03 来源为 RENEWAL 无变化记录已过滤', !(logs.data || []).some((l) => l.old_value === l.new_value && l.field_name !== '_create'))

  // P2-05 通知正文可读性
  const near = await mk('P2通知凭证', { expiry_date: addDays(today, 5) })
  db.prepare('DELETE FROM notifications WHERE credential_id = ?').run(near)
  runAlertComputation(today)
  const body = db.prepare('SELECT body FROM notifications WHERE credential_id = ? LIMIT 1').get(near)?.body || ''
  ck('P2-05 通知正文含中文分类与归属人姓名', body.includes('资质证照') && body.includes(me.name), body.slice(0, 120))
  ck('P2-05 通知正文无枚举码/数字ID', !body.includes('QUALIFICATION') && !/归属人：\d+$/m.test(body))

  // D-02 导入部门非必填，留空取归属人部门
  const tplRes = await fetch(BASE + '/api/import-export/template', { headers: { Cookie: admin.cookie, 'X-Requested-With': 'XMLHttpRequest' } })
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(await tplRes.arrayBuffer()))
  const headers = wb.worksheets[0].getRow(1).values.slice(1).map(String)
  const L = (h) => headers.find((x) => x === h)
  const w = new ExcelJS.Workbook(); const ws = w.addWorksheet('凭证导入')
  ws.columns = headers.map((h) => ({ header: h, key: h, width: 18 }))
  ws.addRow({
    [L('凭证名称')]: 'D02无部门凭证', [L('一级分类')]: '资质证照', [L('二级分类')]: '经营资质',
    [L('归属人')]: me.name, [L('到期日期')]: addDays(today, 500), [L('长期有效')]: '否'
  })
  const buf = await w.xlsx.writeBuffer()
  const fd = new FormData()
  fd.append('file', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'd02.xlsx')
  const vr = await fetch(BASE + '/api/import-export/validate', { method: 'POST', headers: { Cookie: admin.cookie, 'X-Requested-With': 'XMLHttpRequest' }, body: fd })
  const vjson = await vr.json()
  ck('D-02 归属部门留空可通过校验', vr.status === 200 && vjson.data.okCount === 1, JSON.stringify(vjson.data?.errorRows || []).slice(0, 180))
  const cr = await admin.req('/api/import-export/confirm', { method: 'POST', body: { batchId: vjson.data.batchId } })
  ck('D-02 确认导入成功', cr.status === 200 && cr.data.success === 1)
  const imported = db.prepare("SELECT owner_dept_id FROM credentials WHERE name='D02无部门凭证'").get()
  ck('D-02 默认取归属人部门', imported?.owner_dept_id === me.dept.id, `${imported?.owner_dept_id}`)

  console.log(`\nP2/D-02 回归结果：${pass} passed / ${fail} failed`)
  if (fail) process.exitCode = 1
}
run().catch((e) => { console.error('测试异常', e); process.exit(1) })
