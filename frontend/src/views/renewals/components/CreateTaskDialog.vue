<template>
  <el-dialog :model-value="visible" title="新建续期任务" width="580px" destroy-on-close
    @update:model-value="$emit('update:visible', $event)">
    <el-alert v-if="metaError" type="error" :closable="false" show-icon style="margin-bottom:12px" :title="metaError" />
    <el-alert v-if="conflictError" type="error" :closable="false" show-icon style="margin-bottom:12px" :title="conflictError">
      <div v-if="conflictTaskIds.length" style="margin-top:6px">
        <el-button v-for="tid in conflictTaskIds" :key="tid" link type="primary" size="small" @click="goTask(tid)">
          查看已有任务 #{{ tid }}
        </el-button>
      </div>
    </el-alert>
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
      <el-button type="primary" :disabled="!credentialOptions.length && !props.presetCredentialId" :loading="submitting" @click="submit">创建任务</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ref, computed, watch, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useSessionStore } from '@/stores/session'
import { renewalsApi } from '@/api/renewals'
import { credentialsApi } from '@/api/credentials'
import { refApi } from '@/api/ref'
import { CATEGORY_LABEL, TRIGGER_TYPES } from '@/utils/constants'
import { todayLocal, addDays } from '@/utils/date'
import { formatUserName } from '@/utils/user-format'

const props = defineProps({ visible: { type: Boolean, default: false }, presetCredentialId: { type: Number, default: null } })
const emit = defineEmits(['update:visible', 'created'])
const session = useSessionStore()
const router = useRouter()

const formRef = ref(null)
const form = ref({ credentialId: '', triggerType: 'MANUAL', assigneeUserId: '', dueDate: '' })
const credentials = ref([])
const users = ref([])
const loading = ref(false)
const submitting = ref(false)
const metaError = ref('')
const conflictError = ref('')
const conflictTaskIds = ref([])
function goTask(id) {
  emit('update:visible', false)
  router.push({ path: '/renewals', query: { taskId: String(id) } })
}
function parseTaskIds(e) {
  const fromDetails = Array.isArray(e?.details?.openTaskIds) ? e.details.openTaskIds.map(Number) : []
  const fromMessage = [...String(e?.message || '').matchAll(/#(\d+)/g)].map((m) => Number(m[1]))
  return [...new Set([...fromDetails, ...fromMessage])].filter((n) => Number.isInteger(n) && n > 0)
}
const triggerOptions = Object.entries(TRIGGER_TYPES).map(([value, label]) => ({ value, label }))
const credentialOptions = credentials
const assigneeOptions = computed(() => users.value.filter((u) => u.status === 'ENABLED')
  .map((u) => ({ id: u.id, label: formatUserName(u) })))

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
    const [creds, us] = await Promise.all([renewalsApi.creatableCredentials(), refApi.users()])
    credentials.value = creds || []
    users.value = us || []
    if (!users.value.length) metaError.value = '引用数据加载失败，请重试'
  } catch {
    credentials.value = []; users.value = []
    metaError.value = '引用数据加载失败，请重试'
  } finally { loading.value = false }
}

async function resetForm() {
  conflictError.value = ''
  conflictTaskIds.value = []
  form.value = {
    credentialId: props.presetCredentialId || '', triggerType: 'MANUAL',
    assigneeUserId: session.user?.id || '', dueDate: ''
  }
  await loadOptions()
  if (props.presetCredentialId) onCredentialChange(props.presetCredentialId)
  // 预置凭证若已有未关闭任务（不在可创建列表中），给出默认日期并直接提示任务号与跳转入口
  if (props.presetCredentialId && !credentials.value.some((c) => c.id === props.presetCredentialId)) {
    const today = todayLocal()
    try {
      const c = await credentialsApi.get(props.presetCredentialId)
      const candidates = [addDays(today, 30)]
      if (!c.is_long_term && c.expiry_date) candidates.push(addDays(c.expiry_date, -7))
      const pick = candidates.sort()[0]
      form.value.dueDate = pick < today ? today : pick
    } catch { form.value.dueDate = today }
    try {
      const existing = await renewalsApi.list({ credentialId: props.presetCredentialId, pageSize: 100 })
      const ids = (existing.items || []).filter((t) => ['PENDING', 'IN_PROGRESS', 'PENDING_VERIFY'].includes(t.status)).map((t) => t.id)
      if (ids.length) {
        conflictTaskIds.value = ids
        conflictError.value = `该凭证已有未关闭续期任务 ${ids.map((id) => '#' + id).join('、')}，请先办结或取消后再创建`
      }
    } catch { /* 409 时会在提交时展示 */ }
  }
  await nextTick()
  if (formRef.value) formRef.value.clearValidate()
}

watch(() => props.visible, (v) => { if (v) resetForm() })

async function submit() {
  if (!formRef.value || submitting.value) return
  conflictError.value = ''
  conflictTaskIds.value = []
  const valid = await formRef.value.validate().catch(() => false)
  if (!valid) return
  submitting.value = true
  try {
    await renewalsApi.create({ ...form.value })
    ElMessage.success('续期任务已创建，已通知经办人')
    emit('created')
  } catch (e) {
    if (e?.status === 409) {
      conflictError.value = e.message || '该凭证已有未关闭续期任务，请先办结或取消后再创建'
      conflictTaskIds.value = parseTaskIds(e)
      ElMessage.error(conflictError.value)
    } else ElMessage.error(e.message || '创建失败')
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.cm-opt { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.cm-opt-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
