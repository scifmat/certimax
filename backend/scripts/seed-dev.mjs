// 本地开发演示数据生成器（不随业务迁移执行）。
// 用法：CERTIMAX_DATA_DIR=./data-dev CERTIMAX_BOOTSTRAP_DIR=./data-dev/bootstrap node scripts/seed-dev.mjs
// 仅面向全新/空的独立数据目录：先执行迁移与基础种子，再写入四类凭证、续期任务、通知、审计、
// 附件、敏感信息、导入批次等，便于本地试用；绝不触碰默认交付库（需显式设置 CERTIMAX_DATA_DIR）。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const backendRoot = path.resolve(__dirname, '..')
const dataDir = process.env.CERTIMAX_DATA_DIR ? path.resolve(backendRoot, process.env.CERTIMAX_DATA_DIR) : null
if (!dataDir || path.resolve(dataDir) === path.join(backendRoot, 'data')) {
  console.error('[seed-dev] 拒绝执行：请显式设置 CERTIMAX_DATA_DIR 到独立目录（如 ./data-dev），不得指向默认交付库 ./data')
  process.exit(1)
}
const dbPath = path.join(dataDir, 'certimax.db')
if (fs.existsSync(dbPath)) {
  console.error(`[seed-dev] 目标库已存在：${dbPath}；为避免重复写入，请先删除该目录再执行`)
  process.exit(1)
}
fs.mkdirSync(path.join(dataDir, 'keys'), { recursive: true })
fs.mkdirSync(path.join(dataDir, 'uploads', 'demo'), { recursive: true })

// 动态日期（Asia/Shanghai 自然日）
function todayShanghai() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())
  const g = (t) => parts.find((p) => p.type === t).value
  return `${g('year')}-${g('month')}-${g('day')}`
}
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const iso = () => new Date().toISOString()
const today = todayShanghai()

// 动态导入业务模块（确保 config 读到上面的独立数据目录）
const { hashPassword } = await import('../src/utils/password.js')
const { encryptSecret, loadMasterKey } = await import('../src/utils/crypto.js')
loadMasterKey() // 由应用自身生成 32 字节 base64 主密钥（开发库独立）
const { runMigrations } = await import('../scripts/migrate.js')
const { seedBaseData } = await import('../src/db/seeds.js')

await runMigrations({ backup: false })
seedBaseData()
const db = new Database(dbPath)
const pwd = await hashPassword('DZUemth324*@')
const now = iso()

// ---------- 部门（含负责人） ----------
const deptInsert = db.prepare('INSERT INTO departments (name, parent_id, manager_user_id, sort_order, created_at, updated_at) VALUES (?,?,?,?,?,?)')
const dRoot = Number(deptInsert.run('集团总部', null, null, 0, now, now).lastInsertRowid)
const dTech = Number(deptInsert.run('技术部', dRoot, null, 1, now, now).lastInsertRowid)
const dDev = Number(deptInsert.run('研发组', dTech, null, 2, now, now).lastInsertRowid)
const dOps = Number(deptInsert.run('运维组', dTech, null, 3, now, now).lastInsertRowid)
const dMarket = Number(deptInsert.run('市场部', dRoot, null, 4, now, now).lastInsertRowid)
const dFinance = Number(deptInsert.run('财务部', dRoot, null, 5, now, now).lastInsertRowid)
const dHr = Number(deptInsert.run('人力资源部', dRoot, null, 6, now, now).lastInsertRowid)
// 根部门已有种子（总部），把它变为集团总部并作为父级？种子根部门 id=1，上面又建了一个根。
// 删除刚建的多余根并把种子根作为顶级，保持结构清晰。
const seedRoot = db.prepare('SELECT id FROM departments WHERE parent_id IS NULL ORDER BY id LIMIT 1').get()?.id
if (seedRoot && seedRoot !== dRoot) {
  db.prepare('UPDATE departments SET name=?, parent_id=? WHERE id=?').run('集团总部', null, seedRoot)
  for (const id of [dTech, dMarket, dFinance, dHr]) db.prepare('UPDATE departments SET parent_id=? WHERE id=?').run(seedRoot, id)
  db.prepare('DELETE FROM departments WHERE id=?').run(dRoot)
}

