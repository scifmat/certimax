// 临时冒烟测试：验证状态仓库与业务规则（不进入交付物）
import { createServer } from 'vite'
import { createPinia, setActivePinia } from 'pinia'

const server = await createServer({ server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } })
const { useAppStore } = await server.ssrLoadModule('/src/stores/app.js')
setActivePinia(createPinia())
const s = useAppStore()

let fails = 0
const assert = (cond, msg) => {
  if (!cond) fails += 1
  console.log(cond ? 'ok  ' : 'FAIL', msg)
}
const throws = (fn, msg) => {
  try {
    fn()
    fails += 1
    console.log('FAIL (no throw)', msg)
  } catch (e) {
    console.log('ok  ', msg, '→', e.message)
  }
}

// 1. 种子数据
assert(s.credentials.length === 38, 'seed credentials 38')
assert(new Set(s.credentials.map((c) => c.category)).size === 4, '4 categories')
const disp = {}
for (const c of s.credentials) {
  const st = s.stateOf(c)
  disp[st.display] = (disp[st.display] || 0) + 1
}
console.log('display distribution', disp)
assert(['NORMAL', 'EXPIRING', 'RENEWING', 'EXPIRED', 'ARCHIVED'].every((k) => disp[k]), 'all display statuses present')
assert(s.credentials.some((c) => c.isLongTerm && !c.expiryDate), 'long-term with empty expiry')
console.log('notifications', s.notifications.length, 'audit', s.auditLogs.length, 'changeLogs', s.changeLogs.length)

// 2. 登录
let r = s.login('admin', 'wrong')
assert(!r.ok, 'wrong password rejected')
r = s.login('gao', 'Certi@2026')
assert(!r.ok && /停用/.test(r.message), 'disabled rejected: ' + r.message)
r = s.login('xu', 'Certi@2026')
assert(!r.ok && /锁定/.test(r.message), 'locked rejected: ' + r.message)
r = s.login('admin', 'Admin@2026!')
assert(r.ok && r.needChangePassword, 'admin first login needs change')
assert(s.hasPermission('user:manage') && !s.canViewSecret, 'admin perms; no secret view by default')
s.changeOwnPassword({ oldPassword: 'Admin@2026!', newPassword: 'Xw7#Kp2!mQz', confirmPassword: 'Xw7#Kp2!mQz' })
assert(!s.isLoggedIn && !s.bootstrap.initialPasswordFileExists, 'logged out after change; bootstrap file removed')
r = s.login('admin', 'Xw7#Kp2!mQz')
assert(r.ok && !r.needChangePassword, 'login with new password')
for (let i = 0; i < 5; i += 1) s.login('sun', 'bad')
r = s.login('sun', 'Certi@2026')
assert(!r.ok && /锁定/.test(r.message), '5 failures lock: ' + r.message)
s.resetDemoData()

// 3. 普通员工
r = s.login('wang', 'Certi@2026')
assert(r.ok, 'wang login')
const vis = s.visibleCredentials.map((c) => c.id).sort((a, b) => a - b)
console.log('wang visible', vis, 'tasks', s.visibleTasks.map((t) => t.id))
assert(vis.length === 5, 'wang sees 5 credentials')
throws(() => s.createCredential({ name: 'x' }), 'employee cannot create credential')
throws(() => s.viewSecret(401, 'PLATFORM_PASSWORD', 'Certi@2026'), 'employee cannot view secret')
assert(s.myNotifications.filter((n) => !n.isRead).length > 0, 'wang has unread notifications: ' + s.unreadCount)

// 4. 部门负责人
s.logout()
s.login('chen', 'Certi@2026')
const chenIds = s.visibleCredentials.map((c) => c.id).sort((a, b) => a - b)
console.log('chen visible', chenIds.length, chenIds)
assert(chenIds.length === 13, 'chen sees dept tree credentials')
assert(s.canViewSecret, 'chen has user-level secret grant')
assert(s.viewSecret(408, 'PLATFORM_PASSWORD', 'Certi@2026') === 'Erp!Admin09', 'chen views secret in scope')
throws(() => s.viewSecret(401, 'PLATFORM_PASSWORD', 'Certi@2026'), 'chen cannot view out-of-scope secret')

