// 测试用最小合法 PDF（pdf-lib 生成，可通过上传阶段可解析性校验）
import { PDFDocument } from 'pdf-lib'

export async function makeValidPdf(pageCount = 1) {
  const doc = await PDFDocument.create()
  for (let i = 0; i < pageCount; i++) doc.addPage()
  return Buffer.from(await doc.save())
}