// ---------- 用户（4 角色） ----------
const userInsert = db.prepare(`INSERT INTO users (login_account,name,password_hash,role_id,dept_id,employee_no,is_super_admin,status,employment_status,must_change_password,password_changed_at,created_at,updated_at)
  VALUES (?,?,?,?,?,?,?,?,?,0,?,?,?)`)
function mkUser(account, name, role, dept, no, superAdmin = 0) {
  return Number(userInsert.run(account, name, pwd, role, dept, no, superAdmin, 'ENABLED', 'ACTIVE', now, now, now).lastInsertRowid)
}
const admin = mkUser('admin', '系统管理员', 1, seedRoot, 'A001', 1)
const certAdmin = mkUser('certadmin', '证书管理员张三', 2, seedRoot, 'A002')
const deptMgr = mkUser('deptmgr', '部门经理李四', 3, dTech, 'A003')
const empWang = mkUser('employee', '普通员工王五', 4, dDev, 'A004')
const empZhao = mkUser('employeeb', '市场员工赵六', 4, dMarket, 'A005')
const empSun = mkUser('employeesun', '员工孙七', 4, dOps, 'A006')
const finMgr = mkUser('finmgr', '财务经理周八', 3, dFinance, 'A007')
const hrMgr = mkUser('hrmgr', '人事经理吴九', 3, dHr, 'A008')
// 设置部门负责人
db.prepare('UPDATE departments SET manager_user_id=? WHERE id=?').run(deptMgr, dTech)
db.prepare('UPDATE departments SET manager_user_id=? WHERE id=?').run(finMgr, dFinance)
db.prepare('UPDATE departments SET manager_user_id=? WHERE id=?').run(hrMgr, dHr)

// 常用字段
const credCols = ['category','subcategory','name','owner_user_id','owner_dept_id','custodian_user_id','account_owner_user_id',
  'lifecycle','is_long_term','effective_date','expiry_date','review_date','issuing_authority','notes','tags','silence_until','silence_reason',
  'certificate_number','scope','original_location','holder_name','major_or_specialty','education_level','continuing_education_required','continuing_education_status',
  'ca_brand','certificate_serial','fingerprint_sha256','covered_domains','purchase_platform','cost_cents','cost_currency','purchase_date','renewal_date',
  'auto_renewal','deployment_location','private_key_location','pin_password_hint','platform_name','account_identifier','account_type','login_url',
  'registration_info','associated_phone','associated_email','permission_level','mfa_enabled','last_password_change','ext_json','archived_at','archived_by',
  'archive_reason','created_by','created_at','updated_by','updated_at']
const credInsert = db.prepare(`INSERT INTO credentials (${credCols.join(',')}) VALUES (${credCols.map(() => '?').join(',')})`)
function mkCred(o) {
  const base = {
    category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', owner_user_id: certAdmin, owner_dept_id: seedRoot,
    custodian_user_id: null, account_owner_user_id: null, lifecycle: 'ACTIVE', is_long_term: 0,
    effective_date: addDays(today, -365), expiry_date: null, review_date: null, issuing_authority: null, notes: null, tags: '[]',
    silence_until: null, silence_reason: null,
    certificate_number: null, scope: null, original_location: null, holder_name: null, major_or_specialty: null,
    education_level: null, continuing_education_required: 0, continuing_education_status: null,
    ca_brand: null, certificate_serial: null, fingerprint_sha256: null, covered_domains: null, purchase_platform: null,
    cost_cents: null, cost_currency: 'CNY', purchase_date: null, renewal_date: null, auto_renewal: 0,
    deployment_location: null, private_key_location: null, pin_password_hint: null,
    platform_name: null, account_identifier: null, account_type: null, login_url: null, registration_info: null,
    associated_phone: null, associated_email: null, permission_level: null, mfa_enabled: 0, last_password_change: null,
    ext_json: null, archived_at: null, archived_by: null, archive_reason: null, created_by: certAdmin, created_at: now, updated_by: certAdmin, updated_at: now
  }
  const row = { ...base, ...o }
  const id = Number(credInsert.run(...credCols.map((c) => row[c] ?? null)).lastInsertRowid)
  db.prepare('INSERT INTO change_logs (credential_id,field_name,old_value,new_value,changed_by,change_source,changed_at) VALUES (?,?,?,?,?,?,?)')
    .run(id, '_create', '', '导入创建（开发演示数据）', row.created_by, 'IMPORT', now)
  return id
}