// 5. 证书管理员
s.logout()
s.login('zhou', 'Certi@2026')
assert(s.visibleCredentials.length === 38, 'cert admin sees all')
assert(s.viewSecret(401, 'PLATFORM_PASSWORD', 'Certi@2026') === 'Tax#2026!etax', 'secret view returns plain')
throws(() => s.viewSecret(401, 'PLATFORM_PASSWORD', 'bad'), 'wrong confirm password rejected')
throws(() => s.createCredential({ name: '', category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', ownerUserId: 2, ownerDeptId: 2 }), 'empty name rejected')
throws(
  () => s.createCredential({ name: 'x', category: 'QUALIFICATION', subcategory: 'BIZ_QUALIFICATION', ownerUserId: 12, ownerDeptId: 10, expiryDate: '2027-01-01' }),
  'disabled owner rejected'
)
throws(
  () =>
    s.createCredential({
      name: 'x',
      category: 'PLATFORM',
      subcategory: 'GOV_PLATFORM',
      ownerUserId: 2,
      ownerDeptId: 2,
      isLongTerm: true,
      platformName: '电子税务局',
      accountIdentifier: 'tax_admin',
      accountType: '主账号',
      permissionLevel: '高',
      accountOwnerUserId: 2
    }),
  'duplicate platform account rejected'
)
throws(
  () =>
    s.createCredential({
      name: 'x',
      category: 'CA',
      subcategory: 'ORG_CA',
      ownerUserId: 2,
      ownerDeptId: 2,
      expiryDate: '2027-01-01',
      caBrand: 'A',
      certificateSerial: '1',
      privateKeyLocation: '柜',
      pinPasswordHint: '123456'
    }),
  'suspicious pin hint rejected'
)
const created = s.createCredential({ name: '测试凭证', category: 'QUALIFICATION', subcategory: 'SYSTEM_CERT', ownerUserId: 2, ownerDeptId: 2, expiryDate: '2027-06-30' })
assert(created.id && s.changeLogsOf(created.id).some((l) => l.fieldName === '_create'), 'credential created with change log')
assert(s.defaultDueDate(created) === '2027-01-20', 'default due date: ' + s.defaultDueDate(created))

// 6. 续期流程
const t = s.createTask({ credentialId: created.id, assigneeUserId: 7, dueDate: '2026-12-28' })
throws(() => s.createTask({ credentialId: created.id, assigneeUserId: 7, dueDate: '2026-12-28' }), 'second open task rejected')
throws(() => s.archiveCredential(created.id, 'x'), 'archive with open task rejected')
s.startTask(t.id)
throws(() => s.submitTask(t.id), 'submit without evidence rejected')
const pdfHead = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34])
const file = new File([pdfHead, new Uint8Array(100)], '新证.pdf', { type: 'application/pdf' })
await s.uploadFile('TASK', t.id, file)
const badFile = new File([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])], 'fake.pdf', { type: 'application/pdf' })
try {
  await s.uploadFile('TASK', t.id, badFile)
  fails += 1
  console.log('FAIL magic byte check')
} catch (e) {
  console.log('ok   magic byte check →', e.message)
}
s.submitTask(t.id)
throws(() => s.completeTask(t.id, { newExpiryDate: '2026-01-01' }), 'past new expiry rejected')
s.completeTask(t.id, { newExpiryDate: '2029-06-30', completionNotes: 'ok' })
assert(s.credentialById(created.id).expiryDate === '2029-06-30' && s.taskById(t.id).status === 'COMPLETED', 'write-back and completion')
assert(s.myNotifications.some((n) => n.title.includes('续期已完成')), 'completion notification')

// 7. 用户管理边界
s.logout()
s.login('admin', 'Admin@2026!')
throws(() => s.disableUser(9), 'disable user with open tasks rejected')
throws(() => s.disableUser(1), 'cannot disable self')
throws(() => s.setSuperAdmin(1, false), 'cannot remove own super flag')
throws(() => s.updateRole(1, { name: 'x', dataScope: 'ALL', permissions: [] }), 'locked role cannot be edited')
assert(s.syncUserCredentialDept(7) >= 0, 'sync dept runs')

// 8. 预警计算
const sum = s.runAlertJob()
console.log('alert summary', JSON.stringify(sum))
assert(sum.scanned > 0 && sum.generated > 0, 'alert job generates notifications')
const sum2 = s.runAlertJob()
assert(sum2.generated === 0, 'second run deduped: ' + sum2.generated)

// 9. 导入导出
const { createSampleImportFile, parseSpreadsheet } = await server.ssrLoadModule('/src/utils/excel.js')
const sample = createSampleImportFile()
const parsed = await parseSpreadsheet(sample)
console.log('parsed rows', parsed.rows.length)
const report = s.validateImportRows(parsed.rows, sample.name)
console.log('import report', report.total, report.okCount, report.errorCount, report.errorRows.map((e) => `${e.rowNo}:${e.reasons.join('|')}`))
assert(report.okCount === 2 && report.errorCount === 5, 'import validation 2 ok / 5 error')
const n = s.confirmImport(report.batchId)
assert(n === 2 && s.credentials.length === 41, 'confirm import adds 2')
const rows = s.buildExportRows(s.visibleCredentials.filter((c) => c.category === 'PLATFORM'))
const tax = rows.find((x) => x['凭证名称'] === '电子税务局（企业主账号）')
assert(tax['密码 / PIN'] === '[已脱敏]' && tax['账号/登录名'].includes('****') && tax['绑定手机'] === '138****5678', 'export masking: ' + JSON.stringify([tax['密码 / PIN'], tax['账号/登录名'], tax['绑定手机']]))

// 10. 重置
s.resetDemoData()
assert(s.credentials.length === 38, 'reset restores seed')

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED')
await server.close()
process.exit(fails ? 1 : 0)
