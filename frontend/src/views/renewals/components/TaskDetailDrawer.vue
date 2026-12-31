<template>
  <el-drawer :model-value="visible" size="720px" destroy-on-close @update:model-value="$emit('update:visible', $event)">
    <template #header>
      <div class="cm-drawer-head">
        <span class="cm-drawer-title">任务详情</span>
        <template v-if="task">
          <span class="cm-mono cm-muted">#{{ task.id }}</span>
          <StatusTag type="task" :value="task.status" />
          <StatusTag type="trigger" :value="task.triggerType" />
          <span v-if="task.overdue" class="cm-danger-text cm-small">逾期 {{ task.overdueDays }} 天</span>
        </template>
      </div>
    </template>
    <div v-if="task" class="cm-detail">
      <el-alert v-if="task.overdue" type="error" show-icon :closable="false" class="cm-detail-alert"
        :title="`该任务已逾期 ${task.overdueDays} 天，逾期期间会每日生成站内通知给经办人与证书管理员。`" />
      <div class="cm-section-title">任务信息</div>
      <div class="cm-kv">
        <div class="cm-k">任务编号</div><div class="cm-v cm-mono">{{ task.id }}</div>
        <div class="cm-k">关联凭证</div><div class="cm-v"><span class="cm-link" @click="goCredential">{{ task.credentialName || '—' }}</span></div>
        <div class="cm-k">触发类型</div><div class="cm-v"><StatusTag type="trigger" :value="task.triggerType" /></div>
        <div class="cm-k">状态</div><div class="cm-v"><StatusTag type="task" :value="task.status" /></div>
        <div class="cm-k">经办人</div><div class="cm-v">{{ task.assigneeName || '—' }}</div>
        <div class="cm-k">创建人</div><div class="cm-v">{{ task.createdByName || '—' }}</div>
        <div class="cm-k">开始日期</div><div class="cm-v">{{ task.startedAt || '—' }}</div>
        <div class="cm-k">期望完成日期</div>
        <div class="cm-v"><span :class="{ 'cm-danger-text': task.overdue }">{{ task.dueDate || '—' }}</span></div>
      </div>

      <!-- 申报/回写结果：IN_PROGRESS 由经办人编辑；其余阶段只读展示申报与最终值 -->
      <template v-if="showDeclForm">
        <div class="cm-section-title cm-detail-section">续期结果申报</div>
        <el-alert type="info" show-icon :closable="false" class="cm-dialog-alert"
          title="请填写本次办理结果并上传至少 1 个证据附件，再提交待验证；退回后保留申报内容可继续修改。" />
        <el-form ref="declFormRef" :model="declForm" :rules="declRules" label-width="112px" class="cm-decl-form" @submit.prevent>
          <template v-if="!isReview">
            <el-form-item label="长期有效">
              <el-checkbox v-model="declForm.newIsLongTerm" @change="onDeclLtChange">该凭证续期后长期有效</el-checkbox>
            </el-form-item>
            <el-form-item label="新到期日" prop="newExpiryDate" :error="declErrors.newExpiryDate">
              <el-date-picker v-model="declForm.newExpiryDate" type="date" value-format="YYYY-MM-DD"
                placeholder="请选择新到期日" :disabled="declForm.newIsLongTerm" :disabled-date="disableBeforeToday"
                style="width:100%" @change="revalidateReviewDate" />
              <div class="cm-muted cm-small cm-field-hint">新到期日不得早于今天；勾选长期有效时留空。</div>
            </el-form-item>
          </template>
          <el-form-item label="下次复核日期" prop="newReviewDate" :required="isReview" :error="declErrors.newReviewDate">
            <el-date-picker v-model="declForm.newReviewDate" type="date" value-format="YYYY-MM-DD"
              :placeholder="REVIEW_PLACEHOLDER" :disabled-date="disableFutureInvalid" style="width:100%" />
            <div class="cm-muted cm-small cm-field-hint">须晚于今天；非长期有效时不晚于新到期日。填了回写凭证复核日期，不填保留原值。</div>
          </el-form-item>
          <el-form-item label="实际费用" prop="costActual" :error="declErrors.costActual">
            <div class="cm-cost-row">
              <el-input-number v-model="declForm.costActual" :min="0" :precision="2" :step="100" controls-position="right" style="width:180px" />
              <el-select v-model="declForm.costCurrency" style="width:100px" aria-label="费用币种">
                <el-option v-for="c in CURRENCIES" :key="c" :label="c" :value="c" />
              </el-select>
            </div>
          </el-form-item>
          <el-form-item label="完成说明" prop="completionNotes" :error="declErrors.completionNotes">
            <el-input v-model="declForm.completionNotes" type="textarea" :rows="3" maxlength="2000" show-word-limit placeholder="填写办理过程、续期结果说明（可选）" />
          </el-form-item>
        </el-form>
      </template>
      <template v-else>
        <div class="cm-section-title cm-detail-section">申报 / 回写结果</div>
        <el-alert v-if="task.status === 'PENDING_VERIFY'" type="info" show-icon :closable="false" class="cm-dialog-alert"
          title="以下为经办人申报的办理结果（只读）；验证人可在「验证完成」中核对确认或修改。" />
        <div class="cm-kv">
          <div class="cm-k">新到期日</div><div class="cm-v">{{ expiryDisplayText }}</div>
          <div class="cm-k">实际费用</div><div class="cm-v">{{ costText }}</div>
          <div class="cm-k">下次复核日期</div><div class="cm-v">{{ task.newReviewDate || '—' }}</div>
          <div class="cm-k">完成说明</div><div class="cm-v">{{ task.completionNotes || '—' }}</div>
          <template v-if="task.correctionNote">
            <div class="cm-k">修正说明</div><div class="cm-v">{{ task.correctionNote }}</div>
          </template>
        </div>
      </template>

      <div class="cm-kv cm-task-meta">
        <div class="cm-k">退回原因</div><div class="cm-v">{{ task.rejectReason || '—' }}</div>
        <div class="cm-k">取消原因</div><div class="cm-v">{{ task.cancelReason || '—' }}</div>
        <div class="cm-k">验证人</div><div class="cm-v">{{ task.verifiedByName || '—' }}</div>
        <div class="cm-k">验证时间</div><div class="cm-v">{{ formatDateTime(task.verifiedAt) }}</div>
        <div class="cm-k">创建时间</div><div class="cm-v">{{ formatDateTime(task.createdAt) }}</div>
        <div class="cm-k">更新时间</div><div class="cm-v">{{ formatDateTime(task.updatedAt) }}</div>
      </div>

      <div ref="evidenceSectionRef" class="cm-section-title cm-detail-section" tabindex="-1">证据附件</div>
      <el-alert v-if="submitError" type="error" show-icon :closable="false" class="cm-dialog-alert"
        :title="submitError" />
      <div class="cm-muted cm-small cm-detail-hint">证据附件挂接在任务上，不进入凭证附件列表。{{ isOpen ? '' : '任务已关闭，证据仅可预览与下载。' }}</div>
      <FileManager owner-type="TASK" :owner-id="task.id" :readonly="!isOpen" @change="onEvidenceChange" />
    </div>
    <div v-else class="cm-empty-tip">{{ loading ? '加载中…' : '任务不存在或不在您的数据范围内' }}</div>
    <template #footer>
      <div v-if="task" class="cm-drawer-foot">
        <div class="cm-drawer-hints">
          <div v-if="selfScopeHint" class="cm-muted cm-small">普通员工仅可经办指派给自己的任务</div>
          <div v-if="needEvidenceHint" class="cm-muted cm-small">提交待验证前请填写申报结果并上传至少 1 个证据。</div>
        </div>
        <div class="cm-toolbar-right cm-foot-btns">
          <el-button v-if="showStart" type="primary" @click="onStart">接单</el-button>
          <el-button v-if="showSubmit" :loading="savingDecl" @click="onSaveDecl">暂存申报</el-button>
          <el-button v-if="showSubmit" type="primary" :loading="submittingTask" @click="onSubmit">提交待验证</el-button>
          <el-button v-if="showComplete" type="primary" @click="openComplete">验证完成</el-button>
          <el-button v-if="showReject" type="warning" plain @click="openReject">退回</el-button>
          <el-button v-if="showReassign" @click="openReassign">改派</el-button>
          <el-button v-if="showCancel" type="danger" plain @click="openCancel">取消</el-button>
          <el-button @click="$emit('update:visible', false)">关闭</el-button>
        </div>
      </div>
    </template>
  </el-drawer>

  <el-dialog v-model="completeVisible" title="验证完成" width="560px" destroy-on-close append-to-body>
    <el-alert type="info" show-icon :closable="false" class="cm-dialog-alert" :title="completeTip" />
    <el-alert v-if="completeModified" type="warning" show-icon :closable="false" class="cm-dialog-alert"
      :title="`已修改申报项：${modifiedLabels.join('、')}，请填写修正说明后确认完成。`" />
    <el-form ref="completeFormRef" :model="completeForm" :rules="completeRules" label-width="110px" class="cm-complete-form" @submit.prevent>
      <template v-if="isReview">
        <el-form-item label="下次复核日期" prop="newReviewDate" required :error="completeErrors.newReviewDate">
          <el-date-picker v-model="completeForm.newReviewDate" type="date" value-format="YYYY-MM-DD"
            :placeholder="REVIEW_PLACEHOLDER" :disabled-date="disableFutureInvalid" style="width:100%" />
        </el-form-item>
      </template>
      <template v-else>
        <el-form-item label="长期有效">
          <el-checkbox v-model="completeForm.newIsLongTerm" @change="onLongTermChange">该凭证续期后长期有效</el-checkbox>
        </el-form-item>
        <el-form-item label="新到期日" prop="newExpiryDate" :error="completeErrors.newExpiryDate">
          <el-date-picker v-model="completeForm.newExpiryDate" type="date" value-format="YYYY-MM-DD"
            placeholder="请选择新到期日（或勾选长期有效）" :disabled="completeForm.newIsLongTerm" :disabled-date="disableBeforeToday"
            style="width:100%" @change="revalidateCompleteReviewDate" />
          <div class="cm-muted cm-small cm-field-hint">新到期日不得早于今天；勾选长期有效时留空。</div>
        </el-form-item>
        <el-form-item label="下次复核日期" prop="newReviewDate" :error="completeErrors.newReviewDate">
          <el-date-picker v-model="completeForm.newReviewDate" type="date" value-format="YYYY-MM-DD"
            :placeholder="REVIEW_PLACEHOLDER" :disabled-date="disableFutureInvalid" style="width:100%" />
        </el-form-item>
      </template>
      <el-form-item label="实际费用" prop="costActual" :error="completeErrors.costActual">
        <div class="cm-cost-row">
          <el-input-number v-model="completeForm.costActual" :min="0" :precision="2" :step="100" controls-position="right" style="width:180px" />
          <el-select v-model="completeForm.costCurrency" style="width:100px" aria-label="费用币种">
            <el-option v-for="c in CURRENCIES" :key="c" :label="c" :value="c" />
          </el-select>
          <span class="cm-muted cm-small">独立记录，不回写凭证</span>
        </div>
      </el-form-item>
      <el-form-item label="完成说明" prop="completionNotes" :error="completeErrors.completionNotes">
        <el-input v-model="completeForm.completionNotes" type="textarea" :rows="3" maxlength="2000" show-word-limit />
      </el-form-item>
      <el-form-item v-if="completeModified" label="修正说明" prop="correctionNote" required :error="completeErrors.correctionNote">
        <el-input v-model="completeForm.correctionNote" type="textarea" :rows="3" maxlength="500" show-word-limit
          placeholder="请说明修改了哪些申报结果及修正原因（必填）" />
      </el-form-item>
    </el-form>
    <template #footer><el-button @click="completeVisible = false">取消</el-button><el-button type="primary" :loading="completing" @click="submitComplete">确认完成</el-button></template>
  </el-dialog>

  <el-dialog v-model="reasonVisible" :title="reasonTitle" width="480px" destroy-on-close append-to-body>
    <el-form ref="reasonFormRef" :model="reasonForm" :rules="reasonRules" label-width="90px">
      <el-form-item :label="reasonLabel" prop="reason">
        <el-input v-model="reasonForm.reason" type="textarea" :rows="3" maxlength="500" show-word-limit />
      </el-form-item>
    </el-form>
    <template #footer><el-button @click="reasonVisible = false">取消</el-button><el-button type="primary" :loading="submittingReason" @click="submitReason">确认</el-button></template>
  </el-dialog>

  <el-dialog v-model="reassignVisible" title="改派经办人" width="480px" destroy-on-close append-to-body>
    <el-form ref="reassignFormRef" :model="reassignForm" :rules="reassignRules" label-width="110px">
      <el-form-item label="当前经办人"><span>{{ task?.assigneeName || '—' }}</span></el-form-item>
      <el-form-item label="新经办人" prop="assigneeUserId">
        <el-select v-model="reassignForm.assigneeUserId" filterable style="width:100%">
          <el-option v-for="u in assigneeCandidates" :key="u.id" :value="u.id" :label="u.label" />
        </el-select>
      </el-form-item>
    </el-form>
    <template #footer><el-button @click="reassignVisible = false">取消</el-button><el-button type="primary" @click="submitReassign">确认改派</el-button></template>
  </el-dialog>
