// 品牌配置：站点中英文名与 Logo（公开只读信息 + config:manage 管理的 Logo 文件）。
// Logo 存于 data/branding/，随数据库备份/恢复；公开接口仅返回品牌字段，不暴露其他系统配置。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { config, ensureRuntimeDirs } from '../../config/index.js'
import { getDb, configValue, nowISO } from '../../db/index.js'
import { Err } from '../../utils/response.js'
import { updateConfigs } from '../config/service.js'

const DEFAULT_NAME_EN = 'CertiMax'
const DEFAULT_NAME_ZH = '企业凭证台账管理系统'
const DEFAULT_LOGO = '/logo.png'
const MAX_LOGO_BYTES = 1024 * 1024
const MIME_TO_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }
const EXT_TO_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' }
const LOGO_KEY_RE = /^branding\/[A-Za-z0-9._-]+$/

/** 公开品牌信息：仅英文名、中文名、Logo 地址/版本/MIME 与默认 Logo 地址 */
export function getBranding() {
  const nameEn = String(configValue('siteNameEn', DEFAULT_NAME_EN) || DEFAULT_NAME_EN).trim() || DEFAULT_NAME_EN
  const nameZh = String(configValue('siteNameZh', DEFAULT_NAME_ZH) || DEFAULT_NAME_ZH).trim() || DEFAULT_NAME_ZH
  const logoKey = String(configValue('siteLogo', '') || '').trim()
  const row = getDb().prepare('SELECT updated_at FROM system_configs WHERE config_key = ?').get('siteLogo')
  const file = resolveLogoFile(logoKey)
  return {
    nameEn,
    nameZh,
    logoUrl: '/api/branding/logo',
    logoVersion: file ? String(row?.updated_at || 'custom') : 'default',
    logoMime: file ? file.mime : 'image/png',
    defaultLogoUrl: DEFAULT_LOGO
  }
}

function resolveLogoFile(logoKey) {
  if (!logoKey || !LOGO_KEY_RE.test(logoKey)) return null
  const fileName = path.basename(logoKey)
  const absPath = path.resolve(config.brandingDir, fileName)
  if (!absPath.startsWith(path.resolve(config.brandingDir) + path.sep)) return null
  if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) return null
  const ext = path.extname(fileName).slice(1).toLowerCase()
  return { absPath, mime: EXT_TO_MIME[ext] || 'application/octet-stream', ext, fileName }
}

function validateSvg(buffer, originalName) {
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '').trim()
  if (!/<svg[\s>]/i.test(text)) throw Err.validation('SVG 文件缺少 <svg> 根元素')
  if (/<!DOCTYPE|<!ENTITY|<script\b|<\/script|<foreignObject\b|<iframe\b|<embed\b|<object\b|\bon[a-z]+\s*=|\bjavascript\s*:/i.test(text)) {
    throw Err.validation('SVG 含脚本或不允许的标签/属性，已拒绝')
  }
  if (path.extname(originalName).toLowerCase() !== '.svg') throw Err.validation('文件扩展名与真实类型不一致，已拒绝')
  return 'svg'
}

/** 严格校验 Logo 类型、文件头与体积；返回 { ext, mime } */
export async function validateLogo(file) {
  if (!file || !file.buffer || !file.size) throw Err.validation('未收到 Logo 文件')
  if (file.size > MAX_LOGO_BYTES) throw Err.validation('Logo 文件不能超过 1MB')
  const originalName = String(file.originalname || '')
  const ext = path.extname(originalName).slice(1).toLowerCase()
  if (!['svg', 'png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
    throw Err.validation('仅支持 SVG / PNG / JPG / WebP 图片')
  }
  if (ext === 'svg') {
    validateSvg(file.buffer, originalName)
    return { ext: 'svg', mime: EXT_TO_MIME.svg }
  }
  const { fileTypeFromBuffer } = await import('file-type')
  const ft = await fileTypeFromBuffer(file.buffer)
  const realExt = ft ? MIME_TO_EXT[ft.mime] : null
  if (!realExt) throw Err.validation('文件真实类型不是 PNG / JPG / WebP，已拒绝')
  if (realExt !== (ext === 'jpeg' ? 'jpg' : ext)) throw Err.validation('文件扩展名与真实类型不一致，已拒绝')
  return { ext: realExt, mime: EXT_TO_MIME[realExt] }
}

function deleteCustomLogo(prev) {
  if (!prev || !prev.fileName.startsWith('logo-')) return
  try { fs.unlinkSync(prev.absPath) } catch { /* 忽略已移除文件 */ }
}

export async function uploadLogo(file, user, ip = '', userAgent = '') {
  const { ext } = await validateLogo(file)
  ensureRuntimeDirs()
  const prev = resolveLogoFile(String(configValue('siteLogo', '') || '').trim())
  const fileName = `logo-${nowISO().replace(/[:.]/g, '-')}-${crypto.randomUUID().slice(0, 8)}.${ext}`
  const absPath = path.join(config.brandingDir, fileName)
  fs.writeFileSync(absPath, file.buffer, { flag: 'wx' })
  try {
    updateConfigs([{ key: 'siteLogo', value: `branding/${fileName}` }], user, ip, userAgent)
  } catch (e) {
    try { fs.unlinkSync(absPath) } catch { /* 忽略 */ }
    throw e
  }
  deleteCustomLogo(prev)
  return getBranding()
}

export function resetLogo(user, ip = '', userAgent = '') {
  const prev = resolveLogoFile(String(configValue('siteLogo', '') || '').trim())
  updateConfigs([{ key: 'siteLogo', value: '' }], user, ip, userAgent)
  deleteCustomLogo(prev)
  return getBranding()
}

/** 返回当前 Logo 文件信息；无自定义配置时返回 null（由路由重定向到默认 /logo.png） */
export function currentLogoFile() {
  return resolveLogoFile(String(configValue('siteLogo', '') || '').trim())
}
