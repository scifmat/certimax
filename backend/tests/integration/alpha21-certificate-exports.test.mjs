// Alpha 21 后端集成：012 迁移、权限与范围、候选、同源预览、纯图 PDF、人员中间层打包、
// 过期标注、串行锁、输出缺失需重新生成、清理任务、备份不含 exports、字体检测。
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import unzipper from 'unzipper'
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs'
import { pathToFileURL } from 'node:url'
import { getDb, nowISO } from '../../src/db/index.js'
import { config } from '../../src/config/index.js'
import { createCanvas } from '@napi-rs/canvas'
import { PDFDocument } from 'pdf-lib'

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
function makePng(text) {
  const c = createCanvas(400, 260)
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 400, 260)
  ctx.fillStyle = '#1d4ed8'; ctx.font = 'bold 24px "Microsoft YaHei", sans-serif'
  ctx.fillText(text, 20, 70)
  return c.toBuffer('image/png')
}
async function makeTwoPagePdf() {
  const doc = await PDFDocument.create()
  for (let i = 1; i <= 2; i++) {
    const page = doc.addPage([400, 560])
    const img = await doc.embedPng(makePng(`中文证照 PDF 第 ${i} 页`))
    page.drawImage(img, { x: 0, y: 0, width: 400, height: 280 })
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
  ck('admin 登录', (await login(admin, 'admin', INIT_PWD, 'A21Root@2026!X')).status === 200)
  const me = (await admin.req('/api/auth/me')).json.data
  const rootDept = me.dept.id

  // 012 迁移与幂等
  ck('012_certificate_exports 迁移已应用', !!db.prepare("SELECT 1 FROM schema_migrations WHERE version='012_certificate_exports'").get())
  db.prepare("DELETE FROM schema_migrations WHERE version='012_certificate_exports'").run()
  const { runMigrations } = await import('../../scripts/migrate.js')
  const mig = await runMigrations({ backup: false })
  ck('012 幂等复跑', mig.applied.includes('012_certificate_exports.sql'))

  // 创建四类角色用户与凭证
  const mkUser = async (acc, name, roleCode, deptId = rootDept, employeeNo = '') => {
    const role = db.prepare('SELECT id FROM roles WHERE code=?').get(roleCode).id
    const r = await admin.req('/api/users', { method: 'POST', body: {
      login_account: acc, name, password: 'User@Pass2026!', role_id: role, dept_id: deptId, employee_no: employeeNo
    } })
    if (r.status !== 200) return null
    const u = db.prepare('SELECT id FROM users WHERE login_account=?').get(acc)
    return { id: u.id, login: acc }
  }
  const certAdmin = await mkUser('a21cert', 'A21证书管理员', 'CERT_ADMIN')
  const mgr = await mkUser('a21mgr', 'A21部门负责人', 'DEPT_MANAGER')
  const emp = await mkUser('a21emp', 'A21普通员工', 'EMPLOYEE')
  ck('创建测试角色用户', !!certAdmin && !!mgr && !!emp)

  const future = new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10)
  const past = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10)
  const mkCred = (body) => admin.req('/api/credentials', { method: 'POST', body: {
    owner_user_id: me.id, owner_dept_id: rootDept, expiry_date: future, ...body
  } })
  const cQual = (await mkCred({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A21营业执照', certificate_number: 'A21-Q1' })).json.data
  const cExpired = (await mkCred({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A21过期资质', expiry_date: past })).json.data
  const cNoFile = (await mkCred({ category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'A21无附件资质' })).json.data
  // 两个同名持证人（不同用户 ID / 工号），验证人员中间层不合并
  const uSame1 = await mkUser('a21same1', '张同名', 'EMPLOYEE', rootDept, 'EMP001')
  const uSame2 = await mkUser('a21same2', '张同名', 'EMPLOYEE', rootDept, 'EMP002')
  const cPerson1 = (await mkCred({ category: 'PERSONAL', subcategory: 'PROFESSIONAL', name: 'A21职称证A', holder_name: '张同名', owner_user_id: uSame1.id })).json.data
  const cPerson2 = (await mkCred({ category: 'PERSONAL', subcategory: 'PROFESSIONAL', name: 'A21职称证B', holder_name: '张同名', owner_user_id: uSame2.id })).json.data
  ck('准备资质/过期/无附件/同名人员凭证', !!cQual && !!cExpired && !!cNoFile && !!cPerson1 && !!cPerson2)

  const fQual = (await upload(admin, cQual.id, makePng('营业执照扫描件'), '营业执照.png', 'image/png')).json.data
  const fExpired = (await upload(admin, cExpired.id, makePng('过期资质'), '过期资质.png', 'image/png')).json.data
  const fPerson1 = (await upload(admin, cPerson1.id, makePng('职称证A'), '职称A.png', 'image/png')).json.data
  const fPerson2 = (await upload(admin, cPerson2.id, await makeTwoPagePdf(), '职称B-两页.pdf', 'application/pdf')).json.data
  ck('上传 PNG 与 2 页中文 PDF 附件', !!fQual && !!fExpired && !!fPerson1 && !!fPerson2)

  // 权限与候选
  const empClient = makeClient()
  await login(empClient, emp.login, 'User@Pass2026!', 'Emp21@Pass2026!')
  ck('普通员工无证照导出权限（403）', (await empClient.req('/api/certificate-exports/candidates')).status === 403)
  const cand = (await admin.req('/api/certificate-exports/candidates')).json.data
  ck('候选仅资质与个人证书且含过期/无附件标记',
    cand.items.every((x) => ['QUALIFICATION', 'PERSONAL'].includes(x.category))
    && cand.items.some((x) => x.id === cExpired.id && x.expired)
    && cand.items.some((x) => x.id === cNoFile.id && x.noAttachment))
  const mgrClient = makeClient()
  await login(mgrClient, mgr.login, 'User@Pass2026!', 'Mgr21@Pass2026!')
  ck('部门负责人候选受范围限制（全部数据角色下可见）', (await mgrClient.req('/api/certificate-exports/candidates')).status === 200)

  // 创建草稿 + 越权可见性
  const wm = { text: '仅供A21投标使用 · CertiMax', alpha: 0.25, angle: -30, spacing: 240, fontSize: 18, appendExpired: true }
  const sel = [
    { credentialId: cQual.id, fileId: fQual.id },
    { credentialId: cExpired.id, fileId: fExpired.id },
    { credentialId: cPerson1.id, fileId: fPerson1.id },
    { credentialId: cPerson2.id, fileId: fPerson2.id }
  ]
  const created = await admin.req('/api/certificate-exports', { method: 'POST', body: {
    name: 'A21投标证照包', purpose: 'XX项目投标', watermarkConfig: wm, expiredConfirmed: false, items: sel
  } })
  ck('创建 DRAFT 项目成功', created.status === 200 && created.json.data.status === 'DRAFT', JSON.stringify(created.json?.data?.errors || ''))
  const pid = created.json.data.id
  ck('创建者可在列表看到项目', (await admin.req('/api/certificate-exports')).json.data.items.some((x) => x.id === pid))
  const certClient = makeClient()
  await login(certClient, certAdmin.login, 'User@Pass2026!', 'Cert21@Pass2026!')
  ck('其他非超管用户不可见项目（404）', (await certClient.req(`/api/certificate-exports/${pid}`)).status === 404)

  // 同源临时预览与已保存预览（不落盘 + PNG + 页码）
  const exportsBefore = fs.existsSync(config.exportsDir) ? fs.readdirSync(config.exportsDir).length : 0
  const p1 = await admin.req('/api/certificate-exports/preview', { method: 'POST', raw: true,
    body: { fileId: fPerson2.id, watermarkConfig: wm, page: 1, expired: false } })
  const p2 = await admin.req('/api/certificate-exports/preview', { method: 'POST', raw: true,
    body: { fileId: fPerson2.id, watermarkConfig: wm, page: 2, expired: false } })
  ck('临时预览返回 PNG 且 X-PDF-Pages=2、不同页字节不同',
    p1.status === 200 && p1.buffer.slice(0, 4).toString('hex') === '89504e47'
    && p1.headers.get('x-pdf-pages') === '2' && !p1.buffer.equals(p2.buffer))
  const savedItemId = created.json.data.items.find((i) => i.file_id === fPerson2.id).id
  const pSaved = await admin.req(`/api/certificate-exports/${pid}/preview?itemId=${savedItemId}&page=1`, { raw: true })
  const pTempSame = await admin.req('/api/certificate-exports/preview', { method: 'POST', raw: true,
    body: { fileId: fPerson2.id, watermarkConfig: wm, page: 1, expired: false } })
  ck('临时预览与已保存预览同源（PNG 字节一致）', pSaved.status === 200 && pSaved.buffer.equals(pTempSame.buffer))
  const exportsAfter = fs.existsSync(config.exportsDir) ? fs.readdirSync(config.exportsDir).length : 0
  ck('预览不落盘到 exports 目录', exportsBefore === exportsAfter)

  // 过期未确认被拒，确认后可生成
  const genNoConfirm = await admin.req(`/api/certificate-exports/${pid}/generate`, { method: 'POST' })
  ck('含过期凭证未二次确认时拒绝生成（422）', genNoConfirm.status === 422, genNoConfirm.json?.message || '')
  const draftOk = await admin.req(`/api/certificate-exports/${pid}/draft`, { method: 'PUT',
    body: { expiredConfirmed: true } })
  ck('草稿保存过期确认标记', draftOk.status === 200 && draftOk.json.data.expiredConfirmed === true)

  // 串行锁：并发两次生成，第二次 409
  const [g1, g2] = await Promise.all([
    admin.req(`/api/certificate-exports/${pid}/generate`, { method: 'POST' }),
    admin.req(`/api/certificate-exports/${pid}/generate`, { method: 'POST' })
  ])
  ck('串行锁生效：并发第二次生成被拒（409）', [g1.status, g2.status].sort().join(',') === '200,409', `${g1.status}/${g2.status}`)
  const gen = g1.status === 200 ? g1 : g2
  ck('生成成功并标记 COMPLETED', gen.status === 200 && gen.json.data.status === 'COMPLETED', gen.json?.message || '')

  // 下载并校验压缩包
  const dl = await admin.req(`/api/certificate-exports/${pid}/download`, { raw: true })
  ck('下载返回 zip（attachment + nosniff + no-store）',
    dl.status === 200 && dl.buffer.slice(0, 2).toString() === 'PK'
    && (dl.headers.get('x-content-type-options') || '') === 'nosniff'
    && (dl.headers.get('cache-control') || '').includes('no-store'))
  const entries = await zipEntries(dl.buffer)
  const paths = entries.map((e) => e.path)
  ck('压缩包含清单与 README', paths.includes('00_导出清单.csv') && paths.includes('README.txt'), paths.slice(0, 8).join(' | '))
  const qualDir = paths.find((p) => p.startsWith('01_资质证照/') && p.endsWith('.png'))
  const personPng = paths.find((p) => p.startsWith('02_员工个人证书/') && p.endsWith('.png'))
  const personPdf = paths.find((p) => p.startsWith('02_员工个人证书/') && p.endsWith('.pdf'))
  ck('企业资质目录与员工个人证书人员中间层目录正确', !!qualDir && !!personPng && !!personPdf, `${qualDir} | ${personPng} | ${personPdf}`)
  const personDirs = paths.filter((p) => p.startsWith('02_员工个人证书/') && p.includes('_A21职称证')).map((p) => p.split('/')[1])
  ck('同名不同标识的两人分组不合并', new Set(personDirs).size === 2, personDirs.join(' | '))
  const csv = (await entries.find((e) => e.path === '00_导出清单.csv').content()).toString('utf8')
  const readme = (await entries.find((e) => e.path === 'README.txt').content()).toString('utf8')
  ck('CSV 含 BOM 与人员/状态/路径/sha256/过期标记列',
    csv.charCodeAt(0) === 0xFEFF && ['人员分组', '人员唯一标识', '输出相对路径', 'sha256', '过期标记'].every((h) => csv.includes(h)))
  ck('清单与 README 含【已过期】标注及非加密签名声明',
    csv.includes('【已过期】') && readme.includes('不替代加密签名') && readme.includes('人员中间层'))
  // 纯图 PDF：无矢量文本层、页数 2
  const pdfBuf = await entries.find((e) => e.path === personPdf).content()
  pdfjsLib.GlobalWorkerOptions.workerSrc = pathToFileURL(path.resolve('node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs')).href
  const pdfTask = pdfjsLib.getDocument({ data: new Uint8Array(pdfBuf),
    cMapUrl: pathToFileURL(path.resolve('node_modules/pdfjs-dist/cmaps') + path.sep).href,
    cMapPacked: true, useSystemFonts: true, disableFontFace: true, isEvalSupported: false })
  const loadedPdf = await pdfTask.promise
  const page1 = await loadedPdf.getPage(1)
  const textContent = await page1.getTextContent()
  ck('输出 PDF 为 2 页纯图（无矢量文本层）', loadedPdf.numPages === 2 && textContent.items.length === 0,
    `pages=${loadedPdf.numPages} vectorTextItems=${textContent.items.length}`)
  await pdfTask.destroy()

  // 输出缺失 → 需重新生成 → 重新生成成功
  const outRel = db.prepare('SELECT output_path FROM certificate_export_projects WHERE id=?').get(pid).output_path
  fs.unlinkSync(path.resolve(config.exportsDir, outRel))
  const listMissing = (await admin.req('/api/certificate-exports')).json.data.items.find((x) => x.id === pid)
  const dlMissing = await admin.req(`/api/certificate-exports/${pid}/download`, { raw: true })
  ck('COMPLETED 但输出文件缺失显示需重新生成且不报 500',
    listMissing.needsRegenerate === true && dlMissing.status === 404, `needsRegenerate=${listMissing.needsRegenerate} dl=${dlMissing.status}`)
  const regen = await admin.req(`/api/certificate-exports/${pid}/regenerate`, { method: 'POST' })
  ck('重新生成成功', regen.status === 200 && regen.json.data.outputExists === true)

  // 清理任务（过期 COMPLETED 清理，不误删 DRAFT）
  const draft2 = (await admin.req('/api/certificate-exports', { method: 'POST', body: {
    name: 'A21保留草稿', purpose: '草稿用途', items: [{ credentialId: cQual.id, fileId: fQual.id }]
  } })).json.data
  db.prepare("UPDATE certificate_export_projects SET expires_at=? WHERE id=?").run(new Date(Date.now() - 86400000).toISOString(), pid)
  const { executeCleanupJob } = await import('../../src/modules/alerts/jobs.js')
  const cleaned = executeCleanupJob()
  const afterClean = (await admin.req('/api/certificate-exports')).json.data.items
  ck('过期 COMPLETED 项目与输出包被清理、DRAFT 保留、审计保留',
    cleaned.exportCleaned?.deletedProjects >= 1 && !afterClean.some((x) => x.id === pid)
    && afterClean.some((x) => x.id === draft2.id)
    && db.prepare("SELECT 1 FROM audit_logs WHERE action='CERT_EXPORT_GENERATE' AND target_id=?").get(pid))

  // 删除草稿
  ck('删除项目成功', (await admin.req(`/api/certificate-exports/${draft2.id}`, { method: 'DELETE' })).status === 200)

  // 备份不含 exports（静态检查）
  const backupSrc = fs.readFileSync(path.resolve('src/modules/backup/service.js'), 'utf8')
  ck('备份服务不包含 exportsDir', !backupSrc.includes('exportsDir') && !backupSrc.includes('exports'))

  // 字体缺失检测（子进程模拟，不真删系统字体）
  let fontErr = ''
  try {
    execFileSync(process.execPath, ['-e', "process.env.CERTIMAX_TEST_NO_CN_FONT='1'; import('./src/modules/certificate-exports/watermark.js').then(m=>m.ensureChineseFont()).catch(e=>{console.error(e.message);process.exit(2)})"], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (e) { fontErr = String(e.stderr || '') }
  ck('中文字体缺失时明确报错并阻断', fontErr.includes('fonts-noto-cjk'), fontErr.trim().slice(0, 140))

  console.log(`\n==== Alpha 21 证照导出集成回归：${pass} passed / ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
}
run().catch((e) => { console.error(e); process.exit(1) })
