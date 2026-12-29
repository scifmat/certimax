// 证照导出水印引擎：中文字体检测、平铺斜向水印、PDF 逐页栅格化与纯图合成。
// 预览与正式生成共用同一 renderWatermark / renderPdfPagePng，确保同源。
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas'
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs'
import { PDFDocument } from 'pdf-lib'
import { Err } from '../../utils/response.js'
import { EXPORT_LIMITS } from './constants.js'

const PDFJS_ROOT = path.resolve('node_modules/pdfjs-dist')
let registeredFont = null

const FONT_CANDIDATES = [
  { label: 'Windows 微软雅黑', path: 'C:/Windows/Fonts/msyh.ttc', family: 'CertiMaxCN' },
  { label: 'Windows 黑体', path: 'C:/Windows/Fonts/simhei.ttf', family: 'CertiMaxCN' },
  { label: 'Ubuntu Noto Sans CJK', path: '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', family: 'CertiMaxCN' },
  { label: 'Ubuntu Noto Sans CJK (truetype)', path: '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc', family: 'CertiMaxCN' },
  { label: 'Ubuntu WenQuanYi', path: '/usr/share/fonts/truetype/wqy/wqy-microhei.ttc', family: 'CertiMaxCN' }
]

function findChineseFont() {
  if (process.env.CERTIMAX_TEST_NO_CN_FONT === '1') return null
  for (const c of FONT_CANDIDATES) {
    if (fs.existsSync(c.path)) return c
  }
  // 已由系统全局注册的中文字体（如 Windows 自带微软雅黑）
  const installed = GlobalFonts.families.map((f) => f.family)
  if (installed.some((f) => /YaHei|Noto Sans CJK|Noto Sans SC|SimHei|WenQuanYi/i.test(f))) {
    return { label: '系统已注册中文字体', path: '', family: installed.find((f) => /YaHei|Noto Sans CJK|Noto Sans SC|SimHei|WenQuanYi/i.test(f)) }
  }
  return null
}

/** 启动自检只记录警告，不阻断其他模块 */
export function checkChineseFontWarning() {
  try {
    const font = findChineseFont()
    if (!font) console.warn('[certificate-exports] 未检测到中文字体，证照水印预览/生成将被阻断；Ubuntu 请安装 fonts-noto-cjk。')
    else console.log(`[certificate-exports] 中文字体就绪：${font.label}`)
  } catch (e) {
    console.warn('[certificate-exports] 中文字体检测异常：', e.message)
  }
}

/** 预览/生成前严格检测，缺失明确报错并阻断证照导出 */
export function ensureChineseFont() {
  if (registeredFont) return registeredFont
  const font = findChineseFont()
  if (!font) {
    throw Err.validation('缺少中文字体，无法生成带中文水印的证照；请在 Ubuntu 安装 fonts-noto-cjk 后重启服务')
  }
  if (font.path && font.family === 'CertiMaxCN') {
    try {
      const registered = GlobalFonts.registerFromPath(font.path, font.family)
      if (registered < 0) throw new Error('字体注册失败')
    } catch (e) {
      throw Err.validation(`中文字体加载失败（${font.label}），请检查字体文件后重启服务`)
    }
  }
  registeredFont = font
  return font
}

/** 将底层渲染异常统一转换为可读业务错误，绝不向前端冒泡裸 500 */
export function toWatermarkBusinessError(e, context = '水印渲染') {
  if (e && typeof e.status === 'number' && e.status >= 400 && e.status < 500) return e
  const msg = String(e?.message || e || '')
  console.error(`[certificate-exports] ${context}失败：${e?.stack || msg}`)
  if (/InvalidPDFException|Missing PDF|Invalid PDF|PDF structure|Cannot read the array buffer|password exception/i.test(msg)) {
    return Err.validation('PDF 文件损坏或不是有效的 PDF，无法渲染预览，请重新上传附件')
  }
  if (/Unsupported image type|unsupported image|Invalid image|image.*decode|corrupt/i.test(msg)) {
    return Err.validation('图片文件损坏或格式不受支持（仅支持 JPG/PNG），请重新上传附件')
  }
  if (/字体|font/i.test(msg)) {
    return Err.validation('缺少可用中文字体，无法渲染水印；请在 Ubuntu 安装 fonts-noto-cjk 后重启服务')
  }
  return Err.validation(`${context}失败，请检查附件文件是否完整或稍后重试`)
}

function pdfLocalOptions() {
  return {
    cMapUrl: pathToFileURL(path.join(PDFJS_ROOT, 'cmaps') + path.sep).href,
    standardFontDataUrl: pathToFileURL(path.join(PDFJS_ROOT, 'standard_fonts') + path.sep).href,
    useSystemFonts: true,
    disableFontFace: true,
    isEvalSupported: false
  }
}
pdfjsLib.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(PDFJS_ROOT, 'legacy/build/pdf.worker.mjs')).href

function finiteNum(v, min, max, def) {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def
}

/** 按实测文字包围盒计算平铺步长，保证长水印同行首尾不重叠（spacing 仅作为最小密度下限） */
export function computeWatermarkTileStep(ctx, label, config) {
  const scale = finiteNum(config.scale, 0.5, 2, 1)
  const spacing = finiteNum(config.spacing, 200, 320, 240)
  const fontSize = finiteNum(config.fontSize, 12, 36, 18) * scale
  const textW = ctx.measureText(label).width
  const gap = Math.max(18, 24 * scale)
  return {
    textW,
    stepX: Math.max(textW + gap, Math.round(spacing * scale * 1.8)),
    stepY: Math.max(fontSize * 1.25 + gap, Math.round(spacing * scale))
  }
}

