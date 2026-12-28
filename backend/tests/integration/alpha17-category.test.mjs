// Alpha 17 后端集成：分类与扩展字段增强（010 迁移、费用元→分→元、IP 两类、key_custody、
// mfa_enabled、THIRD_PARTY 兼容、前缀移除、导入模板兼容、编辑/批量换分类校验与文案中文化）。
import ExcelJS from 'exceljs'
import { getDb, nowISO } from '../../src/db/index.js'
import { CURRENCIES, CHANGE_LOG_FIELDS, CATEGORY_LABEL } from '../../src/modules/credentials/constants.js'

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000'
const INIT_PWD = process.env.INIT_ADMIN_PASSWORD || 'Init@Pass2026!X'
let pass = 0, fail = 0
const ck = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('ok  ', name, detail ? '→ ' + detail : '') }
  else { fail++; console.log('FAIL', name, detail ? '→ ' + detail : '') }
}
function makeClient() {
  let cookie = ''
  return {
    get cookie() { return cookie },
    async req(path, { method = 'GET', body, headers = {} } = {}) {
      const h = { 'X-Requested-With': 'XMLHttpRequest', ...headers }
      if (body !== undefined && !(body instanceof FormData)) h['Content-Type'] = 'application/json'
      if (cookie) h.Cookie = cookie
      const res = await fetch(BASE + path, { method, headers: h, body: body !== undefined ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined })
      const sc = res.headers.get('set-cookie')
      if (sc) { const m = sc.match(/certimax_session=([^;]+)/); if (m) cookie = `certimax_session=${m[1]}` }
      const out = { status: res.status, json: await res.json().catch(() => null), raw: res }
      Object.defineProperty(out, 'data', { get: () => out.json?.data })
      return out
    }
  }
}
async function login(client, account, password, newPwd) {
  let r = await client.req('/api/auth/login', { method: 'POST', body: { account, password } })
  if (r.status === 200 && r.json.data?.mustChangePassword) {
    await client.req('/api/auth/change-password', { method: 'POST', body: { oldPassword: password, newPassword: newPwd, confirmPassword: newPwd } })
    r = await client.req('/api/auth/login', { method: 'POST', body: { account, password: newPwd } })
  }
  return r
}
const today = new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10)
const sheetValues = (wb, index = 0) => {
  const ws = wb.worksheets[index]
  const rows = []
  ws.eachRow((row) => rows.push((row.values || []).slice(1)))
  return rows
}
async function uploadXlsx(client, wb, fileName = 'alpha17.xlsx') {
  const buf = await wb.xlsx.writeBuffer()
  const fd = new FormData()
  fd.append('file', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fileName)
  return client.req('/api/import-export/validate', { method: 'POST', body: fd })
}

