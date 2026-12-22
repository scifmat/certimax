<template>
  <el-dialog :model-value="visible" title="新建续期任务" width="580px" destroy-on-close
    @update:model-value="$emit('update:visible', $event)">
    <el-alert v-if="metaError" type="error" :closable="false" show-icon style="margin-bottom:12px" :title="metaError" />
    <el-form ref="formRef" :model="form" :rules="rules" label-width="116px" v-loading="loading">
      <el-form-item label="关联凭证" prop="credentialId">
        <el-select v-model="form.credentialId" filterable placeholder="请选择凭证" style="width: 100%" @change="onCredentialChange">
          <el-option v-for="c in credentialOptions" :key="c.id" :value="c.id" :label="c.name">
            <div class="cm-opt">
              <span class="cm-opt-name">{{ c.name }}</span>
              <span class="cm-muted cm-small">{{ CATEGORY_LABEL[c.category] }} · {{ expiryText(c) }}</span>
            </div>
          </el-option>
        </el-select>
        <div class="cm-muted cm-small" style="margin-top:4px">仅列出未归档、无未关闭任务且在您数据范围内的凭证。</div>
        <div v-if="!credentialOptions.length" class="cm-empty-tip cm-small">当前没有可创建任务的凭证。</div>
      </el-form-item>
      <el-form-item label="触发类型" prop="triggerType">
        <el-radio-group v-model="form.triggerType">
          <el-radio v-for="t in triggerOptions" :key="t.value" :value="t.value">{{ t.label }}</el-radio>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="经办人" prop="assigneeUserId">
        <el-select v-model="form.assigneeUserId" filterable placeholder="请选择经办人" style="width: 100%">
          <el-option v-for="u in assigneeOptions" :key="u.id" :value="u.id" :label="u.label" />
        </el-select>
        <div class="cm-muted cm-small" style="margin-top:4px">仅可选启用状态的用户；创建后会发送站内通知。</div>
      </el-form-item>
      <el-form-item label="期望完成日期" prop="dueDate">
        <el-date-picker v-model="form.dueDate" type="date" value-format="YYYY-MM-DD" placeholder="请选择期望完成日期"
          :disabled-date="disableBeforeToday" style="width: 100%" />
        <div class="cm-muted cm-small" style="margin-top:4px">默认取“到期日 − 7 天”与“今天 + 30 天”中较早者，且不早于今天。</div>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="$emit('update:visible', false)">取消</el-button>
      <el-button type="primary" :disabled="!credentialOptions.length" :loading="submitting" @click="submit">创建任务</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ref, computed, watch, nextTick } from 'vue'
import { ElMessage } from 'element-plus'
import { useSessionStore } from '@/stores/session'
import { renewalsApi } from '@/api/renewals'
import { refApi } from '@/api/ref'
import { CATEGORY_LABEL, TRIGGER_TYPES } from '@/utils/constants'
import { todayLocal } from '@/utils/date'

const props = defineProps({ visible: { type: Boolean, default: false }, presetCredentialId: { type: Number, default: null } })
const emit = defineEmits(['update:visible', 'created'])
const session = useSessionStore()

const formRef = ref(null)
const form = ref({ credentialId: '', triggerType: 'MANUAL', assigneeUserId: '', dueDate: '' })
const credentials = ref([])
const users = ref([])
const loading = ref(false)
const submitting = ref(false)
const metaError = ref('')
const triggerOptions = Object.entries(TRIGGER_TYPES).map(([value, label]) => ({ value, label }))
const credentialOptions = credentials
const deptNames = ref(new Map())
const assigneeOptions = computed(() => users.value.filter((u) => u.status === 'ENABLED')
  .map((u) => ({ id: u.id, label: `${u.name} · ${deptNames.value.get(u.deptId ?? u.dept_id) || ''}` })))

function expiryText(c) {
  if (!c.is_long_term && c.expiry_date) return `到期 ${c.expiry_date}`
  return c.is_long_term ? '长期有效' : '无到期日'
}
function localDate(d) {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
function disableBeforeToday(d) { return localDate(d) < todayLocal() }

const rules = {
  credentialId: [{ required: true, message: '请选择关联凭证', trigger: 'change' }],
  triggerType: [{ required: true, message: '请选择触发类型', trigger: 'change' }],
  assigneeUserId: [{ required: true, message: '请选择经办人', trigger: 'change' }],
  dueDate: [{ validator: (_r, v, cb) => (!v ? cb(new Error('请填写期望完成日期')) : v < todayLocal() ? cb(new Error('期望完成日期不得早于今天')) : cb()), trigger: 'change' }]
}

function onCredentialChange(id) {
  const c = credentials.value.find((x) => x.id === id)
  form.value.dueDate = c?.suggestedDueDate || ''
}

async function loadOptions() {
  loading.value = true
  metaError.value = ''
  try {
    const [creds, us, depts] = await Promise.all([renewalsApi.creatableCredentials(), refApi.users(), refApi.departmentsTree()])
    credentials.value = creds || []
    users.value = us || []
    const map = new Map()
    const walk = (nodes) => { for (const n of nodes || []) { map.set(n.id, n.name); walk(n.children) } }
    walk(depts)
    deptNames.value = map
    if (!users.value.length) metaError.value = '引用数据加载失败，请重试'
  } catch {
    credentials.value = []; users.value = []
    metaError.value = '引用数据加载失败，请重试'
  } finally { loading.value = false }
}

async function resetForm() {
  form.value = {
    credentialId: props.presetCredentialId || '', triggerType: 'MANUAL',
    assigneeUserId: session.user?.id || '', dueDate: ''
  }
  await loadOptions()
  if (props.presetCredentialId) onCredentialChange(props.presetCredentialId)
  await nextTick()
  if (formRef.value) formRef.value.clearValidate()
}

watch(() => props.visible, (v) => { if (v) resetForm() })

async function submit() {
  if (!formRef.value) return
  const valid = await formRef.value.validate().catch(() => false)
  if (!valid) return
  submitting.value = true
  try {
    await renewalsApi.create({ ...form.value })
    ElMessage.success('续期任务已创建，已通知经办人')
    emit('created')
  } catch (e) {
    ElMessage.error(e.message || '创建失败')
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.cm-opt { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.cm-opt-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