</template>

<script setup>
import { ref, computed, nextTick, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useSessionStore } from '@/stores/session'
import { renewalsApi } from '@/api/renewals'
import { refApi } from '@/api/ref'
import StatusTag from '@/components/StatusTag.vue'
import FileManager from '@/components/FileManager.vue'
import { todayLocal, formatDateTime, diffDays } from '@/utils/date'
import { formatUserName } from '@/utils/user-format'

const props = defineProps({ taskId: { type: Number, default: null }, visible: { type: Boolean, default: false } })
const emit = defineEmits(['update:visible', 'changed'])
const session = useSessionStore()
const router = useRouter()
const task = ref(null)
const loading = ref(false)
const users = ref([])
const evidenceCount = ref(0)
const evidenceSectionRef = ref(null)
const submitError = ref('')
const CURRENCIES = ['CNY', 'USD', 'EUR', 'HKD', 'JPY']
const REVIEW_PLACEHOLDER = '建议为新到期日提前 30 天，或沿用原复核日期'

function mapTask(t) {
  // 逾期天数按今天（Asia/Shanghai）动态计算，未逾期为 0
  const days = t.due_date ? Math.max(0, Number(diffDays(todayLocal(), t.due_date)) || 0) : 0
  return {
    id: t.id, credentialId: t.credential_id, credentialName: t.credential_name,
    status: t.status, triggerType: t.trigger_type, assigneeUserId: t.assignee_user_id,
    assigneeName: t.assignee_name, createdBy: t.created_by, createdByName: t.created_by_name,
    verifiedBy: t.verified_by, verifiedByName: t.verified_by_name,
    startedAt: t.started_at, dueDate: t.due_date, costActualCents: t.cost_actual_cents,
    costCurrency: t.cost_currency || 'CNY', newExpiryDate: t.new_expiry_date, newIsLongTerm: !!t.new_is_long_term,
    newReviewDate: t.new_review_date, completionNotes: t.completion_notes,
    rejectReason: t.reject_reason, cancelReason: t.cancel_reason,
    correctionNote: t.correction_note || '', correctionChanges: t.correction_changes || null,
    verifiedAt: t.verified_at, createdAt: t.created_at, updatedAt: t.updated_at,
    overdue: !!t.overdue, overdueDays: days
  }
}