// ---------- 凭证：四类 + 多状态 ----------
const c1 = mkCred({ name: '企业营业执照', subcategory: 'BIZ_QUALIFICATION', expiry_date: addDays(today, 45), certificate_number: '91310000MA1K3XYZ12', original_location: '行政部档案柜 A-1', tags: '["重要","公司资质"]', issuing_authority: '市场监督管理局' })
const c2 = mkCred({ name: '高新技术企业证书', subcategory: 'SYSTEM_CERT', expiry_date: addDays(today, 12), certificate_number: 'GR202431000888', original_location: '行政部档案柜 A-2', tags: '["技术资质"]', owner_user_id: deptMgr, owner_dept_id: dTech })
const c3 = mkCred({ name: 'ISO9001 质量管理体系认证', subcategory: 'SYSTEM_CERT', expiry_date: addDays(today, 25), certificate_number: 'CN24Q10086', tags: '["体系认证"]', owner_user_id: deptMgr, owner_dept_id: dTech })
const c4 = mkCred({ name: '软件企业认定证书', subcategory: 'PRODUCT_LICENSE', expiry_date: addDays(today, 70), certificate_number: '软企认字2024-1123', owner_user_id: empWang, owner_dept_id: dDev, custodian_user_id: certAdmin })
const c5 = mkCred({ name: '食品经营许可证', subcategory: 'BIZ_QUALIFICATION', expiry_date: addDays(today, -6), certificate_number: 'JY13101000012345', tags: '["已过期"]', owner_user_id: empZhao, owner_dept_id: dMarket })
const c6 = mkCred({ name: '增值电信业务经营许可证', subcategory: 'PRODUCT_LICENSE', expiry_date: addDays(today, 3), certificate_number: 'B2-20240188', owner_user_id: certAdmin, owner_dept_id: seedRoot })

const c7 = mkCred({ category: 'PERSONAL', subcategory: 'EDUCATION', name: '王五-本科毕业证', holder_name: '王五', major_or_specialty: '计算机科学与技术', education_level: '本科', owner_user_id: empWang, owner_dept_id: dDev, expiry_date: null, is_long_term: 1, certificate_number: '1042220240100123' })
const c8 = mkCred({ category: 'PERSONAL', subcategory: 'PROFESSIONAL', name: '李四-高级工程师职称', holder_name: '李四', major_or_specialty: '软件工程', education_level: '本科', continuing_education_required: 1, continuing_education_status: '进行中', expiry_date: addDays(today, 18), certificate_number: 'ZG2024-00991', owner_user_id: deptMgr, owner_dept_id: dTech, tags: '["职称"]' })
const c9 = mkCred({ category: 'PERSONAL', subcategory: 'SKILL', name: '赵六-注册会计师', holder_name: '赵六', major_or_specialty: '会计学', expiry_date: addDays(today, 95), certificate_number: 'CPA2024-7788', owner_user_id: empZhao, owner_dept_id: dMarket })
const c10 = mkCred({ category: 'PERSONAL', subcategory: 'SKILL', name: '孙七-网络工程师', holder_name: '孙七', major_or_specialty: '网络工程', expiry_date: addDays(today, 8), certificate_number: 'NET-2024-2331', owner_user_id: empSun, owner_dept_id: dOps })

const c11 = mkCred({ category: 'CA', subcategory: 'ORG_CA', name: '企业机构 CA 证书', ca_brand: 'CFCA', certificate_serial: '4A3B2C1D9E8F7A60', fingerprint_sha256: 'a'.repeat(64), covered_domains: 'certimax.example.com', purchase_platform: 'CFCA', cost_cents: 120000, purchase_date: addDays(today, -300), renewal_date: addDays(today, -60), auto_renewal: 1, deployment_location: '生产环境负载均衡', private_key_location: '硬件加密机 HSM-01', pin_password_hint: '见密钥托管台账', expiry_date: addDays(today, 60), tags: '["CA","生产"]', owner_user_id: certAdmin, owner_dept_id: seedRoot, custodian_user_id: empSun })
const c12 = mkCred({ category: 'CA', subcategory: 'SSL_TLS', name: '官网 SSL/TLS 证书', ca_brand: 'DigiCert', certificate_serial: '9F8E7D6C5B4A3921', fingerprint_sha256: 'b'.repeat(64), covered_domains: 'www.example.com, example.com', purchase_platform: 'DigiCert', cost_cents: 88000, deployment_location: 'CDN', expiry_date: addDays(today, 7), owner_user_id: empSun, owner_dept_id: dOps, tags: '["SSL"]' })
const c13 = mkCred({ category: 'CA', subcategory: 'DEVICE_CA', name: '设备证书-网关集群', ca_brand: 'GlobalSign', certificate_serial: '1A2B3C4D5E6F7089', fingerprint_sha256: 'c'.repeat(64), deployment_location: '机房网关', expiry_date: addDays(today, 2), auto_renewal: 1, owner_user_id: empSun, owner_dept_id: dOps })
const c14 = mkCred({ category: 'CA', subcategory: 'PERSONAL_CA', name: '个人 CA 证书-李四', ca_brand: 'CFCA', certificate_serial: 'DEADBEEF12345678', fingerprint_sha256: 'd'.repeat(64), expiry_date: addDays(today, -20), lifecycle: 'ARCHIVED', archived_at: now, archived_by: certAdmin, archive_reason: '人员证书已过期归档', owner_user_id: deptMgr, owner_dept_id: dTech })

