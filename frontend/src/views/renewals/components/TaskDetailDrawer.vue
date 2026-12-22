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
        <div class="cm-k">实际费用</div><div class="cm-v">{{ costText }}</div>
        <div class="cm-k">新到期日</div><div class="cm-v">{{ newExpiryText }}</div>
        <div class="cm-k">下次复核日期</div><div class="cm-v">{{ task.newReviewDate || '—' }}</div>
        <div class="cm-k">完成说明</div><div class="cm-v">{{ task.completionNotes || '—' }}</div>
        <div class="cm-k">退回原因</div><div class="cm-v">{{ task.rejectReason || '—' }}</div>
        <div class="cm-k">取消原因</div><div class="cm-v">{{ task.cancelReason || '—' }}</div>
        <div class="cm-k">验证人</div><div class="cm-v">{{ task.verifiedByName || '—' }}</div>
        <div class="cm-k">验证时间</div><div class="cm-v">{{ formatDateTime(task.verifiedAt) }}</div>
        <div class="cm-k">创建时间</div><div class="cm-v">{{ formatDateTime(task.createdAt) }}</div>
        <div class="cm-k">更新时间</div><div class="cm-v">{{ formatDateTime(task.updatedAt) }}</div>
      </div>
      <div class="cm-section-title cm-detail-section">证据附件</div>
      <div class="cm-muted cm-small cm-detail-hint">证据附件挂接在任务上，不进入凭证附件列表。{{ isOpen ? '' : '任务已关闭，证据仅可预览与下载。' }}</div>
      <FileManager owner-type="TASK" :owner-id="task.id" :readonly="!isOpen" @change="loadTask" />
    </div>
    <div v-else class="cm-empty-tip">{{ loading ? '加载中…' : '任务不存在或不在您的数据范围内' }}</div>
    <template #footer>
      <div v-if="task" class="cm-drawer-foot">
        <div class="cm-drawer-hints">
          <div v-if="selfScopeHint" class="cm-muted cm-small">普通员工仅可经办指派给自己的任务</div>
          <div v-if="needEvidenceHint" class="cm-muted cm-small">提交待验证前请先上传至少 1 个证据。</div>
        </div>
        <div class="cm-toolbar-right">
          <el-button v-if="showStart" type="primary" @click="onStart">接单</el-button>
          <el-button v-if="showSubmit" type="primary" @click="onSubmit">提交待验证</el-button>
          <el-button v-if="showComplete" type="primary" @click="openComplete">验证完成</el-button>
          <el-button v-if="showReject" type="warning" plain @click="openReject">退回</el-button>
          <el-button v-if="showReassign" @click="openReassign">改派</el-button>
          <el-button v-if="showCancel" type="danger" plain @click="openCancel">取消</el-button>
          <el-button @click="$emit('update:visible', false)">关闭</el-button>
        </div>
      </div>
    </template>
  </el-drawer>

  <el-dialog v-model="completeVisible" title="验证完成" width="520px" destroy-on-close>
    <el-alert type="info" show-icon :closable="false" class="cm-dialog-alert" :title="completeTip" />
    <el-form ref="completeFormRef" :model="completeForm" :rules="completeRules" label-width="120px">
      <template v-if="isReview">
        <el-form-item label="下次复核日期" prop="newReviewDate">
          <el-date-picker v-model="completeForm.newReviewDate" type="date" value-format="YYYY-MM-DD"
            :disabled-date="disableNotAfterToday" style="width:100%" />
        </el-form-item>
      </template>
      <template v-else>
        <el-form-item label="长期有效"><el-checkbox v-model="completeForm.newIsLongTerm" @change="onLongTermChange">该凭证续期后长期有效</el-checkbox></el-form-item>
        <el-form-item label="新到期日" prop="newExpiryDate">
          <el-date-picker v-model="completeForm.newExpiryDate" type="date" value-format="YYYY-MM-DD"
            :disabled="completeForm.newIsLongTerm" :disabled-date="disableNotAfterToday" style="width:100%" />
        </el-form-item>
      </template>
      <el-form-item label="实际费用">
        <el-input-number v-model="completeForm.costActual" :min="0" :precision="2" :step="100" controls-position="right" style="width:200px" />
        <span class="cm-muted cm-small" style="margin-left:8px">CNY，独立记录，不回写凭证</span>
      </el-form-item>
      <el-form-item label="完成说明">
        <el-input v-model="completeForm.completionNotes" type="textarea" :rows="3" maxlength="2000" show-word-limit />
      </el-form-item>
    </el-form>
    <template #footer><el-button @click="completeVisible = false">取消</el-button><el-button type="primary" @click="submitComplete">确认完成</el-button></template>
  </el-dialog>

  <el-dialog v-model="reasonVisible" :title="reasonTitle" width="480px" destroy-on-close>
    <el-form ref="reasonFormRef" :model="reasonForm" :rules="reasonRules" label-width="90px">
      <el-form-item :label="reasonLabel" prop="reason">
        <el-input v-model="reasonForm.reason" type="textarea" :rows="3" maxlength="500" show-word-limit />
      </el-form-item>
    </el-form>
    <template #footer><el-button @click="reasonVisible = false">取消</el-button><el-button type="primary" @click="submitReason">确认</el-button></template>
  </el-dialog>

  <el-dialog v-model="reassignVisible" title="改派经办人" width="480px" destroy-on-close>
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

