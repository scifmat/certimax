// Alpha 23 后端集成：部门负责人数据范围 500 修复、水印内容默认与无水印导出、
// 字号/整体缩放/颜色、长水印防重叠步长、旧配置兼容与完整打包。
import fs from 'node:fs'
import path from 'node:path'
import unzipper from 'unzipper'
import { createCanvas } from '@napi-rs/canvas'
import { getDb } from '../../src/db/index.js'
import { config } from '../../src/config/index.js'
import { computeWatermarkTileStep } from '../../src/modules/certificate-exports/watermark.js'
import { normalizeWatermarkConfig, normalizeStoredWatermarkConfig, resolveWatermarkText } from '../../src/modules/certificate-exports/constants.js'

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
  ck('admin 登录', (await login(admin, 'admin', INIT_PWD, 'A23Root@2026!X')).status === 200)
  const me = (await admin.req('/api/auth/me')).json.data
  const rootDept = me.dept.id

  // 配置归一化默认值与边界
  const def = normalizeWatermarkConfig({})
  ck('水印配置默认启用、无固定文本、颜色/字号/缩放有默认值',
    def.enabled === true && def.text === '' && def.color === '#475569' && def.fontSize === 18 && def.scale === 1
    && def.appendProjectName === false && def.appendPurpose === false)
  ck('颜色非法回退、字号/缩放越界钳制',
    normalizeWatermarkConfig({ color: 'red', fontSize: 99, scale: 5 }).color === '#475569'
    && normalizeWatermarkConfig({ fontSize: 99, scale: 5 }).fontSize === 36
    && normalizeWatermarkConfig({ fontSize: 99, scale: 5 }).scale === 2)
  ck('关闭水印或内容全空时最终水印文字为空',
    resolveWatermarkText({ ...def, enabled: false, appendProjectName: true }, { projectName: '测试' }) === ''
    && resolveWatermarkText({ ...def, appendProjectName: false, appendPurpose: false }, { projectName: '测试', purpose: '投标' }) === '')
  const legacy = normalizeStoredWatermarkConfig({ text: '{项目名} · {用途} · {日期} · {操作人} · 仅供对外提供使用' })
  ck('旧花括号模板安全降级',
    legacy.text === '仅供对外提供使用' && legacy.appendProjectName && legacy.appendPurpose && legacy.appendDate && legacy.appendOperator)

  // 长水印防重叠步长（实测文字包围盒）
  const canvas = createCanvas(400, 280)
  const ctx = canvas.getContext('2d')
  const shortLabel = '项目名 · 用途'
  const longLabel = '2026年度高新技术企业及软件企业资质对外投标专用证照资料包（含全部子公司补充证明文件） · 用于重大项目招投标资格审查与公示环节且仅限本次对外提供使用不得挪作他用'
  const shortStep = computeWatermarkTileStep(ctx, shortLabel, { fontSize: 18, scale: 1, spacing: 240 })
  const longStep = computeWatermarkTileStep(ctx, longLabel, { fontSize: 18, scale: 1, spacing: 240 })
  const scaledStep = computeWatermarkTileStep(ctx, longLabel, { fontSize: 18, scale: 1.5, spacing: 240 })
  ck('长水印同行按实测宽度拉大步长（首尾不重叠）',
    longStep.stepX > longStep.textW && longStep.stepX > shortStep.stepX
    && longStep.stepY > 18 * 1.25 && scaledStep.stepX > longStep.stepX,
    `short=${shortStep.textW.toFixed(0)}/${shortStep.stepX} long=${longStep.textW.toFixed(0)}/${longStep.stepX} scaled=${scaledStep.stepX}`)

  // 创建部门负责人、部门子级、普通员工
  const deptChild = (await admin.req('/api/departments', { method: 'POST', body: { name: 'A23部门下级', parent_id: rootDept } })).json.data
  const otherRoot = (await admin.req('/api/departments', { method: 'POST', body: { name: 'A23其他顶级', parent_id: null } })).json.data
  const mkUser = async (acc, name, roleCode, deptId) => {
    const role = db.prepare('SELECT id FROM roles WHERE code=?').get(roleCode).id
    const r = await admin.req('/api/users', { method: 'POST', body: {
      login_account: acc, name, password: 'User@Pass2026!', role_id: role, dept_id: deptId
    } })
    if (r.status !== 200) return null
    const u = db.prepare('SELECT id FROM users WHERE login_account=?').get(acc)
    return { id: u.id, login: acc }
  }
  const mgr = await mkUser('a23mgr', 'A23部门负责人', 'DEPT_MANAGER', rootDept)
  const emp = await mkUser('a23emp', 'A23普通员工', 'EMPLOYEE', rootDept)
  ck('创建部门负责人与普通员工', !!mgr && !!emp)

  const future = new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10)
  const mkCred = (body) => admin.req('/api/credentials', { method: 'POST', body: {
    owner_user_id: me.id, owner_dept_id: rootDept, expiry_date: future, ...body
  } })
  const cIn = (await mkCred({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A23本部门证书', owner_dept_id: deptChild.id })).json.data
  const cOut = (await mkCred({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A23范围外证书', owner_dept_id: otherRoot.id })).json.data
  const rawPng = makePng('A23 原始扫描件')
  const fIn = (await upload(admin, cIn.id, rawPng, '本部门.png', 'image/png')).json.data
  const fOut = (await upload(admin, cOut.id, rawPng, '范围外.png', 'image/png')).json.data
  ck('准备范围内/外凭证与真实 PNG 附件', !!fIn && !!fOut)

  const mgrClient = makeClient()
  await login(mgrClient, mgr.login, 'User@Pass2026!', 'Mgr23@Pass2026!')
  const empClient = makeClient()
  await login(empClient, emp.login, 'User@Pass2026!', 'Emp23@Pass2026!')
  const empCand = await empClient.req('/api/certificate-exports/candidates')
  ck('普通员工仍无 export 权限（403）', empCand.status === 403, `status=${empCand.status} ${JSON.stringify(empCand.json)}`)
  const mgrCandRes = await mgrClient.req('/api/certificate-exports/candidates')
  const mgrCand = mgrCandRes.json?.data
  ck('部门负责人候选接口 200', mgrCandRes.status === 200, `status=${mgrCandRes.status} ${JSON.stringify(mgrCandRes.json)}`)
  ck('部门负责人候选受 DEPT_TREE 范围限制（可见子部门、不可见其他顶级）',
    mgrCand.items.some((x) => x.id === cIn.id) && !mgrCand.items.some((x) => x.id === cOut.id))

  const wm = { enabled: true, text: '', color: '#475569', fontSize: 18, scale: 1, alpha: 0.25, angle: -30, spacing: 240,
    appendExpired: true, appendProjectName: true, appendPurpose: true, appendDate: false, appendOperator: false }
  const preview = (client, body) => client.req('/api/certificate-exports/preview', { method: 'POST', raw: true, body })

  // 部门负责人预览 / 草稿 / 生成（原 c.c.owner_dept_id 500 场景）
  const mgrPreview = await preview(mgrClient, { fileId: fIn.id, watermarkConfig: wm, projectName: 'A23部门投标', purpose: '部门用途', page: 1 })
  ck('部门负责人预览返回 200 PNG（不再 500）',
    mgrPreview.status === 200 && mgrPreview.buffer.slice(0, 4).toString('hex') === '89504e47'
    && (mgrPreview.headers.get('cache-control') || '').includes('no-store'),
    `status=${mgrPreview.status} size=${mgrPreview.buffer.length}`)
  const mgrPreviewOut = await preview(mgrClient, { fileId: fOut.id, watermarkConfig: wm, page: 1 })
  ck('部门负责人越权预览范围外附件返回 404 可读提示（非 500）',
    mgrPreviewOut.status === 404 && JSON.parse(mgrPreviewOut.buffer.toString()).message.includes('不在数据范围内'),
    `status=${mgrPreviewOut.status}`)
  const mgrCreate = await mgrClient.req('/api/certificate-exports', { method: 'POST', body: {
    name: 'A23部门投标', purpose: '部门用途', watermarkConfig: wm,
    items: [{ credentialId: cIn.id, fileId: fIn.id }]
  } })
  ck('部门负责人保存草稿 200 且水印配置生效',
    mgrCreate.status === 200 && mgrCreate.json.data.watermarkConfig.appendProjectName === true
    && mgrCreate.json.data.watermarkConfig.appendPurpose === true, mgrCreate.json?.message || '')
  const mgrCreateOut = await mgrClient.req('/api/certificate-exports', { method: 'POST', body: {
    name: '越权', purpose: '越权', items: [{ credentialId: cOut.id, fileId: fOut.id }]
  } })
  ck('部门负责人越权勾选范围外凭证被拒（404）', mgrCreateOut.status === 404)
  const mgrPid = mgrCreate.json.data.id
  const mgrGen = await mgrClient.req(`/api/certificate-exports/${mgrPid}/generate`, { method: 'POST' })
  ck('部门负责人生成打包 200', mgrGen.status === 200 && mgrGen.json.data.status === 'COMPLETED', mgrGen.json?.message || '')
  const mgrDl = await mgrClient.req(`/api/certificate-exports/${mgrPid}/download`, { raw: true })
  const mgrEntries = await zipEntries(mgrDl.buffer)
  const mgrCsv = (await mgrEntries.find((e) => e.path === '00_导出清单.csv').content()).toString('utf8')
  ck('部门负责人输出清单水印摘要含项目名称与用途',
    mgrDl.status === 200 && mgrCsv.includes('A23部门投标 · 部门用途'), mgrCsv.slice(-160))
  await mgrClient.req(`/api/certificate-exports/${mgrPid}`, { method: 'DELETE' })

  // 无水印导出（关闭总开关 / 内容全不选）
  const noWm = { ...wm, enabled: false, appendProjectName: false, appendPurpose: false }
  const noWmPreview = await preview(admin, { fileId: fIn.id, watermarkConfig: noWm, projectName: 'A23部门投标', purpose: '部门用途', page: 1 })
  ck('关闭水印的预览与原始 PNG 完全一致（真正无水印）', noWmPreview.status === 200 && noWmPreview.buffer.equals(rawPng),
    `size=${noWmPreview.buffer.length} raw=${rawPng.length}`)
  const noContentPreview = await preview(admin, { fileId: fIn.id, watermarkConfig: { ...wm, appendProjectName: false, appendPurpose: false }, projectName: 'A23部门投标', purpose: '部门用途', page: 1 })
  ck('水印内容全不选时同样不加水印文字', noContentPreview.status === 200 && noContentPreview.buffer.equals(rawPng))
  const noWmCreate = await admin.req('/api/certificate-exports', { method: 'POST', body: {
    name: 'A23无水印项目', purpose: '无水印用途', watermarkConfig: noWm,
    items: [{ credentialId: cIn.id, fileId: fIn.id }]
  } })
  const noWmGen = await admin.req(`/api/certificate-exports/${noWmCreate.json.data.id}/generate`, { method: 'POST' })
  const noWmDl = await admin.req(`/api/certificate-exports/${noWmCreate.json.data.id}/download`, { raw: true })
  const noWmEntries = await zipEntries(noWmDl.buffer)
  const noWmReadme = (await noWmEntries.find((e) => e.path === 'README.txt').content()).toString('utf8')
  ck('无水印项目可正常打包且 README 标明无水印',
    noWmGen.status === 200 && noWmReadme.includes('水印文案：无水印'))
  await admin.req(`/api/certificate-exports/${noWmCreate.json.data.id}`, { method: 'DELETE' })

  // 字号 / 整体缩放 / 颜色独立生效
  const base = await preview(admin, { fileId: fIn.id, watermarkConfig: wm, projectName: 'A23部门投标', purpose: '部门用途', page: 1 })
  const bigFont = await preview(admin, { fileId: fIn.id, watermarkConfig: { ...wm, fontSize: 30 }, projectName: 'A23部门投标', purpose: '部门用途', page: 1 })
  const bigScale = await preview(admin, { fileId: fIn.id, watermarkConfig: { ...wm, scale: 1.6 }, projectName: 'A23部门投标', purpose: '部门用途', page: 1 })
  const redColor = await preview(admin, { fileId: fIn.id, watermarkConfig: { ...wm, color: '#dc2626' }, projectName: 'A23部门投标', purpose: '部门用途', page: 1 })
  ck('字号、整体缩放、水印颜色各自改变预览输出',
    [bigFont, bigScale, redColor].every((r) => r.status === 200 && !r.buffer.equals(base.buffer))
    && !bigFont.buffer.equals(bigScale.buffer),
    `base=${base.buffer.length} font=${bigFont.buffer.length} scale=${bigScale.buffer.length} color=${redColor.buffer.length}`)

  // 旧自定义文字兼容（alpha.22 草稿）
  const legacyCreate = await admin.req('/api/certificate-exports', { method: 'POST', body: {
    name: 'A23旧文字项目', purpose: '历史用途',
    watermarkConfig: { ...wm, text: '仅用于{测试}|投标&特殊字符' },
    items: [{ credentialId: cIn.id, fileId: fIn.id }]
  } })
  ck('旧自定义文字配置仍被保留且不 500',
    legacyCreate.status === 200 && legacyCreate.json.data.watermarkConfig.text === '仅用于{测试}|投标&特殊字符')
  const legacyPreview = await preview(admin, { fileId: fIn.id, watermarkConfig: legacyCreate.json.data.watermarkConfig, projectName: 'A23旧文字项目', purpose: '历史用途', page: 1 })
  ck('旧自定义文字含花括号/特殊字符预览 200',
    legacyPreview.status === 200 && legacyPreview.buffer.slice(0, 4).toString('hex') === '89504e47')
  await admin.req(`/api/certificate-exports/${legacyCreate.json.data.id}`, { method: 'DELETE' })

  console.log(`\n==== Alpha 23 证照导出集成回归：${pass} passed / ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
}
run().catch((e) => { console.error(e); process.exit(1) })