async function run() {
  const db = getDb()
  const admin = makeClient()
  ck('admin 登录', (await login(admin, 'admin', INIT_PWD, 'A17Root@2026!X')).status === 200)
  const me = (await admin.req('/api/auth/me')).json.data
  const base = (category, subcategory, name, extra = {}) => ({
    category, subcategory, name, owner_user_id: me.id, owner_dept_id: me.dept.id,
    expiry_date: today, ...extra
  })
  const mk = (body) => admin.req('/api/credentials', { method: 'POST', body })
  const get = (id) => admin.req(`/api/credentials/${id}`)

  // ---------- 010 迁移与枚举一致性 ----------
  ck('010_category_extension 迁移已应用', !!db.prepare("SELECT 1 FROM schema_migrations WHERE version='010_category_extension'").get())
  const cols = new Set(db.prepare('PRAGMA table_info(credentials)').all().map((r) => r.name))
  const newCols = ['key_custody', 'ip_registration_no', 'ip_type', 'right_holder', 'jurisdiction', 'licensor_name', 'license_scope', 'license_region']
  ck('010 新增 8 个结构化列', newCols.every((c) => cols.has(c)), newCols.join(','))
  ck('ext_json/password_secret_id 列保留但未启用', cols.has('ext_json') && cols.has('password_secret_id'))
  db.prepare("DELETE FROM schema_migrations WHERE version='010_category_extension'").run()
  const { runMigrations } = await import('../../scripts/migrate.js')
  const mig = await runMigrations({ backup: false })
  const colsAfter = db.prepare('PRAGMA table_info(credentials)').all().map((r) => r.name)
  ck('010 迁移幂等复跑（无重复列、无报错）', mig.applied.includes('010_category_extension.sql') && colsAfter.length === cols.size,
    `applied=${mig.applied.join(',')} cols=${colsAfter.length}`)
  ck('CURRENCIES 前后端统一（含其他）', CURRENCIES.join(',') === 'CNY,USD,EUR,其他', CURRENCIES.join(','))
  ck('CHANGE_LOG_FIELDS 含 010 新增字段', newCols.every((c) => CHANGE_LOG_FIELDS.includes(c)))
  ck('一级分类标签无 A/B/C/D 前缀', Object.values(CATEGORY_LABEL).every((v) => !/^[A-D]\.\s/.test(v)) && CATEGORY_LABEL.INTELLECTUAL_PROPERTY === '知识产权与授权许可')

  // ---------- 费用元→分→元全链路 ----------
  const costCred = await mk(base('CA', 'ORG_CA', 'A17费用CA', {
    ca_brand: 'CFCA', certificate_serial: 'A17-SN-001', cost: 1200.50, cost_currency: 'CNY'
  }))
  ck('新建费用按元输入落库为整数分', costCred.status === 200 && db.prepare('SELECT cost_cents FROM credentials WHERE id=?').get(costCred.data.id).cost_cents === 120050,
    `status=${costCred.status} cost_cents=${db.prepare('SELECT cost_cents FROM credentials WHERE id=?').get(costCred.data?.id || 0)?.cost_cents}`)
  const costId = costCred.data?.id
  const upd = await admin.req(`/api/credentials/${costId}`, { method: 'PUT', body: { cost: 880, updated_at: costCred.data.updated_at } })
  ck('编辑费用按元换算为分', upd.status === 200 && db.prepare('SELECT cost_cents FROM credentials WHERE id=?').get(costId).cost_cents === 88000)
  const badCost = await mk(base('CA', 'ORG_CA', 'A17非法费用', { ca_brand: 'CFCA', certificate_serial: 'A17-SN-BAD', cost: 12.345 }))
  ck('三位小数费用被拒', badCost.status === 422, JSON.stringify(badCost.json?.data || ''))

  // ---------- 单条编辑换分类清字段 + 新分类必填 ----------
  const swap = await mk(base('QUALIFICATION', 'BIZ_QUALIFICATION', 'A17换分类凭证', {
    certificate_number: 'A17-CERT-1', original_location: '档案柜 A-1'
  }))
  const swapId = swap.data.id
  const badSwap = await admin.req(`/api/credentials/${swapId}`, { method: 'PUT', body: {
    category: 'PLATFORM', subcategory: 'GOV_PLATFORM', updated_at: swap.data.updated_at
  } })
  ck('单条编辑换分类缺新分类必填被拒且文案中文化',
    badSwap.status === 422 && JSON.stringify(badSwap.json?.data || {}).includes('平台名称为必填项'),
    JSON.stringify(badSwap.json?.data || ''))
  const stillOld = db.prepare('SELECT category,certificate_number FROM credentials WHERE id=?').get(swapId)
  ck('换分类失败时旧字段未清空', stillOld.category === 'QUALIFICATION' && stillOld.certificate_number === 'A17-CERT-1')
  const okSwap = await admin.req(`/api/credentials/${swapId}`, { method: 'PUT', body: {
    category: 'PLATFORM', subcategory: 'GOV_PLATFORM', updated_at: swap.data.updated_at,
    platform_name: 'A17平台', account_identifier: 'a17_swap_acct', account_type: '主账号',
    permission_level: '高', account_owner_user_id: me.id
  } })
  const rowSwap = db.prepare('SELECT category,certificate_number,original_location,mfa_enabled FROM credentials WHERE id=?').get(swapId)
  ck('单条编辑换分类成功且清空不适用扩展字段',
    okSwap.status === 200 && rowSwap.category === 'PLATFORM' && rowSwap.certificate_number === null && rowSwap.original_location === null,
    JSON.stringify(rowSwap))
  ck('mfa_enabled 非必填（默认 0）', rowSwap.mfa_enabled === 0)
  const swapLogs = await admin.req(`/api/credentials/${swapId}/change-logs`)
  ck('换分类清空字段写变更历史',
    swapLogs.status === 200 && swapLogs.json.data.some((l) => l.field_name === '证照编号' && l.new_value === '（空）'))

  // ---------- 批量改分类后校验 ----------
  const b1 = await mk(base('QUALIFICATION', 'BIZ_QUALIFICATION', 'A17批量1', { certificate_number: 'B1' }))
  const b2 = await mk(base('QUALIFICATION', 'BIZ_QUALIFICATION', 'A17批量2', { certificate_number: 'B2' }))
  const badBatch = await admin.req('/api/credentials/batch/edit', { method: 'POST', body: {
    ids: [b1.data.id, b2.data.id], category: 'PLATFORM', subcategory: 'GOV_PLATFORM'
  } })
  ck('批量改分类缺必填整批拒绝（422 且中文文案）',
    badBatch.status === 422 && JSON.stringify(badBatch.json).includes('平台名称为必填项'),
    JSON.stringify(badBatch.json?.data || ''))
  ck('批量改分类失败后两条均未改',
    db.prepare('SELECT COUNT(*) n FROM credentials WHERE id IN (?,?) AND category=?').get(b1.data.id, b2.data.id, 'QUALIFICATION').n === 2)
  const okBatch = await admin.req('/api/credentials/batch/edit', { method: 'POST', body: {
    ids: [b1.data.id, b2.data.id], category: 'INTELLECTUAL_PROPERTY', subcategory: 'IP_RIGHT'
  } })
  ck('批量改分类到 IP 权利证书需补必填后成功',
    okBatch.status === 422 && JSON.stringify(okBatch.json).includes('注册/申请/授权编号为必填项'),
    JSON.stringify(okBatch.json?.data || ''))
  const okBatch2 = await admin.req('/api/credentials/batch/edit', { method: 'POST', body: {
    ids: [b1.data.id], category: 'INTELLECTUAL_PROPERTY', subcategory: 'IP_RIGHT',
    ip_registration_no: 'IP-BATCH-1', ip_type: '商标'
  } })
  ck('批量改分类补齐必填成功且清空旧字段',
    okBatch2.status === 200 && db.prepare('SELECT category,certificate_number,ip_registration_no FROM credentials WHERE id=?').get(b1.data.id).certificate_number === null)

  // ---------- IP 两类新建/校验/详情/筛选/导出 ----------
  const ipBad = await mk(base('INTELLECTUAL_PROPERTY', 'IP_RIGHT', 'A17缺IP编号'))
  ck('IP_RIGHT 缺注册/申请编号与类型被拒（中文文案）',
    ipBad.status === 422 && JSON.stringify(ipBad.json?.data || {}).includes('注册/申请/授权编号为必填项'),
    JSON.stringify(ipBad.json?.data || ''))
  const ipRight = await mk(base('INTELLECTUAL_PROPERTY', 'IP_RIGHT', 'A17商标注册证', {
    ip_registration_no: 'TM-2026-001', ip_type: '商标', right_holder: 'CertiMax科技', jurisdiction: '中国'
  }))
  ck('IP_RIGHT 新建成功', ipRight.status === 200, JSON.stringify(ipRight.json?.data || ''))
  const ipRightDetail = await get(ipRight.data?.id)
  ck('IP_RIGHT 详情含分类中文名与扩展字段',
    ipRightDetail.status === 200 && ipRightDetail.data.categoryLabel === '知识产权与授权许可' && ipRightDetail.data.right_holder === 'CertiMax科技')
  const licBad = await mk(base('INTELLECTUAL_PROPERTY', 'LICENSE_GRANT', 'A17缺授权内容'))
  ck('LICENSE_GRANT 缺许可方/授权内容被拒（中文文案）',
    licBad.status === 422 && JSON.stringify(licBad.json?.data || {}).includes('许可方为必填项'),
    JSON.stringify(licBad.json?.data || ''))
  const lic = await mk(base('INTELLECTUAL_PROPERTY', 'LICENSE_GRANT', 'A17品牌授权书', {
    licensor_name: '品牌方', license_scope: '线上展示与销售', license_region: '中国大陆'
  }))
  ck('LICENSE_GRANT 新建成功', lic.status === 200, JSON.stringify(lic.json?.data || ''))
  const ipFilter = await admin.req('/api/credentials?category=INTELLECTUAL_PROPERTY&subcategory=IP_RIGHT')
  ck('IP 分类筛选生效', ipFilter.status === 200 && ipFilter.json.data.items.some((x) => x.id === ipRight.data?.id))
  const ipSearch = await admin.req('/api/credentials?keyword=' + encodeURIComponent('CertiMax科技'))
  ck('IP 权利人关键字搜索命中', ipSearch.status === 200 && ipSearch.json.data.items.some((x) => x.id === ipRight.data?.id))

  // ---------- key_custody 条件必填与 private_key_location 规则 ----------
  const caNoKey = await mk(base('CA', 'SSL_TLS', 'A17无私钥CA', {
    ca_brand: 'DigiCert', certificate_serial: 'A17-SSL-1', covered_domains: 'a.example.com'
  }))
  ck('CA 未声明私钥保管方式时 private_key_location 非必填', caNoKey.status === 200, JSON.stringify(caNoKey.json?.data || ''))
  const keySelfBad = await mk(base('CA', 'ORG_CA', 'A17自管缺位置', {
    ca_brand: 'CFCA', certificate_serial: 'A17-K-1', key_custody: '自管'
  }))
  ck('key_custody=自管 缺私钥存放位置被拒（中文文案）',
    keySelfBad.status === 422 && JSON.stringify(keySelfBad.json?.data || {}).includes('私钥存放位置为必填项'),
    JSON.stringify(keySelfBad.json?.data || ''))
  const keySelfOk = await mk(base('CA', 'ORG_CA', 'A17自管有位置', {
    ca_brand: 'CFCA', certificate_serial: 'A17-K-2', key_custody: '自管', private_key_location: 'HSM-02'
  }))
  ck('key_custody=自管 填位置后成功', keySelfOk.status === 200)
  const keyHosted = await mk(base('CA', 'ORG_CA', 'A17托管CA', {
    ca_brand: 'CFCA', certificate_serial: 'A17-K-3', key_custody: '第三方托管'
  }))
  ck('key_custody=第三方托管 无需私钥位置', keyHosted.status === 200)
  const keyBadEnum = await mk(base('CA', 'ORG_CA', 'A17非法保管方式', {
    ca_brand: 'CFCA', certificate_serial: 'A17-K-4', key_custody: '未知'
  }))
  ck('key_custody 非法枚举被拒', keyBadEnum.status === 422)
  const pinBad = await mk(base('CA', 'ORG_CA', 'A17PIN明文', {
    ca_brand: 'CFCA', certificate_serial: 'A17-K-5', pin_password_hint: '12345678'
  }))
  ck('CA PIN 明文拦截仍生效', pinBad.status === 422)

  // ---------- 导入导出、旧模板兼容、旧分类名与费用列 ----------
  const tplRes = await fetch(BASE + '/api/import-export/template', { headers: { Cookie: admin.cookie, 'X-Requested-With': 'XMLHttpRequest' } })
  ck('导入模板可下载', tplRes.status === 200)
  const tplWb = new ExcelJS.Workbook()
  await tplWb.xlsx.load(Buffer.from(await tplRes.arrayBuffer()))
  const tplRows = sheetValues(tplWb, 0)
  const headers = tplRows[0]
  const headerIdx = Object.fromEntries(headers.map((h, i) => [h, i]))
  ck('模板仅追加新列（含私钥保管方式与 IP 字段）',
    ['私钥保管方式', '注册/申请/授权编号', '知识产权/许可类型', '权利人', '许可方', '授权内容'].every((h) => h in headerIdx),
    `列数=${headers.length}`)
  const enumRows = sheetValues(tplWb, 2).flat().join(' | ')
  const helpRows = sheetValues(tplWb, 1).flat().join(' | ')
  ck('模板枚举页无 A/B/C/D 前缀且含新分类与合并说明',
    enumRows.includes('知识产权与授权许可') && enumRows.includes('已合并到业务 / 云平台') && !/A\.\s*资质证照/.test(enumRows))
  ck('模板填写说明费用列注明“元”', helpRows.includes('单位：元'))

  const mkRow = (values) => {
    const arr = new Array(headers.length).fill('')
    for (const [k, v] of Object.entries(values)) arr[headerIdx[k]] = v
    return arr
  }
  const oldTplHeaders = headers.filter((h) => !newCols.some((c) => ({ key_custody: '私钥保管方式', ip_registration_no: '注册/申请/授权编号', ip_type: '知识产权/许可类型', right_holder: '权利人', jurisdiction: '国家/地区', licensor_name: '许可方', license_scope: '授权内容', license_region: '授权地域' })[c] === h))
  const oldWb = new ExcelJS.Workbook()
  const oldWs = oldWb.addWorksheet('凭证导入')
  oldWs.addRow(oldTplHeaders)
  const oldIdx = Object.fromEntries(oldTplHeaders.map((h, i) => [h, i]))
  const oldRow = new Array(oldTplHeaders.length).fill('')
  for (const [k, v] of Object.entries({
    '凭证名称': 'A17旧模板凭证', '一级分类': 'A. 资质证照', '二级分类': '体系认证',
    '归属人': '系统管理员', '到期日期': today, '长期有效': '否'
  })) oldRow[oldIdx[k]] = v
  oldWs.addRow(oldRow)
  const oldVal = await uploadXlsx(admin, oldWb, '旧模板.xlsx')
  ck('旧模板（少 8 列 + A. 前缀 + 旧二级名）仍可校验通过',
    oldVal.status === 200 && oldVal.json.data.okCount === 1,
    JSON.stringify(oldVal.json?.data?.errorRows || oldVal.json?.message || ''))
  if (oldVal.status === 200 && oldVal.json.data.okCount === 1) {
    const confirmed = await admin.req('/api/import-export/confirm', { method: 'POST', body: { batchId: oldVal.json.data.batchId } })
    ck('旧模板确认导入成功且映射为 SYSTEM_CERT/QUALIFICATION',
      confirmed.status === 200 && !!db.prepare("SELECT 1 FROM credentials WHERE name='A17旧模板凭证' AND category='QUALIFICATION' AND subcategory='SYSTEM_CERT'").get())
  }

  const impWb = new ExcelJS.Workbook()
  const impWs = impWb.addWorksheet('凭证导入')
  impWs.addRow(headers)
  impWs.addRow(mkRow({
    '凭证名称': 'A17导入费用CA', '一级分类': 'CA 数字证书', '二级分类': '机构 / 企业 CA',
    '归属人': '系统管理员', '到期日期': today, '长期有效': '否',
    'CA品牌': 'CFCA', '证书序列号': 'A17-IMP-1', '费用': '66.66', '私钥保管方式': '无私钥'
  }))
  impWs.addRow(mkRow({
    '凭证名称': 'A17导入三方账号', '一级分类': '平台账号凭据', '二级分类': '第三方服务账号',
    '归属人': '系统管理员', '到期日期': today, '长期有效': '否',
    '平台名称': 'A17合并平台', '账号/登录名': 'a17_merge_acct', '账号类型': '主账号',
    '账号责任人': '系统管理员', '权限级别': '高'
  }))
  impWs.addRow(mkRow({
    '凭证名称': 'A17导入IP', '一级分类': '知识产权与授权许可', '二级分类': '权利证书',
    '归属人': '系统管理员', '到期日期': today, '长期有效': '否',
    '注册/申请/授权编号': 'PAT-2026-01', '知识产权/许可类型': '专利', '权利人': 'A17权利人'
  }))
  impWs.addRow(mkRow({
    '凭证名称': 'A17非法费用行', '一级分类': 'CA 数字证书', '二级分类': '机构 / 企业 CA',
    '归属人': '系统管理员', '到期日期': today, '长期有效': '否',
    'CA品牌': 'CFCA', '证书序列号': 'A17-IMP-BAD', '费用': '12.345'
  }))
  const impVal = await uploadXlsx(admin, impWb, 'alpha17导入.xlsx')
  ck('导入校验通过 3 行、非法费用 1 行报错',
    impVal.status === 200 && impVal.json.data.okCount === 3 && impVal.json.data.errorCount === 1,
    `${impVal.json?.data?.okCount}/${impVal.json?.data?.errorCount} ${JSON.stringify(impVal.json?.data?.errorRows || '')}`)
  if (impVal.status === 200 && impVal.json.data.okCount === 3) {
    const c = await admin.req('/api/import-export/confirm', { method: 'POST', body: { batchId: impVal.json.data.batchId } })
    ck('导入确认成功', c.status === 200 && c.json.data.success === 3)
    const rowImp = db.prepare("SELECT cost_cents FROM credentials WHERE name='A17导入费用CA'").get()
    ck('导入费用按元换算为分（66.66 → 6666）', rowImp?.cost_cents === 6666, JSON.stringify(rowImp))
    const rowMerge = db.prepare("SELECT subcategory FROM credentials WHERE name='A17导入三方账号'").get()
    ck('导入旧名称“第三方服务账号”映射到 BIZ_CLOUD', rowMerge?.subcategory === 'BIZ_CLOUD', JSON.stringify(rowMerge))
  }

  const exp = await fetch(BASE + '/api/import-export/export', { headers: { Cookie: admin.cookie, 'X-Requested-With': 'XMLHttpRequest' } })
  ck('导出接口成功', exp.status === 200)
  const expWb = new ExcelJS.Workbook()
  await expWb.xlsx.load(Buffer.from(await exp.arrayBuffer()))
  const expRows = sheetValues(expWb, 0)
  const expHeaders = expRows[0]
  const expIdx = Object.fromEntries(expHeaders.map((h, i) => [h, i]))
  const findExpRow = (name) => expRows.slice(1).find((r) => r[expIdx['凭证名称']] === name)
  ck('导出含 IP 专属列与私钥保管方式列',
    ['私钥保管方式', '注册/申请/授权编号', '权利人', '许可方', '授权内容'].every((h) => h in expIdx))
  const costExp = findExpRow('A17导入费用CA')
  ck('导出费用按元展示（6666 分 → 66.66）', costExp?.[expIdx['费用']] === '66.66', String(costExp?.[expIdx['费用']]))
  const ipExp = findExpRow('A17导入IP')
  ck('导出含 IP 数据且分类无前缀',
    ipExp?.[expIdx['注册/申请/授权编号']] === 'PAT-2026-01' && ipExp?.[expIdx['一级分类']] === '知识产权与授权许可',
    JSON.stringify(ipExp))
  const detailCost = await get(db.prepare("SELECT id FROM credentials WHERE name='A17导入费用CA'").get()?.id)
  ck('详情 API 返回 cost_cents（前端按 /100 显示元+币种）', detailCost.status === 200 && detailCost.data.cost_cents === 6666)

  // ---------- THIRD_PARTY 历史数据展示 ----------
  const now = nowISO()
  const legacyId = Number(db.prepare(`INSERT INTO credentials
    (category,subcategory,name,owner_user_id,owner_dept_id,lifecycle,is_long_term,tags,cost_currency,created_by,created_at,updated_by,updated_at)
    VALUES ('PLATFORM','THIRD_PARTY','A17历史三方账号',?,?,'ACTIVE',0,'[]','CNY',?,?,?,?)`)
    .run(me.id, me.dept.id, me.id, now, me.id, now).lastInsertRowid)
  const legacyDetail = await get(legacyId)
  ck('THIRD_PARTY 历史记录保留原 code 与原中文名显示',
    legacyDetail.status === 200 && legacyDetail.data.subcategory === 'THIRD_PARTY' && legacyDetail.data.subcategoryLabel === '第三方服务账号'
    && legacyDetail.data.categoryLabel === '平台账号凭据')
  const legacyList = await admin.req('/api/credentials?category=PLATFORM&keyword=A17历史三方账号')
  ck('THIRD_PARTY 历史记录仍可在 PLATFORM 分类下筛选', legacyList.status === 200 && legacyList.json.data.items.some((x) => x.id === legacyId))

  // ---------- 预警通知文案无前缀 ----------
  const near = await mk(base('INTELLECTUAL_PROPERTY', 'IP_RIGHT', 'A17即将到期IP', {
    ip_registration_no: 'TM-NEAR-1', ip_type: '商标',
    expiry_date: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10)
  }))
  const alertRun = await admin.req('/api/alerts/run', { method: 'POST' })
  const notif = db.prepare('SELECT body FROM notifications WHERE credential_id=? ORDER BY id DESC LIMIT 1').get(near.data?.id)
  ck('预警通知含中文分类且无 A/B/C/D 前缀',
    alertRun.status === 200 && notif && notif.body.includes('分类：知识产权与授权许可') && !/分类：[A-D]\./.test(notif.body),
    notif ? notif.body.split('\n')[1] : 'no notification')

  console.log(`\n==== Alpha 17 分类与扩展字段集成回归：${pass} passed / ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
}

run().catch((e) => { console.error(e); process.exit(1) })
