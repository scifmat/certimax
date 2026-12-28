// Alpha 19 后端集成：011 界面副名迁移（旧默认升级、自定义不覆盖、幂等）、公开品牌接口与配置说明。
import { getDb } from '../../src/db/index.js'
import { CONFIG_SPECS } from '../../src/modules/config/constants.js'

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
      if (body !== undefined) h['Content-Type'] = 'application/json'
      if (cookie) h.Cookie = cookie
      const res = await fetch(BASE + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined })
      const sc = res.headers.get('set-cookie')
      if (sc) { const m = sc.match(/certimax_session=([^;]+)/); if (m) cookie = `certimax_session=${m[1]}` }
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
const cfg = (db, key) => db.prepare('SELECT config_value FROM system_configs WHERE config_key=?').get(key)?.config_value

async function run() {
  const db = getDb()
  const admin = makeClient()
  ck('admin 登录', (await login(admin, 'admin', INIT_PWD, 'A19Root@2026!X')).status === 200)
  const { runMigrations } = await import('../../scripts/migrate.js')

  // ---------- 011 迁移与默认值 ----------
  ck('011_branding_copy 迁移已应用', !!db.prepare("SELECT 1 FROM schema_migrations WHERE version='011_branding_copy'").get())
  ck('默认副名升级为「企业凭证管理平台」且旧 siteName 保留',
    cfg(db, 'siteNameZh') === '企业凭证管理平台' && cfg(db, 'siteNameEn') === 'CertiMax'
    && cfg(db, 'siteName') === '企业凭证台账管理系统',
    `${cfg(db, 'siteNameEn')} / ${cfg(db, 'siteNameZh')} / ${cfg(db, 'siteName')}`)
  const pub = await fetch(BASE + '/api/branding', { headers: { 'X-Requested-With': 'XMLHttpRequest' } })
  const pubJson = await pub.json()
  ck('公开品牌接口返回新副名', pub.status === 200 && pubJson.data?.nameEn === 'CertiMax' && pubJson.data?.nameZh === '企业凭证管理平台',
    JSON.stringify(pubJson.data))
  const zhSpec = CONFIG_SPECS.find((s) => s.key === 'siteNameZh')
  ck('系统基础配置说明含界面副名用途且不与标签重复',
    !!zhSpec?.description && zhSpec.description.includes('界面产品副名') && !zhSpec.description.includes(zhSpec.label),
    zhSpec?.description || '')

  // ---------- 幂等：已升级后重跑 011 不改动 ----------
  db.prepare("DELETE FROM schema_migrations WHERE version='011_branding_copy'").run()
  const again = await runMigrations({ backup: false })
  ck('011 幂等复跑（已升级值不重复更新）',
    again.applied.includes('011_branding_copy.sql') && cfg(db, 'siteNameZh') === '企业凭证管理平台')

  // ---------- 旧短默认「企业凭证台账管理」也能升级 ----------
  await admin.req('/api/config', { method: 'PUT', body: { changes: [{ key: 'siteNameZh', value: '企业凭证台账管理' }] } })
  db.prepare("DELETE FROM schema_migrations WHERE version='011_branding_copy'").run()
  await runMigrations({ backup: false })
  const auditAfterFirst = db.prepare('SELECT COUNT(*) n FROM audit_logs').get().n
  db.prepare("DELETE FROM schema_migrations WHERE version='011_branding_copy'").run()
  await runMigrations({ backup: false })
  const auditAfterSecond = db.prepare('SELECT COUNT(*) n FROM audit_logs').get().n
  ck('旧短默认「企业凭证台账管理」升级且二次幂等不写重复审计',
    cfg(db, 'siteNameZh') === '企业凭证管理平台' && auditAfterSecond === auditAfterFirst,
    `zh=${cfg(db, 'siteNameZh')} audit=${auditAfterFirst}->${auditAfterSecond}`)

  // ---------- 用户自定义值不覆盖 ----------
  await admin.req('/api/config', { method: 'PUT', body: { changes: [{ key: 'siteNameZh', value: '自定义企业平台' }] } })
  db.prepare("DELETE FROM schema_migrations WHERE version='011_branding_copy'").run()
  await runMigrations({ backup: false })
  ck('用户自定义中文名不被 011 覆盖', cfg(db, 'siteNameZh') === '自定义企业平台', cfg(db, 'siteNameZh'))

  // 还原默认
  await admin.req('/api/config', { method: 'PUT', body: { changes: [{ key: 'siteNameZh', value: '企业凭证管理平台' }] } })
  console.log(`\n==== Alpha 19 品牌文案集成回归：${pass} passed / ${fail} failed ====`)
  process.exit(fail ? 1 : 0)
}

run().catch((e) => { console.error(e); process.exit(1) })