function formFromTask(t) {
  return {
    newExpiryDate: t?.newExpiryDate || '',
    newIsLongTerm: !!t?.newIsLongTerm,
    newReviewDate: t?.newReviewDate || '',
    costActual: t?.costActualCents === null || t?.costActualCents === undefined ? null : Number((t.costActualCents / 100).toFixed(2)),
    costCurrency: t?.costCurrency || 'CNY',
    completionNotes: t?.completionNotes || ''
  }
}

async function loadTask({ preserveForm = false } = {}) {
  if (!props.taskId) { task.value = null; return }
  loading.value = true
  try {
    const [t, files] = await Promise.all([renewalsApi.get(props.taskId), renewalsApi.files(props.taskId)])
    task.value = mapTask(t)
    evidenceCount.value = (files || []).length
    if (!preserveForm) syncDeclForm()
  } catch { task.value = null } finally { loading.value = false }
}
async function loadUsers() {
  try { users.value = (await refApi.users()) || [] } catch { users.value = [] }
}
watch(() => [props.visible, props.taskId], ([v]) => { if (v) { loadTask(); loadUsers() } }, { immediate: true })

const isOpen = computed(() => !!task.value && ['PENDING', 'IN_PROGRESS', 'PENDING_VERIFY'].includes(task.value.status))
const isReview = computed(() => task.value?.triggerType === 'REVIEW')
const canHandle = computed(() => session.hasPermission('renewal:handle'))
const canVerify = computed(() => session.hasPermission('renewal:verify'))
const isSelfScope = computed(() => session.dataScope === 'SELF')
const isMine = computed(() => !!task.value && task.value.assigneeUserId === session.user?.id)
const canOperate = computed(() => !isSelfScope.value || isMine.value)
const showStart = computed(() => task.value?.status === 'PENDING' && canHandle.value && canOperate.value)
const showDeclForm = computed(() => task.value?.status === 'IN_PROGRESS' && canHandle.value && canOperate.value)
const showSubmit = computed(() => task.value?.status === 'IN_PROGRESS' && canHandle.value && canOperate.value)
const showReassign = computed(() => isOpen.value && canHandle.value && !isSelfScope.value)
const showComplete = computed(() => task.value?.status === 'PENDING_VERIFY' && canVerify.value)
const showReject = showComplete
const showCancel = computed(() => isOpen.value && canVerify.value)
const selfScopeHint = computed(() => isOpen.value && isSelfScope.value && !isMine.value)
const needEvidenceHint = computed(() => task.value?.status === 'IN_PROGRESS' && evidenceCount.value === 0)
const costText = computed(() => task.value?.costActualCents === null || task.value?.costActualCents === undefined ? '—'
  : `${(task.value.costActualCents / 100).toFixed(2)} ${task.value.costCurrency || 'CNY'}`)
