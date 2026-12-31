// 附件上传可解析性校验：仅靠 file-type 魔数无法识别「%PDF-1.4 fake」等明显伪造文件，
// 用 pdf-lib 轻量加载并校验页数，避免坏文件进入台账与导出链路。
import { PDFDocument } from 'pdf-lib'
import { Err } from '../../utils/response.js'

export async function assertParseablePdf(buffer) {
  try {
    const doc = await PDFDocument.load(buffer)
    if (doc.getPageCount() < 1) throw new Error('empty pages')
  } catch {
    throw Err.validation('PDF 文件无法解析或已损坏，请重新上传有效的 PDF 文件')
  }
}