const c15 = mkCred({ category: 'PLATFORM', subcategory: 'GOV_PLATFORM', name: '电子税务局-企业账号', platform_name: '国家税务总局电子税务局', account_identifier: '91310000MA1K3XYZ12', account_type: '主账号', login_url: 'https://etax.chinatax.gov.cn', permission_level: '高', mfa_enabled: 1, last_password_change: addDays(today, -35), associated_phone: '138****1234', associated_email: 'finance@example.com', expiry_date: addDays(today, 120), owner_user_id: finMgr, owner_dept_id: dFinance, custodian_user_id: certAdmin, tags: '["财税","重要"]' })
const c16 = mkCred({ category: 'PLATFORM', subcategory: 'BIZ_CLOUD', name: '阿里云-生产控制台', platform_name: '阿里云', account_identifier: 'ops@example.com', account_type: '管理员', login_url: 'https://console.aliyun.com', permission_level: '高', mfa_enabled: 1, last_password_change: addDays(today, -12), associated_phone: '139****5678', expiry_date: addDays(today, 30), owner_user_id: empSun, owner_dept_id: dOps, account_owner_user_id: certAdmin })
const c17 = mkCred({ category: 'PLATFORM', subcategory: 'THIRD_PARTY', name: '微信公众平台-企业号', platform_name: '微信公众平台', account_identifier: 'certimax_official', account_type: '主账号', login_url: 'https://mp.weixin.qq.com', permission_level: '中', mfa_enabled: 1, expiry_date: addDays(today, 14), owner_user_id: empZhao, owner_dept_id: dMarket })
const c18 = mkCred({ category: 'PLATFORM', subcategory: 'DEV_ACCOUNT', name: 'GitHub 企业版-组织账号', platform_name: 'GitHub', account_identifier: 'certimax-org', account_type: '管理员', login_url: 'https://github.com', permission_level: '高', mfa_enabled: 1, expiry_date: addDays(today, 200), owner_user_id: empWang, owner_dept_id: dDev, tags: '["研发"]' })
const c19 = mkCred({ category: 'PLATFORM', subcategory: 'BIZ_CLOUD', name: '腾讯云-测试环境', platform_name: '腾讯云', account_identifier: 'dev@example.com', account_type: '子账号', login_url: 'https://console.cloud.tencent.com', permission_level: '中', expiry_date: addDays(today, 1), owner_user_id: empWang, owner_dept_id: dDev })

// ---------- 敏感信息（加密存储） ----------
const secIns = db.prepare(`INSERT OR REPLACE INTO credential_secrets (credential_id,secret_type,encrypted_value,iv,auth_tag,key_version,created_by,created_at,updated_by,updated_at)
  VALUES (?,?,?,?,?,1,?,?,?,?)`)
function mkSecret(credId, type, plain) {
  const { encrypted, iv, authTag } = encryptSecret(plain, credId, type)
  secIns.run(credId, type, encrypted, iv, authTag, certAdmin, now, certAdmin, now)
  db.prepare('INSERT INTO change_logs (credential_id,field_name,old_value,new_value,changed_by,change_source,changed_at) VALUES (?,?,?,?,?,?,?)')
    .run(credId, `敏感信息-${type}`, '（已变更）', '（已变更）', certAdmin, 'MANUAL', now)
}
mkSecret(c15, 'platform_password', 'DemoPass@E-tax2026')
mkSecret(c16, 'platform_password', 'Aliyun@Ops2026!')
mkSecret(c17, 'platform_password', 'WeChat@MP2026!')
mkSecret(c11, 'ca_pin', 'CA-PIN-2026-Demo')
mkSecret(c12, 'ca_pin', 'SSL-PIN-2026-Demo')

