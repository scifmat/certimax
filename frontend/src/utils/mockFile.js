// R2-19：仅保留 formatFileSize（FileManager.vue 使用）；
// 演示附件生成函数 buildMockFile/buildPdfBlob/buildImageBlob 已确认无引用后移除。
export function formatFileSize(bytes) {
  if (!bytes && bytes !== 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}
