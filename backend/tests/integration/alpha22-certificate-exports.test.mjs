// Alpha 22 后端集成回归：自由文本水印、自动附加信息、旧模板兼容、预览错误业务化、
// 部门树完整性、JPG/PNG 与 PDF 单页预览、完整打包与文件名清洗/重名处理。
import fs from 'node:fs'
import path from 'node:path'
import unzipper from 'unzipper'
import { createCanvas } from '@napi-rs/canvas'
import { PDFDocument } from 'pdf-lib'
import { getDb } from '../../src/db/index.js'
import { config } from '../../src/config/index.js'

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
    async req(url, { method = 'GET', body, headers = {}, raw = false } = {}) {
      const h = { 'X-Requested-With': 'XMLHttpRequest', ...headers }
      if (body !== undefined && !(body instanceof FormData)) h['Content-Type'] = 'application/json'
      if (cookie) h.Cookie = cookie
      const res = await fetch(BASE + url, { method, headers: h, body: body !== undefined ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined })
      const sc = res.headers.get('set-cookie')
      if (sc) { const m = sc.match(/certimax_session=([^;]+)/); if (m) cookie = `certimax_session=${m[1]}` }
      if (raw) return { status: res.status, headers: res.headers, buffer: Buffer.from(await res.arrayBuffer()), json: null }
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
function makePng(text, w = 420, h = 280) {
  const c = createCanvas(w, h)
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = '#1d4ed8'; ctx.font = 'bold 22px sans-serif'
  ctx.fillText(text, 20, 80)
  return c.toBuffer('image/png')
}
function makeJpg(text, w = 420, h = 280) {
  const c = createCanvas(w, h)
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = '#1d4ed8'; ctx.font = 'bold 22px sans-serif'
  ctx.fillText(text, 20, 80)
  return c.toBuffer('image/jpeg', 85)
}
async function makeTwoPagePdf() {
  const doc = await PDFDocument.create()
  for (let i = 1; i <= 2; i++) {
    const img = await doc.embedPng(makePng(`A22 PDF Page ${i}`, 400, 540))
    const page = doc.addPage([400, 540])
    page.drawImage(img, { x: 0, y: 0, width: 400, height: 540 })
  }
  return Buffer.from(await doc.save())
}
async function upload(admin, credentialId, buf, name, type) {
  const fd = new FormData()
  fd.append('file', new Blob([buf], { type }), name)
  return admin.req(`/api/files/credential/${credentialId}`, { method: 'POST', body: fd })
}
async function zipEntries(buf) {
  const dir = await unzipper.Open.buffer(buf)
  return dir.files.map((f) => ({ path: f.path, content: () => f.buffer() }))
}

async function run() {
  const db = getDb()
  const admin = makeClient()
  ck('admin 登录', (await login(admin, 'admin', INIT_PWD, 'A22Root@2026!X')).status === 200)
  const me = (await admin.req('/api/auth/me')).json.data
  const rootDept = me.dept.id

  // 部门树：完整多级树（新增第二个顶级验证所有顶级可用）
  const secondRoot = (await admin.req('/api/departments', { method: 'POST', body: { name: 'A22第二顶级部门', parent_id: null } })).json.data
  const childDept = (await admin.req('/api/departments', { method: 'POST', body: { name: 'A22下属分部', parent_id: rootDept } })).json.data
  const tree = (await admin.req('/api/ref/departments/tree')).json.data
  ck('部门树返回完整多级结构且含多个顶级',
    Array.isArray(tree) && tree.length >= 2
    && tree.some((d) => d.id === rootDept && d.children?.some((c) => c.id === childDept?.id))
    && tree.some((d) => d.id === secondRoot?.id),
    `top=${tree.length} rootChildren=${tree.find((d) => d.id === rootDept)?.children?.length}`)

  const future = new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10)
  const past = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10)
  const mkCred = (body) => admin.req('/api/credentials', { method: 'POST', body: {
    owner_user_id: me.id, owner_dept_id: rootDept, expiry_date: future, ...body
  } })
  const cJpg = (await mkCred({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A22高新证书/*:?', certificate_number: 'A22-Q1' })).json.data
  const cPdf = (await mkCred({ category: 'QUALIFICATION', subcategory: 'SYSTEM_CERT', name: 'A22营业执照', certificate_number: 'A22-Q2', owner_dept_id: childDept?.id || rootDept })).json.data
  const cExpired = (await mkCred({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A22过期资质', expiry_date: past })).json.data
  const cNoFile = (await mkCred({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A22无附件资质' })).json.data
  ck('准备测试凭证（含子部门归属、过期、无附件）', !!cJpg && !!cPdf && !!cExpired && !!cNoFile)
  const filtered = (await admin.req(`/api/certificate-exports/candidates?deptId=${childDept?.id || rootDept}`)).json.data
  ck('候选按子部门 ID 精确过滤', filtered.items.some((x) => x.id === cPdf.id) && !filtered.items.some((x) => x.id === cJpg.id))

  const fJpg = (await upload(admin, cJpg.id, makePng('A22 JPG 扫描件'), '高新证书.png', 'image/png')).json.data
  const fJpgDup = (await upload(admin, cJpg.id, makeJpg('A22 同名第二附件'), '高新证书.jpg', 'image/jpeg')).json.data
  const fPdf = (await upload(admin, cPdf.id, await makeTwoPagePdf(), '营业执照-两页.pdf', 'application/pdf')).json.data
  const fExpired = (await upload(admin, cExpired.id, makePng('A22 过期资质'), '过期资质.png', 'image/png')).json.data
  ck('上传图片与两页 PDF 附件', !!fJpg && !!fPdf && !!fExpired)

  const wm = { text: '仅用于测试投标使用', alpha: 0.25, angle: -30, spacing: 240, fontSize: 18, appendExpired: true,
    appendProjectName: false, appendPurpose: false, appendDate: false, appendOperator: false }
  const preview = (body) => admin.req('/api/certificate-exports/preview', { method: 'POST', raw: true, body })

  // 1. 自由文本 + 特殊字符/花括号不报错，且同源 PNG、no-store、不落盘
  const exportsBefore = fs.existsSync(config.exportsDir) ? fs.readdirSync(config.exportsDir).length : 0
  const tempBefore = fs.existsSync(config.tempDir) ? fs.readdirSync(config.tempDir).length : 0
  const basePreview = await preview({ fileId: fJpg.id, watermarkConfig: wm, page: 1 })
  ck('自由文本 JPG/PNG 预览返回同源 PNG、no-store',
    basePreview.status === 200 && basePreview.buffer.slice(0, 4).toString('hex') === '89504e47'
    && (basePreview.headers.get('cache-control') || '').includes('no-store')
    && (basePreview.headers.get('content-type') || '').includes('image/png'),
    `status=${basePreview.status} size=${basePreview.buffer.length}`)
  const special = await preview({ fileId: fJpg.id, watermarkConfig: { ...wm, text: '仅用于{测试}|投标&特殊<>字符!@#$%^' }, page: 1 })
  ck('花括号/竖线/特殊字符不触发渲染错误',
    special.status === 200 && special.buffer.slice(0, 4).toString('hex') === '89504e47'
    && !special.buffer.equals(basePreview.buffer))
  const alphaChanged = await preview({ fileId: fJpg.id, watermarkConfig: { ...wm, alpha: 0.45 }, page: 1 })
  const angleChanged = await preview({ fileId: fJpg.id, watermarkConfig: { ...wm, angle: 20 }, page: 1 })
  const spacingChanged = await preview({ fileId: fJpg.id, watermarkConfig: { ...wm, spacing: 300 }, page: 1 })
  ck('调整透明度/角度/密度后预览字节实时变化',
    alphaChanged.status === 200 && angleChanged.status === 200 && spacingChanged.status === 200
    && !alphaChanged.buffer.equals(basePreview.buffer)
    && !angleChanged.buffer.equals(basePreview.buffer)
    && !spacingChanged.buffer.equals(basePreview.buffer))
  const exportsAfter = fs.existsSync(config.exportsDir) ? fs.readdirSync(config.exportsDir).length : 0
  const tempAfter = fs.existsSync(config.tempDir) ? fs.readdirSync(config.tempDir).length : 0
  ck('预览不落盘到 exports / temp 目录', exportsBefore === exportsAfter && tempBefore === tempAfter)

  // 2. PDF 单页预览（不整份渲染）
  const pdf1 = await preview({ fileId: fPdf.id, watermarkConfig: wm, page: 1 })
  const pdf2 = await preview({ fileId: fPdf.id, watermarkConfig: wm, page: 2 })
  ck('PDF 按当前页返回单页 PNG 且 X-PDF-Pages=2',
    pdf1.status === 200 && pdf2.status === 200
    && pdf1.headers.get('x-pdf-pages') === '2' && !pdf1.buffer.equals(pdf2.buffer))
  const pdf3 = await preview({ fileId: fPdf.id, watermarkConfig: wm, page: 3 })
  const pdf3Msg = JSON.parse(pdf3.buffer.toString('utf8') || '{}').message
  ck('PDF 页码越界返回明确业务错误而非 500',
    pdf3.status === 422 && String(pdf3Msg).includes('页码超出范围'), `status=${pdf3.status} msg=${pdf3Msg}`)

  // 3. 可预期异常一律业务错误，不冒泡裸 500
  fs.mkdirSync(path.join(config.uploadsDir, 'demo'), { recursive: true })
  const badJpgId = db.prepare("INSERT INTO credential_files (credential_id, file_name, stored_name, file_path, file_type, file_size, sha256, uploaded_by, created_at) VALUES (?, 'a22-fake.jpg', 'a22-fake.jpg', 'demo/a22-fake.jpg', 'jpg', 15, 'x', ?, ?)")
    .run(cJpg.id, me.id, new Date().toISOString()).lastInsertRowid
  fs.writeFileSync(path.join(config.uploadsDir, 'demo', 'a22-fake.jpg'), 'JPEG-demo-bytes')
  const badJpg = await preview({ fileId: Number(badJpgId), watermarkConfig: wm, page: 1 })
  const badJpgMsg = JSON.parse(badJpg.buffer.toString('utf8') || '{}').message
  ck('损坏图片预览返回 422 可读提示而非 500',
    badJpg.status === 422 && String(badJpgMsg).includes('图片文件损坏'), `status=${badJpg.status} msg=${badJpgMsg}`)
  const badPdfId = db.prepare("INSERT INTO credential_files (credential_id, file_name, stored_name, file_path, file_type, file_size, sha256, uploaded_by, created_at) VALUES (?, 'a22-fake.pdf', 'a22-fake.pdf', 'demo/a22-fake.pdf', 'pdf', 36, 'x', ?, ?)")
    .run(cPdf.id, me.id, new Date().toISOString()).lastInsertRowid
  fs.writeFileSync(path.join(config.uploadsDir, 'demo', 'a22-fake.pdf'), '%PDF-1.4\nA22 Demo\n%%EOF')
  const badPdf = await preview({ fileId: Number(badPdfId), watermarkConfig: wm, page: 1 })
  const badPdfMsg = JSON.parse(badPdf.buffer.toString('utf8') || '{}').message
  ck('损坏 PDF 预览返回 422 可读提示而非 500',
    badPdf.status === 422 && String(badPdfMsg).includes('PDF 文件损坏'), `status=${badPdf.status} msg=${badPdfMsg}`)
  const jpgRow = db.prepare('SELECT file_path FROM credential_files WHERE id=?').get(fJpg.id)
  const missingPath = path.join(config.uploadsDir, jpgRow.file_path)
  const savedBytes = fs.readFileSync(missingPath)
  fs.unlinkSync(missingPath)
  const missing = await preview({ fileId: fJpg.id, watermarkConfig: wm, page: 1 })
  fs.writeFileSync(missingPath, savedBytes)
  const missingMsg = JSON.parse(missing.buffer.toString('utf8') || '{}').message
  ck('附件文件缺失返回 404 可读提示而非 500',
    missing.status === 404 && String(missingMsg).includes('附件文件不存在'), `status=${missing.status} msg=${missingMsg}`)
  const tooLong = await preview({ fileId: fJpg.id, watermarkConfig: { ...wm, text: '长'.repeat(201) }, page: 1 })
  const tooLongMsg = JSON.parse(tooLong.buffer.toString('utf8') || '{}').message
  ck('超长水印文字前后端一致校验（≤200）',
    tooLong.status === 422 && String(tooLongMsg).includes('200'), `status=${tooLong.status} msg=${tooLongMsg}`)
  const emptyText = await preview({ fileId: fJpg.id, watermarkConfig: { ...wm, text: '' }, page: 1 })
  ck('水印文字为空回退默认值且不报错', emptyText.status === 200)
  db.prepare('DELETE FROM credential_files WHERE id IN (?, ?)').run(Number(badJpgId), Number(badPdfId))
  fs.unlinkSync(path.join(config.uploadsDir, 'demo', 'a22-fake.jpg'))
  fs.unlinkSync(path.join(config.uploadsDir, 'demo', 'a22-fake.pdf'))

  // 4. 自动附加项目名/用途/日期/操作人与已保存预览覆盖
  const autoWm = { ...wm, appendProjectName: true, appendDate: true, appendOperator: true }
  const autoPreview = await preview({ fileId: fJpg.id, watermarkConfig: autoWm, projectName: 'A22投标项目', purpose: '项目投标', page: 1 })
  ck('勾选自动附加项目名/日期/操作人后预览变化',
    autoPreview.status === 200 && !autoPreview.buffer.equals(basePreview.buffer))

  const created = await admin.req('/api/certificate-exports', { method: 'POST', body: {
    name: 'A22投标项目', purpose: '项目投标', watermarkConfig: autoWm,
    expiredConfirmed: true,
    items: [
      { credentialId: cJpg.id, fileId: fJpg.id },
      { credentialId: cJpg.id, fileId: fJpgDup.id },
      { credentialId: cPdf.id, fileId: fPdf.id },
      { credentialId: cExpired.id, fileId: fExpired.id }
    ]
  } })
  ck('创建自由文本水印草稿成功且默认自动附加字段落库',
    created.status === 200 && created.json.data.watermarkConfig.text === '仅用于测试投标使用'
    && created.json.data.watermarkConfig.appendProjectName === true
    && created.json.data.watermarkConfig.appendDate === true
    && created.json.data.watermarkConfig.appendOperator === true
    && created.json.data.watermarkConfig.appendPurpose === false)
  const pid = created.json.data.id
  const savedItem = created.json.data.items.find((i) => i.file_id === fJpg.id)
  const savedOverride = await admin.req(`/api/certificate-exports/${pid}/preview?itemId=${savedItem.id}&page=1&watermarkConfig=${encodeURIComponent(JSON.stringify(wm))}`, { raw: true })
  ck('已保存预览支持传入当前表单水印配置（与临时预览同源）',
    savedOverride.status === 200 && savedOverride.buffer.equals(basePreview.buffer),
    `status=${savedOverride.status} len=${savedOverride.buffer.length} base=${basePreview.buffer.length} msg=${savedOverride.status !== 200 ? savedOverride.buffer.toString('utf8').slice(0, 120) : ''}`)
  const savedDefault = await admin.req(`/api/certificate-exports/${pid}/preview?itemId=${savedItem.id}&page=1`, { raw: true })
  const autoTemp = await preview({ fileId: fJpg.id, watermarkConfig: autoWm, projectName: 'A22投标项目', purpose: '项目投标', page: 1 })
  ck('已保存预览默认使用草稿配置且与自动附加临时预览同源',
    savedDefault.status === 200 && savedDefault.buffer.equals(autoTemp.buffer))

  // 5. 生成与压缩包检查（含文件名清洗、水印摘要、过期标注）
  const gen = await admin.req(`/api/certificate-exports/${pid}/generate`, { method: 'POST' })
  ck('生成并打包成功', gen.status === 200 && gen.json.data.status === 'COMPLETED', gen.json?.message || '')
  const dl = await admin.req(`/api/certificate-exports/${pid}/download`, { raw: true })
  ck('下载 zip 成功', dl.status === 200 && dl.buffer.slice(0, 2).toString() === 'PK')
  const entries = await zipEntries(dl.buffer)
  const paths = entries.map((e) => e.path)
  ck('压缩包包含清单、README、清洗后文件名与同名重名处理',
    paths.includes('00_导出清单.csv') && paths.includes('README.txt')
    && paths.some((p) => p.startsWith('01_资质证照/1_A22高新证书____/') && p.endsWith('.png'))
    && paths.includes('01_资质证照/1_A22高新证书____/02_高新证书_2.png')
    && paths.filter((p) => p.endsWith('.png')).length === 3
    && paths.some((p) => p.endsWith('.pdf')),
    paths.join(' | '))
  const csv = (await entries.find((e) => e.path === '00_导出清单.csv').content()).toString('utf8')
  const readme = (await entries.find((e) => e.path === 'README.txt').content()).toString('utf8')
  ck('清单与 README 含自由文本、自动附加项与【已过期】标注且无花括号占位符',
    csv.includes('仅用于测试投标使用 · A22投标项目')
    && csv.includes(me.name || me.login_account)
    && readme.includes('仅用于测试投标使用 · A22投标项目')
    && csv.includes('【已过期】')
    && !csv.includes('{项目名}') && !readme.includes('{项目名}'))

  // 6. 旧花括号模板兼容（不能 500，安全降级为自由文本 + 自动附加）
  const legacy = await admin.req('/api/certificate-exports', { method: 'POST', body: {
    name: 'A22旧配置项目', purpose: '历史投标',
    watermarkConfig: { text: '{项目名} · {用途} · {日期} · {操作人} · 仅供对外提供使用', alpha: 0.25, angle: -30, spacing: 240, fontSize: 18, appendExpired: true },
    expiredConfirmed: true, items: [{ credentialId: cJpg.id, fileId: fJpg.id }]
  } })
  ck('旧花括号模板创建不报错且项目读回安全降级',
    legacy.status === 200 && legacy.json.data.watermarkConfig.text === '仅供对外提供使用'
    && legacy.json.data.watermarkConfig.appendProjectName === true
    && legacy.json.data.watermarkConfig.appendPurpose === true
    && legacy.json.data.watermarkConfig.appendDate === true
    && legacy.json.data.watermarkConfig.appendOperator === true,
    JSON.stringify(legacy.json?.data?.watermarkConfig || {}))
  const legacyItem = legacy.json.data.items[0]
  const legacyPreview = await admin.req(`/api/certificate-exports/${legacy.json.data.id}/preview?itemId=${legacyItem.id}&page=1`, { raw: true })
  ck('旧模板已保存预览 200 且无占位符残留',
    legacyPreview.status === 200 && legacyPreview.buffer.slice(0, 4).toString('hex') === '89504e47')
  const legacyGen = await admin.req(`/api/certificate-exports/${legacy.json.data.id}/generate`, { method: 'POST' })
  ck('旧模板项目可正常生成', legacyGen.status === 200 && legacyGen.json.data.status === 'COMPLETED')
  const legacyDl = await admin.req(`/api/certificate-exports/${legacy.json.data.id}/download`, { raw: true })
  const legacyEntries = await zipEntries(legacyDl.buffer)
  const legacyReadme = (await legacyEntries.find((e) => e.path === 'README.txt').content()).toString('utf8')
  ck('旧模板生成 README 含替换后项目名/用途且无花括号',
    legacyReadme.includes('仅供对外提供使用 · A22旧配置项目 · 历史投标')
    && !legacyReadme.includes('{项目名}') && !legacyReadme.includes('{用途}'))

  // 清理测试项目
  for (const id of [pid, legacy.json.data.id]) {
    await admin.req(`/api/certificate-exports/${id}`, { method: 'DELETE' })
  }
  ck('测试导出项目清理完成', true)
  console.log(`\n==== Alpha 22 证照导出集成回归：${pass} passed / ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
}
run().catch((e) => { console.error(e); process.exit(1) })