const props = defineProps({ taskId: { type: Number, default: null }, visible: { type: Boolean, default: false } })
const emit = defineEmits(['update:visible', 'changed'])
const session = useSessionStore()
const router = useRouter()
const task = ref(null)
const loading = ref(false)
const users = ref([])
const deptNames = ref(new Map())
const evidenceCount = ref(0)

function mapTask(t) {
  // 逾期天数按今天（Asia/Shanghai）动态计算，未逾期为 0
  const days = t.due_date ? Math.max(0, Number(diffDays(todayLocal(), t.due_date)) || 0) : 0
  return {
    id: t.id, credentialId: t.credential_id, credentialName: t.credential_name,
    status: t.status, triggerType: t.trigger_type, assigneeUserId: t.assignee_user_id,
    assigneeName: t.assignee_name, createdBy: t.created_by, createdByName: t.created_by_name,
    verifiedBy: t.verified_by, verifiedByName: t.verified_by_name,
    startedAt: t.started_at, dueDate: t.due_date, costActualCents: t.cost_actual_cents,
    costCurrency: t.cost_currency, newExpiryDate: t.new_expiry_date, newIsLongTerm: !!t.new_is_long_term,
    newReviewDate: t.new_review_date, completionNotes: t.completion_notes,
    rejectReason: t.reject_reason, cancelReason: t.cancel_reason,
    verifiedAt: t.verified_at, createdAt: t.created_at, updatedAt: t.updated_at,
    overdue: !!t.overdue, overdueDays: days
  }
}

