// Alpha 15 后端集成：品牌配置迁移兼容、公开品牌接口、Logo 上传校验与审计、名称校验。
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
    async req(path, { method = 'GET', body, headers = {} } = {}) {
      const h = { 'X-Requested-With': 'XMLHttpRequest', ...headers }
      if (body !== undefined && !(body instanceof FormData)) h['Content-Type'] = 'application/json'
      if (cookie) h.Cookie = cookie
      const res = await fetch(BASE + path, { method, headers: h, body: body !== undefined ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined })
      const sc = res.headers.get('set-cookie')
      if (sc) { const m = sc.match(/certimax_session=([^;]+)/); if (m) cookie = `certimax_session=${m[1]}` }
      return { status: res.status, json: await res.json().catch(() => null), raw: res }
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
const pngBuffer = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const svgBuffer = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#1d4ed8"/></svg>')
const evilSvgBuffer = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
function upload(client, buffer, name, type) {
  const fd = new FormData()
  fd.append('file', new Blob([buffer], { type }), name)
  return client.req('/api/branding/logo', { method: 'POST', body: fd,
    headers: { 'X-Requested-With': 'XMLHttpRequest' } })
}

async function run() {
  const db = getDb()
  const admin = makeClient()
  ck('admin 登录', (await login(admin, 'admin', INIT_PWD, 'A15Root@2026!X')).status === 200)
  const me = (await admin.req('/api/auth/me')).json.data
  const empRoleId = db.prepare("SELECT id FROM roles WHERE code='EMPLOYEE'").get().id
  const empAcc = 'a15emp01'
  const createEmp = await admin.req('/api/users', { method: 'POST', body: {
    login_account: empAcc, name: 'A15普通员工', password: 'Emp@Pass2026!', role_id: empRoleId, dept_id: me.dept.id
  } })
  ck('创建普通员工', createEmp.status === 200)
  const emp = makeClient()
  ck('普通员工登录并强制改密', (await login(emp, empAcc, 'Emp@Pass2026!', 'EmpNew@2026!')).status === 200)

  // ---------- 迁移与旧 siteName 兼容 ----------
  ck('009_branding 迁移已应用', !!db.prepare("SELECT 1 FROM schema_migrations WHERE version='009_branding'").get())
  const cfgRows = Object.fromEntries(db.prepare('SELECT config_key, config_value FROM system_configs').all().map((r) => [r.config_key, r.config_value]))
  ck('旧 siteName 保留未删除', cfgRows.siteName === '企业凭证台账管理系统', `siteName=${cfgRows.siteName}`)
  ck('siteNameEn/siteNameZh/siteLogo 默认值', cfgRows.siteNameEn === 'CertiMax' && cfgRows.siteNameZh === '企业凭证管理平台' && cfgRows.siteName === '企业凭证台账管理系统' && cfgRows.siteLogo === '',
    JSON.stringify({ en: cfgRows.siteNameEn, zh: cfgRows.siteNameZh, logo: cfgRows.siteLogo }))
  // 模拟从旧 siteName 迁移：清空 009 新增项并改旧 siteName，重新执行 009 SQL 验证幂等与初始值继承
  db.prepare("UPDATE system_configs SET config_value='自定义旧站点' WHERE config_key='siteName'").run()
  db.prepare("DELETE FROM system_configs WHERE config_key IN ('siteNameEn','siteNameZh','siteLogo')").run()
  db.prepare("DELETE FROM schema_migrations WHERE version='009_branding'").run()
  const { runMigrations } = await import('../../scripts/migrate.js')
  const migrated = await runMigrations({ backup: false })
  const after = Object.fromEntries(db.prepare('SELECT config_key, config_value FROM system_configs').all().map((r) => [r.config_key, r.config_value]))
  ck('旧 siteName 作为 siteNameZh 初始值迁移且旧配置保留',
    migrated.applied.includes('009_branding.sql') && after.siteNameZh === '自定义旧站点' && after.siteName === '自定义旧站点' && after.siteNameEn === 'CertiMax',
    JSON.stringify({ applied: migrated.applied, zh: after.siteNameZh, old: after.siteName }))
  // 还原兼容测试造成的变更，不影响后续断言
  await admin.req('/api/config', { method: 'PUT', body: { changes: [{ key: 'siteNameZh', value: '企业凭证管理平台' }] } })

  // ---------- 公开品牌接口 ----------
  const pub = await fetch(BASE + '/api/branding')
  const pubBody = await pub.json().catch(() => null)
  ck('公开品牌接口未登录可读且仅返回品牌字段',
    pub.status === 200 && pubBody.code === 0 && Object.keys(pubBody.data).sort().join(',') === 'defaultLogoUrl,logoMime,logoUrl,logoVersion,nameEn,nameZh',
    JSON.stringify(pubBody.data))
  ck('公开品牌接口不泄露管理配置', !JSON.stringify(pubBody.data).includes('uploadMaxSizeMb') && !JSON.stringify(pubBody.data).includes('sessionTtlHours'))
  const defaultLogo = await fetch(BASE + '/api/branding/logo', { redirect: 'manual' })
  ck('默认 Logo 回退到 /logo.png', defaultLogo.status === 302 && defaultLogo.headers.get('location') === '/logo.png', `${defaultLogo.status} ${defaultLogo.headers.get('location')}`)
  const anonCfg = await admin.req('/api/config')
  ck('管理配置接口超管可读', anonCfg.status === 200 && anonCfg.json.data.items.some((i) => i.key === 'siteNameEn'))
  const empCfg = await emp.req('/api/config')
  ck('管理配置接口普通员工仍 403', empCfg.status === 403, `status=${empCfg.status}`)
  const empBrand = await emp.req('/api/branding')
  ck('普通员工可读公开品牌接口', empBrand.status === 200)

  // ---------- 名称校验与即时联动 ----------
  const upd = await admin.req('/api/config', { method: 'PUT', body: { changes: [
    { key: 'siteNameEn', value: 'CertiMax QA' }, { key: 'siteNameZh', value: '企业凭证台账 QA' }
  ] } })
  ck('保存中英文名称成功', upd.status === 200 && upd.json.data.updated === 2, `updated=${upd.json.data?.updated}`)
  const pub2 = (await (await fetch(BASE + '/api/branding')).json()).data
  ck('公开品牌接口即时反映新名称', pub2.nameEn === 'CertiMax QA' && pub2.nameZh === '企业凭证台账 QA', JSON.stringify(pub2))
  const auditCfg = db.prepare("SELECT detail_json FROM audit_logs WHERE action='CONFIG_UPDATE' ORDER BY id DESC LIMIT 1").get()
  const auditRes = await admin.req('/api/audit?page=1&pageSize=20')
  const auditLabel = (auditRes.json?.data?.items || []).map((r) => r.objectLabel || '').find((s) => s.includes('站点')) || ''
  ck('名称修改写审计含前后值与中文配置项名',
    JSON.stringify(auditCfg.detail_json).includes('siteNameEn') && JSON.stringify(auditCfg.detail_json).includes('CertiMax QA') && auditLabel.includes('站点'),
    `${auditCfg.detail_json} objectLabel=${auditLabel}`)
  const emptyName = await admin.req('/api/config', { method: 'PUT', body: { changes: [{ key: 'siteNameEn', value: '   ' }] } })
  const longName = await admin.req('/api/config', { method: 'PUT', body: { changes: [{ key: 'siteNameZh', value: '长'.repeat(51) }] } })
  ck('英文/中文名称必填与长度校验', emptyName.status === 422 && longName.status === 422, `${emptyName.status} ${longName.status}`)

  // ---------- Logo 上传校验与公开访问 ----------
  const badExe = await upload(admin, Buffer.from('MZfake'), 'logo.exe', 'application/octet-stream')
  const badPng = await upload(admin, Buffer.from('not a png'), 'fake.png', 'image/png')
  const badSvg = await upload(admin, evilSvgBuffer, 'evil.svg', 'image/svg+xml')
  const bigPng = await upload(admin, Buffer.concat([pngBuffer, Buffer.alloc(1100 * 1024, 0)]), 'big.png', 'image/png')
  ck('非法扩展名/伪造 PNG/脚本 SVG/超大文件均被拒',
    [badExe, badPng, badSvg, bigPng].every((r) => r.status === 422),
    [badExe, badPng, badSvg, bigPng].map((r) => `${r.status}:${r.json?.message}`).join(' | '))
  const empUpload = await upload(emp, pngBuffer, 'emp.png', 'image/png')
  ck('普通员工上传 Logo 403', empUpload.status === 403, `status=${empUpload.status}`)

  const okPng = await upload(admin, pngBuffer, '品牌Logo.png', 'image/png')
  ck('合法 PNG 上传成功并公开可访问', okPng.status === 200 && !!okPng.json.data?.logoUrl,
    JSON.stringify(okPng.json.data))
  const pngLogo = await fetch(BASE + '/api/branding/logo')
  ck('PNG Logo 响应类型与缓存头正确', pngLogo.status === 200 && pngLogo.headers.get('content-type')?.includes('image/png') && pngLogo.headers.get('x-content-type-options') === 'nosniff',
    `${pngLogo.status} ${pngLogo.headers.get('content-type')}`)

  const okSvg = await upload(admin, svgBuffer, 'brand.svg', 'image/svg+xml')
  const svgLogo = await fetch(BASE + '/api/branding/logo')
  ck('合法 SVG 上传成功且安全头齐全',
    okSvg.status === 200 && svgLogo.status === 200 && svgLogo.headers.get('content-type')?.includes('image/svg+xml')
      && (svgLogo.headers.get('content-security-policy') || '').includes('sandbox'),
    `${svgLogo.status} ${svgLogo.headers.get('content-type')} csp=${svgLogo.headers.get('content-security-policy')}`)
  const auditLogo = db.prepare("SELECT detail_json FROM audit_logs WHERE action='CONFIG_UPDATE' ORDER BY id DESC LIMIT 1").get()
  ck('Logo 上传写配置审计（含相对标识）', JSON.stringify(auditLogo.detail_json).includes('branding/logo-'), auditLogo.detail_json)

  const empReset = await emp.req('/api/branding/logo', { method: 'DELETE' })
  ck('普通员工恢复默认 Logo 403', empReset.status === 403, `status=${empReset.status}`)
  const reset = await admin.req('/api/branding/logo', { method: 'DELETE' })
  const defaultAgain = await fetch(BASE + '/api/branding/logo', { redirect: 'manual' })
  ck('恢复默认 Logo 成功且自定义文件已清理',
    reset.status === 200 && defaultAgain.status === 302 && db.prepare("SELECT config_value FROM system_configs WHERE config_key='siteLogo'").get().config_value === '',
    `${reset.status} ${defaultAgain.status}`)

  // 还原站点名称默认值
  await admin.req('/api/config', { method: 'PUT', body: { changes: [
    { key: 'siteNameEn', value: 'CertiMax' }, { key: 'siteNameZh', value: '企业凭证管理平台' }
  ] } })
  console.log(`\n==== Alpha 15 后端品牌回归：${pass} passed, ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
}
run().catch((e) => { console.error('测试异常：', e.stack); process.exit(1) })