// 放开 PENDING_VERIFY 只读展示：有申报值（含长期有效标记）即显示，不再仅限 COMPLETED
const expiryDisplayText = computed(() => {
  if (!task.value || isReview.value) return '—'
  if (task.value.newIsLongTerm) return '长期有效'
  return task.value.newExpiryDate || '—'
})
const assigneeCandidates = computed(() => users.value.filter((u) => u.status === 'ENABLED' && u.id !== task.value?.assigneeUserId)
  .map((u) => ({ id: u.id, label: formatUserName(u) })))

function goCredential() { if (task.value) router.push(`/credentials/${task.value.credentialId}`) }

// ---------- 前后端一致的字段校验与错误定位 ----------
function localDate(d) { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` }
function disableBeforeToday(d) { return localDate(d) < todayLocal() }
// 下次复核日期仍按需求规格要求「晚于今天」
function disableFutureInvalid(d) { return localDate(d) <= todayLocal() }

function extractServerErrors(e) {
  const map = {}
  const d = e?.details
  if (Array.isArray(d)) {
    for (const it of d) {
      const k = String(it?.path || '').replace(/^body\./, '')
      if (k && !map[k]) map[k] = it.message
    }
  } else if (d && typeof d === 'object') {
    for (const [k, v] of Object.entries(d)) map[k.replace(/^body\./, '')] = Array.isArray(v) ? String(v[0]) : String(v)
  }
  return map
}
function reportActionError(e, targetMap, fallback) {
  const map = extractServerErrors(e)
  Object.assign(targetMap, map)
  if (e?.status !== 422 || !Object.keys(map).length) ElMessage.error(e?.message || fallback)
}

function validateReviewDateVal(form, val, reviewRequired) {
  const t = todayLocal()
  if (!val) return reviewRequired ? '请填写下次复核日期' : null
  if (val <= t) return '下次复核日期必须晚于今天'
  if (!form.newIsLongTerm && form.newExpiryDate && val > form.newExpiryDate) return '下次复核日期不得晚于新到期日'
  return null
}
function validateExpiryDateVal(form, val) {
  if (form.newIsLongTerm) return val ? '勾选长期有效时，新到期日必须为空' : null
  if (!val) return '请填写新到期日，或勾选长期有效'
  if (val < todayLocal()) return '新到期日不得早于今天'
  return null
}
function validateCostVal(val) {
  if (val === null || val === undefined || val === '') return null
  const n = Number(val)
  if (!Number.isFinite(n) || n < 0 || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) return '实际费用须为不小于 0 的金额，且最多两位小数'
  return null
}

// ---------- IN_PROGRESS 申报表单 ----------
const declFormRef = ref(null)
const declForm = ref(formFromTask(null))
const declErrors = ref({})
const savingDecl = ref(false)
const submittingTask = ref(false)
function syncDeclForm() { declForm.value = formFromTask(task.value); declErrors.value = {}; submitError.value = '' }

const declRules = computed(() => ({
  newExpiryDate: [{ validator: (_a, v, cb) => { const err = isReview.value ? null : validateExpiryDateVal(declForm.value, v); err ? cb(new Error(err)) : cb() }, trigger: ['change', 'blur'] }],
  newReviewDate: [{ validator: (_a, v, cb) => { const err = validateReviewDateVal(declForm.value, v, isReview.value); err ? cb(new Error(err)) : cb() }, trigger: ['change', 'blur'] }],
  costActual: [{ validator: (_a, v, cb) => { const err = validateCostVal(v); err ? cb(new Error(err)) : cb() }, trigger: ['change', 'blur'] }],
  completionNotes: [{ max: 2000, message: '完成说明不能超过 2000 字符', trigger: 'blur' }]
}))
function onDeclLtChange() {
  if (declForm.value.newIsLongTerm) declForm.value.newExpiryDate = ''
  nextTick(() => { declFormRef.value?.clearValidate(['newExpiryDate', 'newReviewDate']); revalidateReviewDate() })
}
function revalidateReviewDate() {
  if (declForm.value.newReviewDate) declFormRef.value?.validateField('newReviewDate').catch(() => {})
}

function declPayload() {
  const f = declForm.value
  return {
    newExpiryDate: f.newIsLongTerm ? null : (f.newExpiryDate || null),
    newIsLongTerm: isReview.value ? false : !!f.newIsLongTerm,
    newReviewDate: f.newReviewDate || null,
    costActual: f.costActual === null || f.costActual === undefined ? '' : f.costActual,
    costCurrency: f.costCurrency || 'CNY',
    completionNotes: f.completionNotes || ''
  }
}

async function onSaveDecl() {
  savingDecl.value = true
  declErrors.value = {}
  try {
    await renewalsApi.saveDeclaration(task.value.id, declPayload())
    await loadTask({ preserveForm: true })
    ElMessage.success('申报结果已暂存')
  } catch (e) { reportActionError(e, declErrors.value, '暂存失败') } finally { savingDecl.value = false }
}

function focusEvidenceArea(message) {
  submitError.value = message
  nextTick(() => {
    evidenceSectionRef.value?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    evidenceSectionRef.value?.focus({ preventScroll: true })
  })
}

async function onSubmit() {
  if (!declFormRef.value || submittingTask.value) return
  declErrors.value = {}
  submitError.value = ''
  // 提交前校验证据数量：不足则明确提示并定位证据区，不产生重复请求
  if (evidenceCount.value === 0) {
    const msg = '请先上传至少 1 个证据附件，再提交待验证'
    ElMessage.warning(msg)
    focusEvidenceArea(msg)
    return
  }
  submittingTask.value = true
  try {
    await declFormRef.value.validate()
  } catch { submittingTask.value = false; return }
  try {
    await renewalsApi.submit(task.value.id, declPayload())
    ElMessage.success('已提交待验证')
    await loadTask()
    emit('changed')
  } catch (e) {
    reportActionError(e, declErrors.value, '提交失败')
    if (e?.status === 409 && (e?.details?.code === 'EVIDENCE_REQUIRED' || String(e?.message || '').includes('证据'))) {
      focusEvidenceArea(e.message || '请先上传至少 1 个证据附件，再提交待验证')
    }
    await loadTask({ preserveForm: true })
  } finally { submittingTask.value = false }
}

async function onStart() {
  try { await renewalsApi.start(task.value.id); ElMessage.success('已接单'); await loadTask(); emit('changed') }
  catch (e) { ElMessage.error(e.message || '操作失败') }
}
function onEvidenceChange() { submitError.value = ''; loadTask({ preserveForm: true }); emit('changed') }

// ---------- 验证完成（核验确认） ----------
const completeVisible = ref(false)
const completeFormRef = ref(null)
const completeForm = ref({ ...formFromTask(null), correctionNote: '' })
const completeErrors = ref({})
const completing = ref(false)

const completeTip = computed(() => isReview.value
  ? '请核对经办人申报值与证据；确认后才回写凭证复核日期。'
  : '请核对经办人申报值与证据；确认后才回写凭证到期日并解除自动静默。')

// 与后端 diffDeclared 口径一致：仅比较实际生效的申报维度
function normComparable(f, reviewMode) {
  const newIsLongTerm = reviewMode ? false : !!f.newIsLongTerm
  const newExpiryDate = reviewMode || newIsLongTerm ? null : (f.newExpiryDate || null)
  const newReviewDate = f.newReviewDate || null
  const costCents = f.costActual === null || f.costActual === undefined || f.costActual === '' ? null : Math.round(Number(f.costActual) * 100)
  return {
    newIsLongTerm, newExpiryDate, newReviewDate, costCents,
    costCurrency: f.costCurrency || 'CNY', completionNotes: String(f.completionNotes || '').trim()
  }
}
const completeModified = computed(() => {
  if (!task.value) return false
  const a = normComparable(formFromTask(task.value), isReview.value)
  const b = normComparable(completeForm.value, isReview.value)
  return a.newIsLongTerm !== b.newIsLongTerm || a.newExpiryDate !== b.newExpiryDate || a.newReviewDate !== b.newReviewDate
    || a.costCents !== b.costCents || (a.costCents !== null && a.costCurrency !== b.costCurrency) || a.completionNotes !== b.completionNotes
})
const modifiedLabels = computed(() => {
  if (!task.value) return []
  const a = normComparable(formFromTask(task.value), isReview.value)
  const b = normComparable(completeForm.value, isReview.value)
  const labels = []
  if (a.newIsLongTerm !== b.newIsLongTerm || a.newExpiryDate !== b.newExpiryDate) labels.push('新到期日/长期有效')
  if (a.newReviewDate !== b.newReviewDate) labels.push('下次复核日期')
  if (a.costCents !== b.costCents || (a.costCents !== null && a.costCurrency !== b.costCurrency)) labels.push('实际费用')
  if (a.completionNotes !== b.completionNotes) labels.push('完成说明')
  return labels
})

const completeRules = computed(() => {
  const r = {
    newReviewDate: [{ validator: (_a, v, cb) => { const err = validateReviewDateVal(completeForm.value, v, isReview.value); err ? cb(new Error(err)) : cb() }, trigger: ['change', 'blur'] }],
    completionNotes: [{ max: 2000, message: '完成说明不能超过 2000 字符', trigger: 'blur' }],
    costActual: [{ validator: (_a, v, cb) => { const err = validateCostVal(v); err ? cb(new Error(err)) : cb() }, trigger: ['change', 'blur'] }],
    correctionNote: [{ validator: (_a, v, cb) => {
      if (!completeModified.value) return cb()
      const text = String(v || '').trim()
      if (!text) return cb(new Error('修改了申报字段，请填写修正说明'))
      if (text.length > 500) return cb(new Error('修正说明不能超过 500 字符'))
      cb()
    }, trigger: ['blur', 'change'] }]
  }
  if (!isReview.value) r.newExpiryDate = [{ validator: (_a, v, cb) => { const err = validateExpiryDateVal(completeForm.value, v); err ? cb(new Error(err)) : cb() }, trigger: ['change', 'blur'] }]
  return r
})
function onLongTermChange() {
  if (completeForm.value.newIsLongTerm) completeForm.value.newExpiryDate = ''
  nextTick(() => { completeFormRef.value?.clearValidate('newExpiryDate'); revalidateCompleteReviewDate() })
}
function revalidateCompleteReviewDate() {
  if (completeForm.value.newReviewDate) completeFormRef.value?.validateField('newReviewDate').catch(() => {})
}

async function openComplete() {
  completeForm.value = { ...formFromTask(task.value), correctionNote: '' }
  completeErrors.value = {}
  completeVisible.value = true
  await nextTick(); completeFormRef.value?.clearValidate()
}
async function submitComplete() {
  if (!completeFormRef.value) return
  completeErrors.value = {}
  const okv = await completeFormRef.value.validate().catch(() => false)
  if (!okv) return
  completing.value = true
  try {
    const f = completeForm.value
    await renewalsApi.complete(task.value.id, {
      newExpiryDate: f.newIsLongTerm || isReview.value ? null : f.newExpiryDate,
      newIsLongTerm: isReview.value ? false : !!f.newIsLongTerm,
      newReviewDate: f.newReviewDate || null,
      completionNotes: f.completionNotes || '',
      costActual: f.costActual === null || f.costActual === undefined ? '' : f.costActual,
      costCurrency: f.costCurrency || 'CNY',
      correctionNote: completeModified.value ? f.correctionNote.trim() : ''
    })
    ElMessage.success('验证完成，凭证已回写')
    completeVisible.value = false
    await loadTask()
    emit('changed')
  } catch (e) { reportActionError(e, completeErrors.value, '验证失败') } finally { completing.value = false }
}

// ---------- 退回 / 取消 / 改派 ----------
const reasonVisible = ref(false)
const reasonFormRef = ref(null)
const reasonForm = ref({ reason: '' })
const reasonMode = ref('reject')
const submittingReason = ref(false)
const reasonTitle = computed(() => reasonMode.value === 'reject' ? '退回任务' : '取消任务')
const reasonLabel = computed(() => reasonMode.value === 'reject' ? '退回原因' : '取消原因')
const reasonRules = { reason: [{ required: true, message: '请填写原因', trigger: 'blur' }, { max: 500, message: '原因不能超过 500 字符', trigger: 'blur' }] }
async function openReason(mode) {
  reasonMode.value = mode
  reasonForm.value = { reason: '' }
  reasonVisible.value = true
  await nextTick(); reasonFormRef.value?.clearValidate()
}
async function submitReason() {
  if (!reasonFormRef.value || submittingReason.value) return
  const okv = await reasonFormRef.value.validate().catch(() => false)
  if (!okv) return
  submittingReason.value = true
  try {
    if (reasonMode.value === 'reject') await renewalsApi.reject(task.value.id, reasonForm.value.reason)
    else await renewalsApi.cancel(task.value.id, reasonForm.value.reason)
    ElMessage.success(reasonMode.value === 'reject' ? '已退回给经办人' : '任务已取消')
    reasonVisible.value = false
    await loadTask(); emit('changed')
  } catch (e) { ElMessage.error(e.message || '操作失败') } finally { submittingReason.value = false }
}
function openReject() { openReason('reject') }
function openCancel() { openReason('cancel') }

const reassignVisible = ref(false)
const reassignFormRef = ref(null)
const reassignForm = ref({ assigneeUserId: '' })
const reassignRules = { assigneeUserId: [{ required: true, message: '请选择新的经办人', trigger: 'change' }] }
async function openReassign() {
  reassignForm.value = { assigneeUserId: '' }
  reassignVisible.value = true
  await nextTick(); reassignFormRef.value?.clearValidate()
}
async function submitReassign() {
  if (!reassignFormRef.value) return
  const okv = await reassignFormRef.value.validate().catch(() => false)
  if (!okv) return
  try {
    await renewalsApi.reassign(task.value.id, reassignForm.value.assigneeUserId)
    ElMessage.success('已改派并通知新经办人')
    reassignVisible.value = false
    await loadTask(); emit('changed')
  } catch (e) { ElMessage.error(e.message || '改派失败') }
}

watch(() => props.visible, (v) => {
  if (!v) { completeVisible.value = false; reasonVisible.value = false; reassignVisible.value = false; submitError.value = '' }
})
</script>

<style scoped>
.cm-drawer-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.cm-drawer-title { font-size: 16px; font-weight: 600; color: var(--cm-text); }
.cm-detail-alert { margin-bottom: 12px; }
.cm-detail-section { margin-top: 20px; }
.cm-detail-hint { margin-bottom: 8px; }
.cm-dialog-alert { margin-bottom: 12px; }
.cm-task-meta { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--cm-border); }
.cm-decl-form, .cm-complete-form { margin-top: 8px; }
.cm-field-hint { margin-top: 4px; line-height: 1.5; }
.cm-cost-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; max-width: 100%; }
.cm-drawer-foot { display: flex; align-items: flex-end; gap: 12px; }
.cm-drawer-hints { flex: 1; min-width: 0; }
.cm-foot-btns { flex-wrap: wrap; row-gap: 8px; }
</style>