async function loadTask() {
  if (!props.taskId) { task.value = null; return }
  loading.value = true
  try {
    const [t, files] = await Promise.all([renewalsApi.get(props.taskId), renewalsApi.files(props.taskId)])
    task.value = mapTask(t)
    evidenceCount.value = (files || []).length
  } catch { task.value = null } finally { loading.value = false }
}
async function loadUsers() {
  try {
    const [us, depts] = await Promise.all([refApi.users(), refApi.departmentsTree()])
    users.value = us || []
    const map = new Map()
    const walk = (nodes) => { for (const n of nodes || []) { map.set(n.id, n.name); walk(n.children) } }
    walk(depts)
    deptNames.value = map
  } catch { users.value = [] }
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
const showSubmit = computed(() => task.value?.status === 'IN_PROGRESS' && canHandle.value && canOperate.value)
const showReassign = computed(() => isOpen.value && canHandle.value && !isSelfScope.value)
const showComplete = computed(() => task.value?.status === 'PENDING_VERIFY' && canVerify.value)
const showReject = showComplete
const showCancel = computed(() => isOpen.value && canVerify.value)
const selfScopeHint = computed(() => isOpen.value && isSelfScope.value && !isMine.value)
const needEvidenceHint = computed(() => task.value?.status === 'IN_PROGRESS' && evidenceCount.value === 0)
const costText = computed(() => task.value?.costActualCents === null || task.value?.costActualCents === undefined ? '—'
  : `${(task.value.costActualCents / 100).toFixed(2)} ${task.value.costCurrency || 'CNY'}`)
const newExpiryText = computed(() => task.value?.status !== 'COMPLETED' ? '—'
  : task.value.newIsLongTerm ? '长期有效' : (task.value.newExpiryDate || '—'))
const assigneeCandidates = computed(() => users.value.filter((u) => u.status === 'ENABLED' && u.id !== task.value?.assigneeUserId)
  .map((u) => ({ id: u.id, label: `${u.name} · ${deptNames.value.get(u.deptId) || ''}` })))

function goCredential() { if (task.value) router.push(`/credentials/${task.value.credentialId}`) }
async function act(fn, msg) {
  try { await fn(); ElMessage.success(msg); await loadTask(); emitsChanged() }
  catch (e) { ElMessage.error(e.message || '操作失败') }
}

function onStart() { act(() => renewalsApi.start(task.value.id), '已接单') }
function onSubmit() { act(() => renewalsApi.submit(task.value.id), '已提交待验证') }

const completeVisible = ref(false)
const completeFormRef = ref(null)
const completeForm = ref({ newExpiryDate: '', newIsLongTerm: false, newReviewDate: '', completionNotes: '', costActual: null })
const completeTip = computed(() => isReview.value ? '完成后将回写凭证复核日期并生成“续期已完成”通知。' : '完成后将回写凭证到期日并生成“续期已完成”通知。')
function localDate(d) { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` }
function disableNotAfterToday(d) { return localDate(d) <= todayLocal() }
const completeRules = computed(() => {
  const r = { completionNotes: [{ max: 2000, message: '完成说明不能超过 2000 字符', trigger: 'blur' }] }
  if (isReview.value) r.newReviewDate = [{ validator: (_a, v, cb) => (!v ? cb(new Error('请填写下次复核日期')) : v <= todayLocal() ? cb(new Error('下次复核日期必须晚于今天')) : cb()), trigger: 'change' }]
  else r.newExpiryDate = [{ validator: (_a, v, cb) => (completeForm.value.newIsLongTerm ? cb() : !v ? cb(new Error('请填写新到期日，或勾选长期有效')) : v <= todayLocal() ? cb(new Error('新到期日必须晚于今天')) : cb()), trigger: 'change' }]
  return r
})
function onLongTermChange(checked) { if (checked) { completeForm.value.newExpiryDate = ''; nextTick(() => completeFormRef.value?.clearValidate('newExpiryDate')) } }
async function openComplete() {
  completeForm.value = { newExpiryDate: '', newIsLongTerm: false, newReviewDate: '', completionNotes: '', costActual: null }
  completeVisible.value = true
  await nextTick(); completeFormRef.value?.clearValidate()
}
async function submitComplete() {
  if (!completeFormRef.value) return
  const okv = await completeFormRef.value.validate().catch(() => false)
  if (!okv) return
  const f = completeForm.value
  try {
    await renewalsApi.complete(task.value.id, {
      newExpiryDate: f.newIsLongTerm ? null : f.newExpiryDate,
      newIsLongTerm: !!f.newIsLongTerm,
      newReviewDate: isReview.value ? f.newReviewDate : null,
      completionNotes: f.completionNotes,
      costActual: f.costActual === null || f.costActual === undefined ? '' : f.costActual
    })
    ElMessage.success('验证完成，凭证已回写')
    completeVisible.value = false
    await loadTask()
    emitsChanged()
  } catch (e) { ElMessage.error(e.message || '验证失败') }
}

const reasonVisible = ref(false)
const reasonFormRef = ref(null)
const reasonForm = ref({ reason: '' })
const reasonMode = ref('reject')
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
  if (!reasonFormRef.value) return
  const okv = await reasonFormRef.value.validate().catch(() => false)
  if (!okv) return
  try {
    if (reasonMode.value === 'reject') await renewalsApi.reject(task.value.id, reasonForm.value.reason)
    else await renewalsApi.cancel(task.value.id, reasonForm.value.reason)
    ElMessage.success(reasonMode.value === 'reject' ? '已退回给经办人' : '任务已取消')
    reasonVisible.value = false
    await loadTask(); emitsChanged()
  } catch (e) { ElMessage.error(e.message || '操作失败') }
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
    await loadTask(); emitsChanged()
  } catch (e) { ElMessage.error(e.message || '改派失败') }
}

function emitsChanged() { emit('changed') }

watch(() => props.visible, (v) => {
  if (!v) { completeVisible.value = false; reasonVisible.value = false; reassignVisible.value = false }
})
</script>

<style scoped>
.cm-drawer-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.cm-drawer-title { font-size: 16px; font-weight: 600; color: var(--cm-text); }
.cm-detail-alert { margin-bottom: 12px; }
.cm-detail-section { margin-top: 20px; }
.cm-detail-hint { margin-bottom: 8px; }
.cm-drawer-foot { display: flex; align-items: flex-end; gap: 12px; }
.cm-drawer-hints { flex: 1; min-width: 0; }
.cm-dialog-alert { margin-bottom: 12px; }
</style>