// ---------- 附件（真实文件落盘） ----------
const fileIns = db.prepare(`INSERT INTO credential_files (credential_id,file_name,stored_name,file_path,file_type,file_size,sha256,uploaded_by,created_at,deleted_at)
  VALUES (?,?,?,?,?,?,?,?,?,NULL)`)
function mkFile(credId, name, type, content) {
  const stored = crypto.randomUUID() + '.' + type
  const rel = path.join('demo', stored).replace(/\\/g, '/')
  fs.writeFileSync(path.join(dataDir, 'uploads', rel), content)
  const sha = crypto.createHash('sha256').update(content).digest('hex')
  fileIns.run(credId, name, stored, rel, type, Buffer.byteLength(content), sha, certAdmin, now)
}
mkFile(c1, '营业执照扫描件.pdf', 'pdf', '%PDF-1.4\nDemo business license\n%%EOF')
mkFile(c2, '高新证书.jpg', 'jpg', 'JPEG-demo-bytes')
mkFile(c11, 'CA证书信息.pdf', 'pdf', '%PDF-1.4\nDemo CA certificate\n%%EOF')
mkFile(c15, '税务账号说明.pdf', 'pdf', '%PDF-1.4\nDemo tax account\n%%EOF')

// ---------- 续期任务（状态多样，含逾期） ----------
const taskIns = db.prepare(`INSERT INTO renewal_tasks (credential_id,trigger_type,status,assignee_user_id,created_by,started_at,due_date,cost_actual_cents,cost_currency,new_expiry_date,new_is_long_term,new_review_date,completion_notes,cancel_reason,reject_reason,verified_by,verified_at,created_at,updated_at)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
function mkTask(credId, status, assignee, due, extra = {}) {
  const o = { trigger_type: 'MANUAL', status, assignee_user_id: assignee, created_by: certAdmin, started_at: status === 'PENDING' ? null : now,
    due_date: due, cost_actual_cents: null, cost_currency: 'CNY', new_expiry_date: null, new_is_long_term: 0, new_review_date: null,
    completion_notes: null, cancel_reason: null, reject_reason: null, verified_by: null, verified_at: null, created_at: now, updated_at: now, ...extra }
  return Number(taskIns.run(credId, o.trigger_type, o.status, o.assignee_user_id, o.created_by, o.started_at, o.due_date, o.cost_actual_cents, o.cost_currency,
    o.new_expiry_date, o.new_is_long_term, o.new_review_date, o.completion_notes, o.cancel_reason, o.reject_reason, o.verified_by, o.verified_at, o.created_at, o.updated_at).lastInsertRowid)
}
const t1 = mkTask(c2, 'IN_PROGRESS', empWang, addDays(today, -3)) // 逾期
const t2 = mkTask(c3, 'PENDING_VERIFY', deptMgr, addDays(today, 2))
const t3 = mkTask(c13, 'PENDING', empSun, addDays(today, 5))
const t4 = mkTask(c6, 'IN_PROGRESS', certAdmin, addDays(today, 1))
const t5 = mkTask(c12, 'COMPLETED', empSun, addDays(today, -10), { new_expiry_date: addDays(today, 365), completion_notes: '已续期一年', verified_by: certAdmin, verified_at: now })
const t6 = mkTask(c19, 'CANCELLED', empWang, addDays(today, -2), { cancel_reason: '账号合并，无需续期' })

// ---------- 通知 ----------
const notifIns = db.prepare(`INSERT INTO notifications (user_id,type,level,title,body,credential_id,task_id,link_type,is_read,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`)
function mkNotif(userId, type, level, title, body, credId = null, taskId = null, isRead = 0, linkType = credId ? 'CREDENTIAL' : (taskId ? 'TASK' : 'NONE')) {
  notifIns.run(userId, type, level, title, body, credId, taskId, linkType, isRead, now)
}
mkNotif(certAdmin, 'EXPIRY', 'URGENT', '紧急：增值电信业务经营许可证', '凭证即将到期（剩余 3 天），请尽快创建续期任务。', c6)
mkNotif(certAdmin, 'EXPIRY', 'WARNING', '警告：高新技术企业证书', '凭证即将到期（剩余 12 天）。', c2)
mkNotif(deptMgr, 'EXPIRY', 'ATTENTION', '关注：ISO9001 质量管理体系认证', '凭证即将到期（剩余 25 天）。', c3)
mkNotif(certAdmin, 'EXPIRY', 'EXPIRED', '已过期：食品经营许可证', '凭证已过期 6 天，请处理。', c5)
mkNotif(empWang, 'REVIEW', 'INFO', '复核提醒：GitHub 企业版-组织账号', '复核日期临近，请及时复核。', c18)
mkNotif(empWang, 'RENEWAL', 'URGENT', '续期任务逾期：高新技术企业证书', '任务 #' + t1 + ' 已逾期，请尽快完成。', c2, t1)
mkNotif(deptMgr, 'RENEWAL', 'INFO', '待验证：ISO9001 质量管理体系认证', '任务 #' + t2 + ' 已提交，请验证。', c3, t2)
mkNotif(admin, 'SYSTEM', 'INFO', '开发演示数据已就绪', '本地开发库已写入演示凭证、续期任务与通知。', null, null, 1)

// ---------- 变更历史（补充编辑记录） ----------
const logIns = db.prepare('INSERT INTO change_logs (credential_id,field_name,old_value,new_value,changed_by,change_source,changed_at) VALUES (?,?,?,?,?,?,?)')
logIns.run(c1, 'expiry_date', addDays(today, -320), addDays(today, 45), certAdmin, 'RENEWAL', now)
logIns.run(c3, 'lifecycle', '在用', '已归档', certAdmin, 'MANUAL', now)
logIns.run(c16, 'owner_user_id', '普通员工王五', '运维组员工孙七', certAdmin, 'MANUAL', now)

// ---------- 审计日志 ----------
const auditIns = db.prepare('INSERT INTO audit_logs (actor_user_id,actor_account,action,target_type,target_id,result,detail_json,ip_address,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
function mkAudit(action, targetType, targetId, actor = certAdmin, detail = {}) {
  auditIns.run(actor, actor === admin ? 'admin' : 'demo', action, targetType, targetId, 'SUCCESS', JSON.stringify(detail), '127.0.0.1', now)
}
mkAudit('CRED_CREATE', 'CREDENTIAL', c1); mkAudit('CRED_CREATE', 'CREDENTIAL', c11); mkAudit('CRED_CREATE', 'CREDENTIAL', c15)
mkAudit('SECRET_CREATE', 'CREDENTIAL', c15); mkAudit('SECRET_CREATE', 'CREDENTIAL', c11)
mkAudit('FILE_UPLOAD', 'CREDENTIAL', c1); mkAudit('TASK_CREATE', 'TASK', t1); mkAudit('TASK_CREATE', 'TASK', t2)
mkAudit('ALERT_JOB_RUN', 'SYSTEM', null, admin, { generated: 6, scanned: 18 })
mkAudit('BACKUP_CREATE', 'SYSTEM', null, admin, { fileName: 'demo-backup.zip', encrypted: false })

// ---------- 静默示例 ----------
db.prepare('UPDATE credentials SET silence_until=?, silence_reason=? WHERE id=?').run(addDays(today, 7), '等待外部年检材料', c4)

// ---------- 导入批次 ----------
const batchIns = db.prepare('INSERT INTO import_batches (file_name,total_rows,success_rows,fail_rows,error_file_path,imported_by,created_at) VALUES (?,?,?,?,?,?,?)')
batchIns.run('凭证批量导入-2026.xlsx', 12, 11, 1, null, certAdmin, now)
batchIns.run('资质证照补充导入.xlsx', 6, 6, 0, null, certAdmin, now)

db.close()
console.log(`[seed-dev] 完成：独立开发库 ${dbPath}`)
console.log(`[seed-dev] 部门 8 / 用户 8 / 凭证 19 / 任务 6 / 通知 8 / 敏感信息 5 / 附件 4 / 导入批次 2`)
console.log(`[seed-dev] 管理员账号 admin / 密码 DZUemth324*@（首次登录不再强制改密）`)
