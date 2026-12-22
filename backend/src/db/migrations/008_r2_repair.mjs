// 008 companion：幂等修复历史 import_batches.file_name 的 latin1 误解码中文文件名（R2-11）。
// 与 006 附件文件名修复同源：仅当转换后无替换字符且乱码特征减少时才更新。
// 交付库该文件 0 行，执行无副作用。
const SUSPICIOUS = /[ÃÂÐðÑñÒòÓóÔôÕõÖöØøÙùÚúÛûÜüÝýÞþæÆçÇèÈéÉêÊëïÏ¸´]/u

function fix(name) {
  if (typeof name !== 'string' || !SUSPICIOUS.test(name)) return null
  try {
    const converted = Buffer.from(name, 'latin1').toString('utf8')
    if (converted === name || converted.includes('\uFFFD')) return null
    const before = (name.match(SUSPICIOUS) || []).length
    const after = (converted.match(SUSPICIOUS) || []).length
    return after < before ? converted : null
  } catch { return null }
}

export function run(db) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='import_batches'").get()) return
  let repaired = 0
  const rows = db.prepare('SELECT id, file_name FROM import_batches').all()
  const update = db.prepare('UPDATE import_batches SET file_name = ? WHERE id = ?')
  for (const row of rows) {
    const converted = fix(row.file_name)
    if (converted) { update.run(converted, row.id); repaired++ }
  }
  console.log(`  [008] import_batches 文件名修复：成功 ${repaired} 条（共 ${rows.length} 条）`)
}
