// 证照导出常量与默认配置（v2 方案）

export const EXPORT_CATEGORIES = ['QUALIFICATION', 'PERSONAL']
export const EXPORT_PROJECT_STATUS = ['DRAFT', 'GENERATING', 'COMPLETED', 'FAILED']
export const EXPORT_ITEM_STATUS = ['PENDING', 'DONE', 'FAILED']

export const EXPORT_LIMITS = {
  MAX_CREDENTIALS: 20,
  MAX_FILES: 40,
  MAX_PDF_PAGES: 100,
  MAX_TOTAL_BYTES: 200 * 1024 * 1024,
  RETENTION_DAYS: 30,
  PDF_SCALE: 1.5
}

export const DEFAULT_WATERMARK = {
  text: '{项目名} · {用途} · {日期} · {操作人} · 仅供对外提供使用',
  alpha: 0.25,
  angle: -30,
  spacing: 240,
  fontSize: 18,
  appendExpired: true
}

export function normalizeWatermarkConfig(raw = {}) {
  const num = (v, min, max, def) => {
    const n = Number(v)
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def
  }
  return {
    text: String(raw.text || DEFAULT_WATERMARK.text).trim().slice(0, 200) || DEFAULT_WATERMARK.text,
    alpha: num(raw.alpha, 0.10, 0.50, DEFAULT_WATERMARK.alpha),
    angle: num(raw.angle, -90, 90, DEFAULT_WATERMARK.angle),
    spacing: num(raw.spacing, 200, 320, DEFAULT_WATERMARK.spacing),
    fontSize: num(raw.fontSize, 12, 36, DEFAULT_WATERMARK.fontSize),
    appendExpired: raw.appendExpired === undefined ? DEFAULT_WATERMARK.appendExpired : !!raw.appendExpired
  }
}

export const CATEGORY_DIR = {
  QUALIFICATION: '01_资质证照',
  PERSONAL: '02_员工个人证书'
}
