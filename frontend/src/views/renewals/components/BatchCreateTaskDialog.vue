<!-- 批量创建续期任务（需求 5.4.5）：选中凭证统一指定经办人，逐条按默认规则计算 due_date。 -->
<template>
  <el-dialog :model-value="visible" title="批量创建续期任务" width="580px" destroy-on-close
    @update:model-value="$emit('update:visible', $event)">
    <el-alert v-if="metaError" type="error" :closable="false" show-icon style="margin-bottom:12px" :title="metaError" />
    <el-alert type="info" :closable="false" show-icon style="margin-bottom: 12px"
      :title="`已选 ${credentialIds.length} 条凭证；单次最多 500 条。任一凭证不满足条件将整批拒绝并列出原因。`" />
    <el-form ref="formRef" :model="form" :rules="rules" label-width="116px" v-loading="loading">
      <el-form-item label="经办人" prop="assigneeUserId">
        <el-select v-model="form.assigneeUserId" filterable placeholder="请选择经办人" style="width: 100%">
          <el-option v-for="u in assigneeOptions" :key="u.id" :value="u.id" :label="u.label" />
        </el-select>
      </el-form-item>
      <el-form-item label="触发类型" prop="triggerType">
        <el-radio-group v-model="form.triggerType">
          <el-radio v-for="(label, value) in TRIGGER_TYPES" :key="value" :value="value">{{ label }}</el-radio>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="期望完成日期">
        <el-date-picker v-model="form.dueDate" type="date" value-format="YYYY-MM-DD" placeholder="留空则按各凭证默认规则"
          :disabled-date="disableBeforeToday" style="width: 100%" />
        <div class="cm-muted cm-small" style="margin-top: 4px">默认：min(到期日 − 7 天, 今天 + 30 天)，且不早于今天；长期有效取今天 + 30 天。</div>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="$emit('update:visible', false)">取消</el-button>
      <el-button type="primary" :loading="submitting" :disabled="!credentialIds.length" @click="submit">确认创建</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ref, computed, watch, nextTick } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useSessionStore } from '@/stores/session'
import { renewalsApi } from '@/api/renewals'
import { refApi } from '@/api/ref'
import { TRIGGER_TYPES } from '@/utils/constants'
import { todayLocal } from '@/utils/date'

const props = defineProps({ visible: { type: Boolean, default: false }, credentialIds: { type: Array, default: () => [] } })
const emit = defineEmits(['update:visible', 'created'])
const session = useSessionStore()

const formRef = ref(null)
const form = ref({ assigneeUserId: null, triggerType: 'MANUAL', dueDate: '' })
const users = ref([])
const loading = ref(false)
const submitting = ref(false)
const metaError = ref('')
const deptNames = ref(new Map())
const assigneeOptions = computed(() => users.value.filter((u) => u.status === 'ENABLED' && u.employmentStatus !== 'LEFT')
  .map((u) => ({ id: u.id, label: `${u.name}（${deptNames.value.get(u.deptId) || ''}）` })))

function localDate(d) { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` }
function disableBeforeToday(d) { return localDate(d) < todayLocal() }
const rules = {
  assigneeUserId: [{ required: true, message: '请选择经办人', trigger: 'change' }],
  triggerType: [{ required: true, message: '请选择触发类型', trigger: 'change' }]
}

async function loadUsers() {
  loading.value = true
  metaError.value = ''
  try {
    const [us, depts] = await Promise.all([refApi.users(), refApi.departmentsTree()])
    users.value = us || []
    const map = new Map()
    const walk = (nodes) => { for (const n of nodes || []) { map.set(n.id, n.name); walk(n.children) } }
    walk(depts)
    deptNames.value = map
    if (!users.value.length) metaError.value = '引用数据加载失败，请重试'
  } catch { users.value = []; metaError.value = '引用数据加载失败，请重试' } finally { loading.value = false }
}
watch(() => props.visible, async (v) => {
  if (!v) return
  form.value = { assigneeUserId: session.user?.id || null, triggerType: 'MANUAL', dueDate: '' }
  await loadUsers()
  await nextTick(); formRef.value?.clearValidate()
})

async function submit() {
  if (!formRef.value) return
  if (!(await formRef.value.validate().catch(() => false))) return
  submitting.value = true
  try {
    const data = await renewalsApi.batchCreate({
      credentialIds: props.credentialIds,
      triggerType: form.value.triggerType,
      assigneeUserId: form.value.assigneeUserId,
      dueDate: form.value.dueDate || undefined
    })
    emit('update:visible', false)
    ElMessage.success(`已批量创建 ${data.success} 条续期任务，经办人已收到通知`)
    emit('created', data)
  } catch (e) {
    const reasons = e.details || (e.message || '').replace(/^.*?：/, '')
    try {
      await ElMessageBox.alert(String(reasons || e.message || '批量创建失败'), '整批拒绝', { type: 'error', confirmButtonText: '我知道了' })
    } catch { /* 用户关闭提示 */ }
  } finally { submitting.value = false }
}
</script>
