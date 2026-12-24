// 续期任务申报结果与核验确认的规范化、校验与差异对比（纯函数，零数据库/零迁移）。
// 复用 renewal_tasks 现有字段：new_expiry_date, new_is_long_term, new_review_date,
// cost_actual_cents, cost_currency, completion_notes。
import { isValidDate } from '../credentials/date.js'

const CURRENCY_RE = /^[A-Z]{3}$/
const has = (obj, keys) => keys.some((k) => obj && Object.prototype.hasOwnProperty.call(obj, k) && obj[k] !== undefined)
const pick = (obj, keys) => { for (const k of keys) if (obj && Object.prototype.hasOwnProperty.call(obj, k) && obj[k] !== undefined) return obj[k]; return undefined }
const toBool = (v) => v === true || v === 1 || v === '1' || v === 'true' || v === '是'

export function valuesFromTask(task) {
  return {
    newIsLongTerm: !!task.new_is_long_term,
    newExpiryDate: task.new_expiry_date || null,
    newReviewDate: task.new_review_date || null,
    costActualCents: task.cost_actual_cents === null || task.cost_actual_cents === undefined ? null : Number(task.cost_actual_cents),
    costCurrency: task.cost_currency || 'CNY',
    completionNotes: String(task.completion_notes || '').trim()
  }
}

// 将请求体合并到当前已存申报值上；未传的键沿用 current（支持草稿更新与直接确认）。
export function mergeDeclaration(current, body = {}, triggerType = 'MANUAL') {
  const b = body || {}
  const isReview = triggerType === 'REVIEW'
  const ltProvided = has(b, ['newIsLongTerm', 'new_is_long_term'])
  const expProvided = has(b, ['newExpiryDate', 'new_expiry_date'])
  let newIsLongTerm = ltProvided ? toBool(pick(b, ['newIsLongTerm', 'new_is_long_term'])) : !!current.newIsLongTerm
  let newExpiryDate = expProvided
    ? (pick(b, ['newExpiryDate', 'new_expiry_date']) || null)
    : (newIsLongTerm ? null : (current.newExpiryDate || null))
  if (newExpiryDate !== null) newExpiryDate = String(newExpiryDate).trim() || null
  if (newIsLongTerm && !expProvided) newExpiryDate = null
  if (isReview) { newIsLongTerm = false; newExpiryDate = null }

  const revProvided = has(b, ['newReviewDate', 'new_review_date'])
  const newReviewDate = revProvided ? (String(pick(b, ['newReviewDate', 'new_review_date']) || '').trim() || null) : (current.newReviewDate || null)

  let costActualCents = current.costActualCents ?? null
  let costInvalid = false
  if (has(b, ['costActual', 'cost_actual', 'costActualCents'])) {
    if (has(b, ['costActualCents'])) {
      const c = pick(b, ['costActualCents'])
      if (c === null || c === '') costActualCents = null
      else {
        const cn = Number(c)
        costInvalid = !Number.isInteger(cn) || cn < 0
        costActualCents = costInvalid ? null : cn
      }
    } else {
      const raw = pick(b, ['costActual', 'cost_actual'])
      if (raw === null || raw === '') costActualCents = null
      else {
        const n = Number(raw)
        costInvalid = !Number.isFinite(n) || n < 0 || n > 1e10 || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6
        costActualCents = costInvalid ? null : Math.round(n * 100)
      }
    }
  }

  const curProvided = has(b, ['costCurrency', 'cost_currency'])
  const costCurrency = curProvided
    ? String(pick(b, ['costCurrency', 'cost_currency']) || '').trim().toUpperCase()
    : (current.costCurrency || 'CNY')
  const notesProvided = has(b, ['completionNotes', 'completion_notes'])
  const completionNotes = notesProvided ? String(pick(b, ['completionNotes', 'completion_notes']) || '').trim() : (current.completionNotes || '')

  return { values: { newIsLongTerm, newExpiryDate, newReviewDate, costActualCents, costCurrency, completionNotes }, costInvalid }
}

