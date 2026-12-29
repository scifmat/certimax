// 证照导出常量与默认配置（v2 方案；alpha.22 起水印文字改为自由文本 + 可选自动附加信息）
import { Err } from '../../utils/response.js'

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

export const WATERMARK_TEXT_MAX = 200
export const AUTO_APPEND_SEPARATOR = ' · '

export const DEFAULT_WATERMARK = {
  text: '仅供对外提供使用',
  alpha: 0.25,
  angle: -30,
  spacing: 240,
  fontSize: 18,
  appendExpired: true,
  appendProjectName: false,
  appendPurpose: false,
  appendDate: false,
  appendOperator: false
}

// 仅用于识别 alpha.21 及更早保存在库中的花括号模板；新配置一律按自由文本原文渲染。
const LEGACY_PLACEHOLDERS = [
  { key: 'appendProjectName', pattern: /\{项目名(?:\s+[YMD\-/年月日]+)?\}/g },
  { key: 'appendPurpose', pattern: /\{用途\}/g },
  { key: 'appendDate', pattern: /\{日期(?:\s+[YMD\-/年月日]+)?\}/g },
  { key: 'appendOperator', pattern: /\{操作人\}/g }
]

/** 校验并归一化自由文本水印配置；花括号、竖线等特殊字符作为原文保留，不解释模板 */
export function normalizeWatermarkConfig(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const text = String(src.text ?? '').trim()
  if (text.length > WATERMARK_TEXT_MAX) {
    throw Err.validation(`水印文字最多 ${WATERMARK_TEXT_MAX} 个字符`)
  }
  const num = (v, min, max, def) => {
    const n = Number(v)
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def
  }
  return {
    text: text || DEFAULT_WATERMARK.text,
    alpha: num(src.alpha, 0.10, 0.50, DEFAULT_WATERMARK.alpha),
    angle: num(src.angle, -90, 90, DEFAULT_WATERMARK.angle),
    spacing: num(src.spacing, 200, 320, DEFAULT_WATERMARK.spacing),
    fontSize: num(src.fontSize, 12, 36, DEFAULT_WATERMARK.fontSize),
    appendExpired: src.appendExpired === undefined ? DEFAULT_WATERMARK.appendExpired : !!src.appendExpired,
    appendProjectName: !!src.appendProjectName,
    appendPurpose: !!src.appendPurpose,
    appendDate: !!src.appendDate,
    appendOperator: !!src.appendOperator
  }
}

/** 读取数据库旧配置时安全降级：把旧花括号占位符转换为「自由文本 + 自动附加开关」 */
export function normalizeStoredWatermarkConfig(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {}
  let text = String(src.text ?? '')
  const auto = {}
  for (const item of LEGACY_PLACEHOLDERS) {
    item.pattern.lastIndex = 0
    if (item.pattern.test(text)) {
      auto[item.key] = true
      item.pattern.lastIndex = 0
      text = text.replace(item.pattern, '')
    }
    item.pattern.lastIndex = 0
  }
  text = text.replace(/(\s*·\s*){2,}/g, AUTO_APPEND_SEPARATOR)
    .replace(/^\s*·\s*|\s*·\s*$/g, '')
    .trim()
  return normalizeWatermarkConfig({ ...src, ...auto, text: text || DEFAULT_WATERMARK.text })
}

/** 预览、草稿保存与正式生成共用的最终水印文字：自由文本 + 已勾选自动附加项（固定分隔符） */
export function resolveWatermarkText(config, context = {}) {
  const parts = [String(config?.text || DEFAULT_WATERMARK.text).trim()]
  const date = context.date || new Date().toISOString().slice(0, 10)
  if (config?.appendProjectName && context.projectName) parts.push(String(context.projectName).trim())
  if (config?.appendPurpose && context.purpose) parts.push(String(context.purpose).trim())
  if (config?.appendDate) parts.push(date)
  if (config?.appendOperator && context.operatorName) parts.push(String(context.operatorName).trim())
  return parts.filter(Boolean).join(AUTO_APPEND_SEPARATOR).slice(0, 600)
}

export const CATEGORY_DIR = {
  QUALIFICATION: '01_资质证照',
  PERSONAL: '02_员工个人证书'
}
