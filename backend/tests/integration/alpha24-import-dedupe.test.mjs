// Alpha 24 导入去重回归：导出原样回导不新增、业务键/编号/文件内重复检测、
// 批次统计区分新增/跳过/错误、原子性、平台账号唯一可读提示与模板兼容。
import ExcelJS from 'exceljs'
import { getDb } from '../../src/db/index.js'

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
    async req(url, { method = 'GET', body, headers = {}, raw = false } = {}) {
      const h = { 'X-Requested-With': 'XMLHttpRequest', ...headers }
      if (body !== undefined && !(body instanceof FormData)) h['Content-Type'] = 'application/json'
      if (cookie) h.Cookie = cookie
      const res = await fetch(BASE + url, { method, headers: h, body: body !== undefined ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined })
      const sc = res.headers.get('set-cookie')
      if (sc) { const m = sc.match(/certimax_session=([^;]+)/); if (m) cookie = `certimax_session=${m[1]}` }
      if (raw) return { status: res.status, headers: res.headers, buffer: Buffer.from(await res.arrayBuffer()) }
      return { status: res.status, json: await res.json().catch(() => null) }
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
const credCount = () => getDb().prepare('SELECT COUNT(*) AS n FROM credentials').get().n
const importLogCount = () => getDb().prepare("SELECT COUNT(*) AS n FROM change_logs WHERE change_source='IMPORT'").get().n
const auditImportCount = () => getDb().prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action='IMPORT'").get().n
function addDays(n) { return new Date(Date.now() + n * 86400000).toISOString().slice(0, 10) }
async function uploadWorkbook(client, wb, fileName = 'import.xlsx') {
  const buf = Buffer.from(await wb.xlsx.writeBuffer())
  const fd = new FormData()
  fd.append('file', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fileName)
  return client.req('/api/import-export/validate', { method: 'POST', body: fd })
}
function workbookFromExport(buf) {
  return new Promise(async (resolve) => {
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(buf)
    resolve(wb)
  })
}
function setCell(ws, rowNo, header, value) {
  const headers = (ws.getRow(1).values || []).slice(1)
  const idx = headers.findIndex((h) => h === header)
  if (idx >= 0) ws.getCell(rowNo, idx + 1).value = value
}
function getCell(ws, rowNo, header) {
  const headers = (ws.getRow(1).values || []).slice(1)
  const idx = headers.findIndex((h) => h === header)
  return idx >= 0 ? ws.getCell(rowNo, idx + 1).value : null
}

async function run() {
  const db = getDb()
  const admin = makeClient()
  ck('admin 登录', (await login(admin, 'admin', INIT_PWD, 'A24Root@2026!X')).status === 200)
  const me = (await admin.req('/api/auth/me')).json.data

  // 模板含可选「编号」列与去重说明
  const tpl = await admin.req('/api/import-export/template', { raw: true })
  const tplWb = await workbookFromExport(tpl.buffer)
  const tplHeaders = (tplWb.worksheets[0].getRow(1).values || []).slice(1)
  const helpText = tplWb.worksheets[1].getSheetValues().flat().join(' ')
  ck('模板含可选「编号」列且填写说明注明跳过重复',
    tplHeaders.includes('编号') && helpText.includes('跳过重复'), tplHeaders.slice(-3).join(','))

  // 准备凭证：资质(有编号)、平台账号、CA、IP
  const future = addDays(300)
  const mk = async (body) => {
    const r = await admin.req('/api/credentials', { method: 'POST', body: {
      owner_user_id: me.id, owner_dept_id: me.dept.id, expiry_date: future, ...body
    } })
    if (r.status !== 200) console.log('[debug mk]', r.status, JSON.stringify(r.json))
    return r
  }
  const cQual = (await mk({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A24资质', certificate_number: 'A24-CERT-001' })).json.data
  const cPlat = (await mk({ category: 'PLATFORM', subcategory: 'GOV_PLATFORM', name: 'A24平台账号', is_long_term: 1, expiry_date: null,
    platform_name: 'A24平台', account_identifier: 'a24_user_001', account_type: '主账号', account_owner_user_id: me.id, permission_level: '高' })).json.data
  const cCa = (await mk({ category: 'CA', subcategory: 'ORG_CA', name: 'A24机构CA', ca_brand: 'CFCA', certificate_serial: 'A24-SN-001', key_custody: '无私钥' })).json.data
  const cIp = (await mk({ category: 'INTELLECTUAL_PROPERTY', subcategory: 'IP_RIGHT', name: 'A24专利', ip_registration_no: 'A24-IP-001', ip_type: '专利', right_holder: 'A24权利人' })).json.data
  ck('准备四类凭证', !!cQual && !!cPlat && !!cCa && !!cIp,
    `${cQual?.id}/${cPlat?.id}/${cCa?.id}/${cIp?.id} active=${db.prepare("SELECT COUNT(*) n FROM credentials WHERE lifecycle='ACTIVE'").get().n}`)

  // 1) 导出 → 原样回导：全部重复、不新增、审计与变更历史不变
  const exp = await admin.req('/api/import-export/export', { raw: true })
  const expBuf = exp.buffer
  const wb1 = await workbookFromExport(expBuf)
  const headers = (wb1.worksheets[0].getRow(1).values || []).slice(1)
  ck('导出包含「编号」列', headers.includes('编号'), headers.slice(0, 3).join(','))
  const before = credCount(), logsBefore = importLogCount(), auditBefore = auditImportCount()
  const same = await uploadWorkbook(admin, wb1, '原样回导.xlsx')
  const d1 = same.json.data
  ck('原样回导校验报告全部识别为重复（无新增）',
    same.status === 200 && d1.okCount === 0 && d1.skipCount === d1.total && d1.invalidCount === 0
    && d1.duplicateRows.every((r) => r.reasons[0].startsWith('重复：已存在凭证 #')),
    `total=${d1.total} ok=${d1.okCount} skip=${d1.skipCount} err=${d1.invalidCount}`)
  const errFile = await admin.req(`/api/import-export/errors/staging/${d1.batchId}`, { raw: true })
  const errWb = await workbookFromExport(errFile.buffer)
  const errTypes = errWb.worksheets[0].getSheetValues().flat().join(' ')
  ck('错误明细含「跳过重复」类型与重复原因', errFile.status === 200 && errTypes.includes('跳过重复') && errTypes.includes('重复：已存在凭证 #'))
  const conf1 = await admin.req('/api/import-export/confirm', { method: 'POST', body: { batchId: d1.batchId } })
  ck('全部重复时确认导入拒绝且不产生新数据',
    conf1.status === 422 && credCount() === before && importLogCount() === logsBefore && auditImportCount() === auditBefore,
    `status=${conf1.status} creds ${before}->${credCount()}`)

  // 2) 修改一行名称与到期日、清空另一行编号：新增行正常入库，变更历史=导入
  const wb2 = await workbookFromExport(expBuf)
  const ws2 = wb2.worksheets[0]
  const qualRowNo = (() => {
    for (let i = 2; i <= ws2.rowCount; i++) if (String(getCell(ws2, i, '证照/证书编号')) === 'A24-CERT-001') return i
    return -1
  })()
  ck('导出文件可定位资质行', qualRowNo > 0, `row=${qualRowNo}`)
  setCell(ws2, qualRowNo, '编号', '')
  setCell(ws2, qualRowNo, '证照/证书编号', 'A24-CERT-NEW')
  setCell(ws2, qualRowNo, '凭证名称', 'A24资质-改名新增')
  setCell(ws2, qualRowNo, '到期日期', addDays(500))
  const mixed = await uploadWorkbook(admin, wb2, '部分修改.xlsx')
  const d2 = mixed.json.data
  ck('清空编号并改名/改到期日后识别为新增，其余仍为重复',
    mixed.status === 200 && d2.okCount === 1 && d2.skipCount === d2.total - 1
    && d2.preview[0].name === 'A24资质-改名新增',
    `ok=${d2.okCount} skip=${d2.skipCount} err=${d2.invalidCount}`)
  const conf2 = await admin.req('/api/import-export/confirm', { method: 'POST', body: { batchId: d2.batchId } })
  const newCred = db.prepare("SELECT id FROM credentials WHERE name='A24资质-改名新增'").get()
  const newLog = newCred && db.prepare("SELECT change_source FROM change_logs WHERE credential_id=? AND field_name='_create'").get(newCred.id)
  ck('新增行入库且变更历史来源=导入，其余未重复追加',
    conf2.status === 200 && conf2.json.data.success === 1 && conf2.json.data.skipped === d2.skipCount
    && credCount() === before + 1 && newLog?.change_source === 'IMPORT',
    JSON.stringify(conf2.json.data))
  const batches = (await admin.req('/api/import-export/batches')).json.data
  const lastBatch = batches.find((b) => b.file_name === '部分修改.xlsx')
  ck('批次统计区分新增/跳过重复/错误',
    lastBatch && lastBatch.success_rows === 1 && lastBatch.skipped_rows === d2.skipCount
    && lastBatch.invalid_rows === 0 && lastBatch.total_rows === d2.total,
    JSON.stringify(lastBatch && { total: lastBatch.total_rows, add: lastBatch.success_rows, skip: lastBatch.skipped_rows, err: lastBatch.invalid_rows }))

  // 3) 平台账号重复（清空编号，按 platform_name + account_identifier 识别）
  const platRow = (() => {
    for (let i = 2; i <= ws2.rowCount; i++) if (String(getCell(ws2, i, '凭证名称')) === 'A24平台账号') return i
    return -1
  })()
  ck('导出文件可定位平台账号行', platRow > 0, `row=${platRow}`)
  const wbPlat = await workbookFromExport(expBuf)
  const wsPlat = wbPlat.worksheets[0]
  for (let i = 2; i <= wsPlat.rowCount; i++) setCell(wsPlat, i, '编号', '')
  const platDup = await uploadWorkbook(admin, wbPlat, '平台账号业务键回导.xlsx')
  const platReason = platDup.json.data.duplicateRows.find((r) => getCell(wsPlat, r.rowNo, '凭证名称') === 'A24平台账号')
  ck('平台账号按业务键识别为重复且无 500',
    platDup.status === 200 && platDup.json.data.okCount === 0
    && platReason?.reasons[0] === `重复：已存在凭证 #${cPlat.id}`,
    JSON.stringify(platReason))
  const platConfirm = await admin.req('/api/import-export/confirm', { method: 'POST', body: { batchId: platDup.json.data.batchId } })
  ck('平台账号重复批次确认不新增', platConfirm.status === 422 && credCount() === before + 1)

  // 4) 文件内重复（复制同一行，清空编号）
  const wbIn = await workbookFromExport(expBuf)
  const wsIn = wbIn.worksheets[0]
  const srcRowNo = (() => {
    for (let i = 2; i <= wsIn.rowCount; i++) if (String(getCell(wsIn, i, '证照/证书编号')) === 'A24-CERT-001') return i
    return -1
  })()
  for (let i = 2; i <= wsIn.rowCount; i++) setCell(wsIn, i, '编号', '')
  const dupValues = (wsIn.getRow(srcRowNo).values || []).slice(1)
  wsIn.addRow(dupValues)
  const inFile = await uploadWorkbook(admin, wbIn, '文件内重复.xlsx')
  const inReason = inFile.json.data.duplicateRows.find((r) => r.reasons[0].includes('文件内第'))
  ck('文件内复制行被识别为文件内重复并拦截',
    inFile.status === 200 && !!inReason && inFile.json.data.okCount === 0,
    JSON.stringify(inReason))
  const inConfirm = await admin.req('/api/import-export/confirm', { method: 'POST', body: { batchId: inFile.json.data.batchId } })
  ck('文件内重复批次确认不新增', inConfirm.status === 422 && credCount() === before + 1)

  // 5) 合法新文件 + 错误行：新增成功、错误行不导入、明细可下载
  const wbNew = new ExcelJS.Workbook()
  const wsNew = wbNew.addWorksheet('凭证导入')
  wsNew.columns = tplHeaders.map((h) => ({ header: h, key: h, width: 18 }))
  const meName = me.name
  const rootName = (await admin.req('/api/ref/departments/tree')).json.data[0].name
  const tplRow = (name, certNo, extra = {}) => ({
    '凭证名称': name, '一级分类': '资质证照', '二级分类': '经营资质',
    '归属人': meName, '归属部门': rootName, '到期日期': future, '长期有效': '否',
    '证照/证书编号': certNo, ...extra
  })
  wsNew.addRow(tplRow('A24合法新增', 'A24-NEW-001'))
  wsNew.addRow({ ...tplRow('A24非法行', 'A24-NEW-BAD'), '到期日期': 'bad-date' })
  wsNew.addRow({ ...tplRow('A24合法新增', 'A24-NEW-001') })
  const valid = await uploadWorkbook(admin, wbNew, '合法与错误混合.xlsx')
  const d5 = valid.json.data
  ck('合法新增/错误行/文件内重复三类统计准确',
    valid.status === 200 && d5.okCount === 1 && d5.invalidCount === 1 && d5.skipCount === 1
    && d5.errorCount === 2,
    `ok=${d5.okCount} skip=${d5.skipCount} err=${d5.invalidCount}`)
  const err5 = await admin.req(`/api/import-export/errors/staging/${d5.batchId}`, { raw: true })
  const err5Wb = await workbookFromExport(err5.buffer)
  const err5Text = err5Wb.worksheets[0].getSheetValues().flat().join(' ')
  ck('混合文件错误明细可下载且含错误与重复两类原因',
    err5.status === 200 && err5Wb.worksheets[0].rowCount === 3
    && err5Text.includes('重复：文件内第') && err5Text.includes('格式应为 YYYY-MM-DD'))
  const conf5 = await admin.req('/api/import-export/confirm', { method: 'POST', body: { batchId: d5.batchId } })
  ck('混合文件确认仅新增 1 条', conf5.status === 200 && conf5.json.data.success === 1 && conf5.json.data.skipped === 1
    && conf5.json.data.errors === 1 && credCount() === before + 2, JSON.stringify(conf5.json.data))

  // 6) 原子性：暂存注入非法行后整批回滚
  const wbAtom = new ExcelJS.Workbook()
  const wsAtom = wbAtom.addWorksheet('凭证导入')
  wsAtom.columns = tplHeaders.map((h) => ({ header: h, key: h, width: 18 }))
  wsAtom.addRow(tplRow('A24原子性新行', 'A24-ATOM-001'))
  const atom = await uploadWorkbook(admin, wbAtom, '原子性.xlsx')
  const good = db.prepare('SELECT payload_json FROM import_staging_rows WHERE batch_id=? LIMIT 1').get(atom.json.data.batchId).payload_json
  db.prepare('INSERT INTO import_staging_rows (batch_id, row_no, payload_json) VALUES (?,?,?)')
    .run(atom.json.data.batchId, 999, JSON.stringify({ ...JSON.parse(good), owner_user_id: 999999 }))
  const cnt = credCount(), bCnt = db.prepare('SELECT COUNT(*) n FROM import_batches').get().n
  const atomRes = await admin.req('/api/import-export/confirm', { method: 'POST', body: { batchId: atom.json.data.batchId } })
  ck('原子性：注入非法行整批回滚',
    atomRes.status === 409 && credCount() === cnt && db.prepare('SELECT COUNT(*) n FROM import_batches').get().n === bCnt,
    `status=${atomRes.status}`)

  console.log(`\n==== Alpha 24 导入去重集成回归：${pass} passed / ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
}
run().catch((e) => { console.error(e); process.exit(1) })