/** 统一平铺斜向水印渲染（预览与成品完全同源）；关闭水印或无文字时直接跳过 */
export function renderWatermark(canvas, config, expiredText = '') {
  if (config?.enabled === false) return
  const font = ensureChineseFont()
  const ctx = canvas.getContext('2d')
  const alpha = finiteNum(config.alpha, 0.10, 0.50, 0.25)
  const angle = finiteNum(config.angle, -90, 90, -30)
  const scale = finiteNum(config.scale, 0.5, 2, 1)
  const fontSize = finiteNum(config.fontSize, 12, 36, 18) * scale
  // 仅移除控制字符；花括号、竖线、表情等用户原文一律按字面绘制，不解析模板
  const safeText = String(config.text || '').replace(/[\x00-\x1f\x7f]/g, '').slice(0, 600)
  const label = [safeText, expiredText].filter(Boolean).join(' ')
  if (!label) return

  ctx.font = `${fontSize}px "${font.family}", sans-serif`
  const { stepX, stepY, textW } = computeWatermarkTileStep(ctx, label, config)

  // 显式颜色优先；未指定时按画布亮度自适应字色（白底深灰、深底白色）
  let color = /^#[0-9a-fA-F]{6}$/.test(String(config.color || '')) ? String(config.color) : ''
  if (!color) {
    const sample = ctx.getImageData(0, 0, Math.min(canvas.width, 32), Math.min(canvas.height, 32)).data
    let sum = 0, n = 0
    for (let i = 0; i < sample.length; i += 16) { sum += (sample[i] + sample[i + 1] + sample[i + 2]) / 3; n++ }
    color = (sum / Math.max(1, n)) > 128 ? '#475569' : '#ffffff'
  }

  ctx.save()
  ctx.globalAlpha = alpha
  ctx.fillStyle = color
  ctx.font = `${fontSize}px "${font.family}", sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const diag = Math.ceil(Math.hypot(canvas.width, canvas.height) + Math.max(textW, fontSize))
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate((angle * Math.PI) / 180)
  for (let y = -diag; y <= diag; y += stepY) {
    for (let x = -diag; x <= diag; x += stepX) {
      ctx.fillText(label, x, y)
    }
  }
  ctx.restore()
}

function isSupportedImage(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 8) return false
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
    && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  return isJpg || isPng
}

/** 图片附件 → 带水印 PNG Buffer */
export async function watermarkImageBuffer(fileBuffer, config, expiredText = '') {
  if (!isSupportedImage(fileBuffer)) {
    throw Err.validation('图片文件损坏或格式不受支持（仅支持 JPG/PNG），请重新上传附件')
  }
  let img
  try { img = await loadImage(fileBuffer) } catch (e) { throw toWatermarkBusinessError(e, '图片解码') }
  if (!img || img.width <= 0 || img.height <= 0 || img.width > 12000 || img.height > 12000) {
    throw Err.validation('图片尺寸异常，无法渲染水印，请重新上传附件')
  }
  const canvas = createCanvas(img.width, img.height)
  canvas.getContext('2d').drawImage(img, 0, 0)
  renderWatermark(canvas, config, expiredText)
  return { png: canvas.toBuffer('image/png'), width: img.width, height: img.height }
}

/** 打开本地 PDF（cMap/字体/worker 全部本地化，无外网依赖） */
export async function openPdfDocument(fileBuffer) {
  ensureChineseFont()
  if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length < 8 || fileBuffer.subarray(0, 5).toString() !== '%PDF-') {
    throw Err.validation('PDF 文件损坏或不是有效的 PDF，无法渲染预览，请重新上传附件')
  }
  const task = pdfjsLib.getDocument({ data: new Uint8Array(fileBuffer), ...pdfLocalOptions() })
  try {
    const doc = await task.promise
    return { doc, task }
  } catch (e) {
    try { await task.destroy() } catch { /* 忽略销毁失败 */ }
    throw toWatermarkBusinessError(e, 'PDF 解析')
  }
}

/** 仅渲染单页为带水印 PNG（禁止一次渲染全部 PDF） */
export async function renderPdfPagePng(doc, pageNo, config, expiredText = '') {
  let page
  try { page = await doc.getPage(pageNo) } catch (e) { throw toWatermarkBusinessError(e, `PDF 第 ${pageNo} 页读取`) }
  try {
    const vp = page.getViewport({ scale: EXPORT_LIMITS.PDF_SCALE })
    const canvas = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height))
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp, canvas }).promise
    renderWatermark(canvas, config, expiredText)
    return { png: canvas.toBuffer('image/png'), width: vp.width, height: vp.height }
  } catch (e) {
    throw toWatermarkBusinessError(e, `PDF 第 ${pageNo} 页渲染`)
  } finally {
    try { page.cleanup() } catch { /* 忽略清理失败 */ }
  }
}

export async function closePdfDocument(handle) {
  try { await handle?.task?.destroy() } catch { /* 忽略已销毁 */ }
}

/** 将已加水印的位图页合成为多页纯图 PDF（每页无矢量文本层，无法单独删除水印层） */
export async function composePureImagePdf(pages) {
  const out = await PDFDocument.create()
  for (const p of pages) {
    const page = out.addPage([p.width, p.height])
    const img = await out.embedPng(p.png)
    page.drawImage(img, { x: 0, y: 0, width: p.width, height: p.height })
  }
  return Buffer.from(await out.save())
}