// partial=true 用于进行中暂存草稿（不做必填校验），提交待验证与验证完成传 partial=false。
export function validateDeclaration(values, triggerType, { partial = false, today, costInvalid = false } = {}) {
  const isReview = triggerType === 'REVIEW'
  const errors = []
  if (!partial) {
    if (isReview && !values.newReviewDate) errors.push({ path: 'newReviewDate', message: '请填写下次复核日期' })
    if (!isReview && !values.newIsLongTerm && !values.newExpiryDate) errors.push({ path: 'newExpiryDate', message: '请填写新到期日，或勾选长期有效' })
  }
  if (values.newExpiryDate) {
    if (!isValidDate(values.newExpiryDate)) errors.push({ path: 'newExpiryDate', message: '新到期日格式应为 YYYY-MM-DD' })
    else if (values.newIsLongTerm) errors.push({ path: 'newExpiryDate', message: '勾选长期有效时，新到期日必须为空' })
    else if (values.newExpiryDate <= today) errors.push({ path: 'newExpiryDate', message: '新到期日必须晚于今天' })
  }
  if (values.newReviewDate) {
    if (!isValidDate(values.newReviewDate)) errors.push({ path: 'newReviewDate', message: '下次复核日期格式应为 YYYY-MM-DD' })
    else {
      if (values.newReviewDate <= today) errors.push({ path: 'newReviewDate', message: '下次复核日期必须晚于今天' })
      if (!values.newIsLongTerm && values.newExpiryDate && isValidDate(values.newExpiryDate) && values.newReviewDate > values.newExpiryDate) {
        errors.push({ path: 'newReviewDate', message: '下次复核日期不得晚于新到期日' })
      }
    }
  }
  if (costInvalid) errors.push({ path: 'costActual', message: '实际费用须为不小于 0 的金额，且最多两位小数' })
  if (!CURRENCY_RE.test(values.costCurrency)) errors.push({ path: 'costCurrency', message: '币种须为 3 位英文字母代码' })
  if (String(values.completionNotes || '').length > 2000) errors.push({ path: 'completionNotes', message: '完成说明不能超过 2000 字符' })
  return errors
}

export function expiryTextOf(v) { return v.newIsLongTerm ? '长期有效' : (v.newExpiryDate || '未填写') }
export function costTextOf(v) { return v.costActualCents === null || v.costActualCents === undefined ? '未填写' : `${(v.costActualCents / 100).toFixed(2)} ${v.costCurrency}` }

// 返回被验证人修改的申报字段列表（中文可读，用于审计 detail_json 与 change_logs）
export function diffDeclared(declared, final, triggerType = 'MANUAL') {
  const isReview = triggerType === 'REVIEW'
  const out = []
  if (!isReview && (declared.newIsLongTerm !== final.newIsLongTerm || declared.newExpiryDate !== final.newExpiryDate)) {
    out.push({ key: 'expiry', label: '新到期日', oldValue: expiryTextOf(declared), newValue: expiryTextOf(final) })
  }
  if (declared.newReviewDate !== final.newReviewDate) {
    out.push({ key: 'reviewDate', label: '下次复核日期', oldValue: declared.newReviewDate || '未填写', newValue: final.newReviewDate || '未填写' })
  }
  const dCost = declared.costActualCents === null ? '未填写' : costTextOf(declared)
  const fCost = final.costActualCents === null ? '未填写' : costTextOf(final)
  if (dCost !== fCost) out.push({ key: 'cost', label: '实际费用', oldValue: dCost, newValue: fCost })
  if (declared.completionNotes !== final.completionNotes) {
    out.push({ key: 'notes', label: '完成说明', oldValue: declared.completionNotes || '未填写', newValue: final.completionNotes || '未填写' })
  }
  return out
}

export function summaryText(v, triggerType = 'MANUAL') {
  const parts = []
  if (triggerType !== 'REVIEW') parts.push(`新到期日 ${v.newIsLongTerm ? '长期有效' : (v.newExpiryDate || '未填写')}`)
  if (v.newReviewDate) parts.push(`下次复核日期 ${v.newReviewDate}`)
  else if (triggerType === 'REVIEW') parts.push('下次复核日期 未填写')
  if (v.costActualCents !== null && v.costActualCents !== undefined) parts.push(`实际费用 ${costTextOf(v)}`)
  if (v.completionNotes) parts.push(`完成说明 ${v.completionNotes}`)
  return parts.length ? parts.join('；') : '未填写'
}

// 审计 detail_json 中保存结构化原/新申报值
export function auditSnapshot(v, triggerType = 'MANUAL') {
  const isReview = triggerType === 'REVIEW'
  return {
    newExpiryDate: isReview ? '不适用' : (v.newIsLongTerm ? '长期有效' : (v.newExpiryDate || '未填写')),
    newReviewDate: v.newReviewDate || '未填写',
    cost: costTextOf(v),
    completionNotes: v.completionNotes || '未填写'
  }
}
