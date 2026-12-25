// 阶段 6 集成测试：007 迁移、系统配置权限/区间/即时生效、备份 Web 接口、备份脚本/恢复脚本、健康检查。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import Database from 'better-sqlite3'
import { getDb } from '../../src/db/index.js'

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000'
const INIT_PWD = process.env.INIT_ADMIN_PASSWORD || 'Init@Pass2026!X'
const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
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

async function run() {
  const db = getDb()
  const admin = client()
  ck('admin 登录', (await login(admin, 'admin', INIT_PWD, 'Phase6@Root2026!')).status === 200)

  // 007 迁移与幂等
  const versions = db.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map((r) => r.version)
  ck('007 迁移已应用', versions.includes('007_backups_config'), versions.join(','))
  ck('backups 表存在', !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='backups'").get())
  const cfgCount = db.prepare('SELECT COUNT(*) n FROM system_configs').get().n
  ck('system_configs 种子齐全', cfgCount >= 11, `count=${cfgCount}`)

  // 非管理员权限
  await admin.req('/api/users', { method: 'POST', body: { login_account: 'p6mgr', name: '阶段6负责人', password: 'MgrP6@Pass2026!', role_id: 3, dept_id: 1, employee_no: 'P6001' } })
  const mgr = client()
  await login(mgr, 'p6mgr', 'MgrP6@Pass2026!', 'MgrP6New@2026!')
  ck('非管理员读取配置403', (await mgr.req('/api/config')).status === 403)
  ck('非管理员触发备份403', (await mgr.req('/api/backups', { method: 'POST' })).status === 403)
  ck('非管理员备份列表403', (await mgr.req('/api/backups')).status === 403)

  // 配置区间校验与保存
  const cfg = (await admin.req('/api/config')).data
  ck('配置接口返回可编辑项与固定项', (cfg.items || []).length >= 11 && (cfg.fixed || []).length >= 4)
  ck('上传上限区间校验', (await admin.req('/api/config', { method: 'PUT', body: { changes: [{ key: 'uploadMaxSizeMb', value: 999 }] } })).status === 422)
  ck('非法文件类型校验', (await admin.req('/api/config', { method: 'PUT', body: { changes: [{ key: 'allowedFileTypes', value: ['exe'] }] } })).status === 422)
  const saved = await admin.req('/api/config', { method: 'PUT', body: { changes: [{ key: 'backupKeepCount', value: 2 }, { key: 'siteNameZh', value: 'CertiMax 阶段6测试' }] } })
  ck('配置保存成功', saved.status === 200 && saved.data.updated === 2, JSON.stringify(saved.data))
  ck('配置变更写审计', !!db.prepare("SELECT 1 FROM audit_logs WHERE action='CONFIG_UPDATE' AND detail_json LIKE '%backupKeepCount%'").get())

  // 即时生效：上传上限改为 1MB 后，2MB 文件被 multer 拒绝
  await admin.req('/api/config', { method: 'PUT', body: { changes: [{ key: 'uploadMaxSizeMb', value: 1 }] } })
  const creds = await admin.req('/api/credentials', { method: 'POST', body: {
    category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', name: 'P6上传凭证',
    owner_user_id: (await (await fetch(BASE + '/api/auth/me', { headers: { Cookie: admin.cookie } })).json()).data.id,
    owner_dept_id: 1, expiry_date: '2028-01-01', tags: []
  } })
  const big = new Uint8Array(2 * 1024 * 1024).fill(65)
  const fd = new FormData()
  fd.append('file', new Blob([big], { type: 'application/pdf' }), 'big.pdf')
  const up = await fetch(BASE + `/api/files/credential/${creds.data.id}`, { method: 'POST', headers: { Cookie: admin.cookie, 'X-Requested-With': 'XMLHttpRequest' }, body: fd })
  ck('上传上限即时生效（2MB 被拒）', up.status === 422, `status=${up.status}`)
  await admin.req('/api/config', { method: 'PUT', body: { changes: [{ key: 'uploadMaxSizeMb', value: 20 }] } })

  // 健康检查：公共接口最小化，详细健康信息仅超管可访问
  const health = (await (await fetch(BASE + '/api/health')).json()).data
  ck('公共健康检查仅返回最小必要信息', health.status === 'up' && Object.keys(health).sort().join(',') === 'status,time',
    JSON.stringify(health).slice(0, 160))
  const healthDetailAnon = await fetch(BASE + '/api/health/detail')
  ck('详细健康检查未鉴权拒绝', healthDetailAnon.status === 401, `status=${healthDetailAnon.status}`)
  const healthDetail = (await (await fetch(BASE + '/api/health/detail', { headers: { Cookie: admin.cookie, 'X-Requested-With': 'XMLHttpRequest' } })).json()).data
  ck('详细健康检查含数据库/磁盘/任务字段', healthDetail.status === 'up' && healthDetail.database && healthDetail.disk && 'lastJob' in healthDetail,
    JSON.stringify(healthDetail).slice(0, 160))

  const dataDir = process.env.CERTIMAX_DATA_DIR ? path.resolve(backendRoot, process.env.CERTIMAX_DATA_DIR) : path.join(backendRoot, 'data')
  // 备份 Web 接口：先放一个附件文件，验证附件目录被打包
  const testUploads = path.join(dataDir, 'uploads')
  fs.mkdirSync(testUploads, { recursive: true })
  fs.writeFileSync(path.join(testUploads, 'phase6-test.txt'), 'phase6')
  const created = await admin.req('/api/backups', { method: 'POST' })
  ck('手动触发备份成功', created.status === 200 && created.data.status === 'SUCCESS', JSON.stringify(created.data).slice(0, 160))
  const backupId = created.data?.id
  const fileName = created.data?.file_name
  ck('备份生成 sha256', !!created.data?.sha256 && created.data.sha256.length === 64)
  const backupsDir = process.env.CERTIMAX_BACKUPS_DIR ? path.resolve(backendRoot, process.env.CERTIMAX_BACKUPS_DIR) : path.join(dataDir, 'backups')
  const zipPath = path.join(backupsDir, fileName)
  ck('备份文件存在', fs.existsSync(zipPath), zipPath)
  // 检查包内容（JSZip 已在依赖树中）
  const buf = fs.readFileSync(zipPath)
  const zip = await JSZip.loadAsync(buf)
  const names = Object.keys(zip.files)
  ck('备份含数据库快照与附件目录', names.includes('certimax.db') && names.some((n) => n.startsWith('uploads/')), names.join(','))
  ck('备份不含主密钥', !names.some((n) => /master\.key|keys\//.test(n)), names.join(','))
  const verify = await admin.req(`/api/backups/${backupId}/verify`, { method: 'POST' })
  ck('备份校验通过', verify.status === 200 && verify.data.ok === true)
  ck('校验写审计', !!db.prepare("SELECT 1 FROM audit_logs WHERE action='BACKUP_VERIFY'").get())
  const dl = await fetch(BASE + `/api/backups/${backupId}/download`, { headers: { Cookie: mgr.cookie, 'X-Requested-With': 'XMLHttpRequest' } })
  ck('下载需权限（非管理员403）', dl.status === 403, `status=${dl.status}`)
  const dlOk = await fetch(BASE + `/api/backups/${backupId}/download`, { headers: { Cookie: admin.cookie, 'X-Requested-With': 'XMLHttpRequest' } })
  ck('管理员可下载备份', dlOk.status === 200, `status=${dlOk.status}`)
  ck('下载写审计', !!db.prepare("SELECT 1 FROM audit_logs WHERE action='BACKUP_DOWNLOAD'").get())
  const list = await admin.req('/api/backups?page=1&pageSize=10')
  ck('备份列表含记录', list.status === 200 && list.data.total >= 1, `total=${list.data?.total}`)
  ck('无恢复接口', (await admin.req(`/api/backups/${backupId}/restore`, { method: 'POST' })).status === 404)

  // 保留策略：backupKeepCount=2，连续备份后旧记录被删除并写审计
  await admin.req('/api/backups', { method: 'POST' })
  await admin.req('/api/backups', { method: 'POST' })
  const active = db.prepare('SELECT COUNT(*) n FROM backups WHERE deleted_at IS NULL AND status=\'SUCCESS\'').get().n
  ck('保留策略生效（≤2 份）', active <= 2, `active=${active}`)
  ck('清理旧备份写审计', !!db.prepare("SELECT 1 FROM audit_logs WHERE action='BACKUP_CLEANUP'").get())

  // 删除备份写审计
  const beforeDel = db.prepare('SELECT id FROM backups WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1').get()
  await admin.req(`/api/backups/${beforeDel.id}`, { method: 'DELETE' })
  ck('删除备份写审计', !!db.prepare("SELECT 1 FROM audit_logs WHERE action='BACKUP_DELETE'").get())

  // 恢复脚本（独立临时目录，不触碰当前数据目录）
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'certimax-restore-'))
  const env = { ...process.env, CERTIMAX_DATA_DIR: path.join(tmp, 'data'), CERTIMAX_BOOTSTRAP_DIR: path.join(tmp, 'bootstrap'),
    CERTIMAX_LOG_DIR: path.join(tmp, 'logs'), CERTIMAX_DISABLE_JOBS: '1', CERTIMAX_ADMIN_PASSWORD: 'Restore@Init2026!' }
  const init = spawnSync(process.execPath, ['scripts/init-admin.js'], { cwd: backendRoot, env, encoding: 'utf-8' })
  ck('恢复测试库初始化', init.status === 0, init.stderr?.slice(-120))
  const dbFile = path.join(env.CERTIMAX_DATA_DIR, 'certimax.db')
  db2Write(dbFile, '恢复前标记凭证')
  const bk = spawnSync(process.execPath, ['scripts/backup.js'], { cwd: backendRoot, env, encoding: 'utf-8' })
  ck('备份脚本执行成功', bk.status === 0, bk.stdout?.slice(-120))
  const bkFile = (bk.stdout || '').match(/成功：(\S+?\.zip(?:\.enc)?)/)?.[1]
  db2Write(dbFile, '备份后新增凭证')
  const rs = spawnSync(process.execPath, ['scripts/restore.js', bkFile, '--confirmed-stopped'], { cwd: backendRoot, env, encoding: 'utf-8' })
  ck('恢复脚本执行成功', rs.status === 0, rs.stdout?.slice(-160) + rs.stderr?.slice(-160))
  const restoredDb = new Database(dbFile, { readonly: true })
  const namesAfter = restoredDb.prepare('SELECT name FROM credentials').all().map((r) => r.name)
  ck('恢复后数据回到备份点', namesAfter.includes('恢复前标记凭证') && !namesAfter.includes('备份后新增凭证'), namesAfter.join(','))
  ck('恢复写审计', !!restoredDb.prepare("SELECT 1 FROM audit_logs WHERE action='BACKUP_RESTORE'").get())
  restoredDb.close()
  fs.rmSync(tmp, { recursive: true, force: true })

  console.log(`\n阶段 6 集成测试结果：${pass} passed / ${fail} failed`)
  if (fail) process.exitCode = 1
}

function db2Write(file, name) {
  const db = new Database(file)
  const now = new Date().toISOString()
  db.prepare(`INSERT INTO credentials (category, subcategory, name, owner_user_id, owner_dept_id, lifecycle, is_long_term,
    tags, cost_currency, created_by, created_at, updated_by, updated_at)
    VALUES ('QUALIFICATION','BIZ_QUALIFICATION',?,1,1,'ACTIVE',0,'[]','CNY',1,?,1,?)`).run(name, now, now)
  db.close()
}

run().catch((e) => { console.error('测试异常：', e); process.exit(1) })
