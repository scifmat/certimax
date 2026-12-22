// 006 companion：修复历史附件的 latin1 误解码中文文件名（P1-07）。
// 仅对疑似乱码且转换成功（无替换字符且乱码特征减少）的记录更新；失败保留原值。
const SUSPICIOUS = /[ÃÂÐðÑñÒòÓóÔôÕõÖöØøÙùÚúÛûÜüÝýÞþæÆçÇèÈéÉêÊëËïÏ¸´]/u

function fix(name) {
  if (typeof name !== 'string' || !SUSPICIOUS.test(name)) return null
  try {
    const converted = Buffer.from(name, 'latin1').toString('utf8')
    if (converted === name || converted.includes('\uFFFD')) return null
    const before = (name.match(SUSPICIOUS) || []).length
    const after = (converted.match(SUSPICIOUS) || []).length
    if (after >= before) return null
    return converted
  } catch { return null }
}

export function run(db) {
  let repaired = 0
  let skipped = 0
  for (const table of ['credential_files', 'renewal_task_files']) {
    const rows = db.prepare(`SELECT id, file_name FROM ${table}`).all()
    const update = db.prepare(`UPDATE ${table} SET file_name = ? WHERE id = ?`)
    for (const row of rows) {
      const converted = fix(row.file_name)
      if (converted) { update.run(converted, row.id); repaired++ }
      else skipped++
    }
  }
  try {
    db.prepare(`INSERT OR REPLACE INTO system_configs (config_key, config_value, value_type, description, updated_by, updated_at)
      VALUES ('lastFilenameRepair', ?, 'string', '006 迁移附件文件名修复记录', NULL, ?)`)
      .run(JSON.stringify({ repaired, skipped }), new Date().toISOString())
  } catch { /* system_configs 不可用时仅记录到迁移日志 */ }
  console.log(`  [006] 附件文件名修复：成功 ${repaired} 条，保留原值 ${skipped} 条`)
}
