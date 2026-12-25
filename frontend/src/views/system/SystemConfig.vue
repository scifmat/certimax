<template>
  <div>
    <PageHeader title="系统基础配置" subtitle="可配置项即时生效；会话类配置对新会话生效；变更写审计">
      <template #actions>
        <el-button @click="loadData">还原</el-button>
        <el-button type="primary" :loading="saving" :disabled="!dirtyKeys.length" @click="saveAll">保存（{{ dirtyKeys.length }} 项待保存）</el-button>
      </template>
    </PageHeader>

    <el-alert type="info" :closable="false" show-icon style="margin-bottom: 12px"
      title="配置变更即时生效并写入审计日志；会话类配置对新会话生效" />

    <div v-for="group in groups" :key="group" class="cm-card">
      <div class="cm-section-title">{{ group }}</div>
      <div v-for="item in itemsByGroup(group)" :key="item.key" class="cfg-row">
        <div class="cfg-label">
          <div class="cfg-name">{{ item.label }}<el-tag v-if="isDirty(item)" size="small" type="warning" effect="plain" style="margin-left:6px">已修改</el-tag></div>
          <div class="cm-muted cm-small">{{ item.description }}</div>
        </div>
        <div class="cfg-control">
          <el-input v-if="item.type === 'string'" v-model="draft[item.key]" maxlength="60" show-word-limit />
          <el-input-number v-else-if="item.type === 'number'" v-model="draft[item.key]" :min="item.min" :step="1" :precision="0"
            @change="onNumberChange(item)" />
          <el-time-picker v-else-if="item.type === 'time'" v-model="draft[item.key]" value-format="HH:mm" format="HH:mm" :clearable="false" />
          <el-checkbox-group v-else-if="item.type === 'array'" v-model="draft[item.key]">
            <el-checkbox v-for="opt in item.allowed" :key="opt" :value="opt">{{ opt.toUpperCase() }}</el-checkbox>
          </el-checkbox-group>
          <div v-if="item.min !== undefined" :class="fieldErrors[item.key] ? 'cm-danger-text cm-small' : 'cm-muted cm-small'">
            取值区间：{{ item.min }}–{{ item.max }}
          </div>
          <div v-if="fieldErrors[item.key]" class="cm-danger-text cm-small">{{ fieldErrors[item.key] }}</div>
        </div>
      </div>
    </div>

    <div class="cm-card">
      <div class="cm-section-title">固定参数（只读，不提供配置入口）</div>
      <div class="cm-kv">
        <template v-for="item in fixed" :key="item.label">
          <div class="cm-k">{{ item.label }}</div><div class="cm-v">{{ item.value }}</div>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { ElMessage } from 'element-plus'
import { configApi } from '@/api/config'
import PageHeader from '@/components/PageHeader.vue'

const items = ref([])
const fixed = ref([])
const draft = ref({})
const original = ref({})
const saving = ref(false)
const fieldErrors = ref({})

const groups = computed(() => [...new Set(items.value.map((i) => i.group))])
const itemsByGroup = (g) => items.value.filter((i) => i.group === g)
const normalize = (v) => Array.isArray(v) ? [...v].sort().join(',') : String(v)
const isDirty = (item) => normalize(draft.value[item.key]) !== normalize(original.value[item.key])
const dirtyKeys = computed(() => items.value.filter(isDirty).map((i) => i.key))

function rangeError(item, value) {
  if (item.min === undefined || item.max === undefined) return ''
  const n = Number(value)
  if (!Number.isInteger(n) || n < item.min || n > item.max) {
    return `${item.label} 必须为 ${item.min}–${item.max} 之间的整数，当前 ${value} 超出范围`
  }
  return ''
}
function onNumberChange(item) {
  const err = rangeError(item, draft.value[item.key])
  fieldErrors.value = { ...fieldErrors.value, [item.key]: err }
  if (err) ElMessage.warning(err)
}
function applyData(data) {
  items.value = data.items || []
  fixed.value = data.fixed || []
  const d = {}
  for (const item of items.value) d[item.key] = Array.isArray(item.value) ? [...item.value] : item.value
  draft.value = d
  original.value = JSON.parse(JSON.stringify(d))
  fieldErrors.value = {}
}

async function loadData() {
  try { applyData(await configApi.get()) } catch (e) { ElMessage.error(e.message || '配置加载失败') }
}

async function saveAll() {
  if (!dirtyKeys.value.length) return
  const errors = {}
  for (const item of items.value) {
    const err = rangeError(item, draft.value[item.key])
    if (err) errors[item.key] = err
  }
  fieldErrors.value = errors
  const first = Object.values(errors)[0]
  if (first) { ElMessage.error(first); return }
  saving.value = true
  try {
    const changes = dirtyKeys.value.map((key) => ({ key, value: draft.value[key] }))
    const result = await configApi.save(changes)
    ElMessage.success(`已保存 ${result.updated} 项配置，变更已写入审计`)
    await loadData()
  } catch (e) { ElMessage.error(e.message || '保存失败') } finally { saving.value = false }
}

onMounted(loadData)
</script>

<style scoped>
.cfg-row { display: grid; grid-template-columns: minmax(200px, 300px) 1fr; gap: 16px; padding: 12px 0; border-top: 1px solid #eef1f5; align-items: start; }
.cfg-row:first-of-type { border-top: none; padding-top: 0; }
.cfg-name { font-weight: 600; }
.cfg-control { max-width: 420px; }
@media (max-width: 1100px) { .cfg-row { grid-template-columns: 1fr; } }
</style>
