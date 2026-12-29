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
    GlobalFonts.registerFromPath(font.path, font.family)
  }
  registeredFont = font
  return font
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

/** 统一平铺斜向水印渲染（预览与成品完全同源） */
export function renderWatermark(canvas, config, expiredText = '') {
  const font = ensureChineseFont()
  const ctx = canvas.getContext('2d')
  const alpha = Math.min(0.50, Math.max(0.10, Number(config.alpha ?? 0.25)))
  const angle = Number(config.angle ?? -30)
  const spacing = Math.min(320, Math.max(200, Number(config.spacing ?? 240)))
  const fontSize = Math.min(36, Math.max(12, Number(config.fontSize ?? 18)))
  const label = [String(config.text || '仅供对外提供使用'), expiredText].filter(Boolean).join(' ')

  // 根据画布亮度自适应字色，白底用深灰、深底用白色
  const sample = ctx.getImageData(0, 0, Math.min(canvas.width, 32), Math.min(canvas.height, 32)).data
  let sum = 0, n = 0
  for (let i = 0; i < sample.length; i += 16) { sum += (sample[i] + sample[i + 1] + sample[i + 2]) / 3; n++ }
  const color = (sum / Math.max(1, n)) > 128 ? '#475569' : '#ffffff'

  ctx.save()
  ctx.globalAlpha = alpha
  ctx.fillStyle = color
  ctx.font = `${fontSize}px "${font.family}", sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const diag = Math.ceil(Math.hypot(canvas.width, canvas.height))
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate((angle * Math.PI) / 180)
  const stepX = Math.max(220, Math.round(spacing * 1.8))
  for (let y = -diag; y <= diag; y += spacing) {
    for (let x = -diag; x <= diag; x += stepX) {
      ctx.fillText(label, x, y)
    }
  }
  ctx.restore()
}

/** 图片附件 → 带水印 PNG Buffer */
export async function watermarkImageBuffer(fileBuffer, config, expiredText = '') {
  const img = await loadImage(fileBuffer)
  const canvas = createCanvas(img.width, img.height)
  canvas.getContext('2d').drawImage(img, 0, 0)
  renderWatermark(canvas, config, expiredText)
  return { png: canvas.toBuffer('image/png'), width: img.width, height: img.height }
}

/** 打开本地 PDF（cMap/字体/worker 全部本地化，无外网依赖） */
export async function openPdfDocument(fileBuffer) {
  ensureChineseFont()
  const task = pdfjsLib.getDocument({ data: new Uint8Array(fileBuffer), ...pdfLocalOptions() })
  const doc = await task.promise
  return { doc, task }
}

/** 仅渲染单页为带水印 PNG（禁止一次渲染全部 PDF） */
export async function renderPdfPagePng(doc, pageNo, config, expiredText = '') {
  const page = await doc.getPage(pageNo)
  const vp = page.getViewport({ scale: EXPORT_LIMITS.PDF_SCALE })
  const canvas = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height))
  await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp, canvas }).promise
  renderWatermark(canvas, config, expiredText)
  const png = canvas.toBuffer('image/png')
  const out = { png, width: vp.width, height: vp.height }
  page.cleanup()
  return out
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
