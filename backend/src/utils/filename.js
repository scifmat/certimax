// 修复 multipart 文件名被 latin1 误解码的中文（P1-07）。
// 仅当转换后无替换字符且乱码特征减少时才采用，避免破坏原本正确的文件名。
const SUSPICIOUS = /[ÃÂÐðÑñÒòÓóÔôÕõÖöØøÙùÚúÛûÜüÝýÞþæÆçÇèÈéÉêÊëïÏ¸´]/u

export function fixOriginalName(name) {
  if (typeof name !== 'string' || !SUSPICIOUS.test(name)) return name
  try {
    const converted = Buffer.from(name, 'latin1').toString('utf8')
    if (converted === name || converted.includes('\uFFFD')) return name
    const before = (name.match(SUSPICIOUS) || []).length
    const after = (converted.match(SUSPICIOUS) || []).length
    return after < before ? converted : name
  } catch { return name }
}
