<template>
  <div>
    <PageHeader :title="credential ? credential.name : '凭证详情'" subtitle="凭证基本信息、分类扩展字段与变更历史">
      <template #actions>
        <el-button type="primary" @click="$router.push('/credentials')">返回台账</el-button>
      </template>
    </PageHeader>

    <div v-if="loading" v-loading="loading" style="height: 200px"></div>
    <template v-else-if="credential">
      <div class="cm-card" style="margin-bottom: 12px">
        <div class="cm-toolbar">
          <div>
            <StatusTag type="credential" :value="credential.state.display" />
            <el-tag size="small" effect="plain" style="margin-left:8px">{{ credential.categoryLabel }}</el-tag>
            <span class="cm-muted cm-small" style="margin-left:8px">{{ credential.subcategoryLabel }}</span>
            <el-tag v-if="credential.state.isLongTerm" size="small" type="info" effect="plain" style="margin-left:8px">长期有效</el-tag>
            <StatusTag v-if="credential.state.level" type="level" :value="credential.state.level" />
            <el-tag v-if="credential.state.silenced" size="small" type="warning" effect="plain">静默中</el-tag>
            <!-- R2-09 / FR-USER-05：归属人离职/停用标记 -->
            <el-tag v-if="credential.state.ownerInactive" size="small" type="danger" effect="plain">归属人已离职</el-tag>
            <span class="cm-muted cm-small" style="margin-left:8px">
              最近通知：{{ credential.last_notify_at ? formatDateTime(credential.last_notify_at) : '无' }}
            </span>
          </div>
          <div class="cm-toolbar-right">
            <el-button v-if="canEdit && credential.lifecycle === 'ACTIVE'" size="small" @click="editVisible = true">编辑</el-button>
            <el-button v-if="canEdit && credential.lifecycle === 'ACTIVE'" size="small" plain @click="openSilence">设置静默</el-button>
            <el-button v-if="canEdit && credential.silence_until" size="small" plain @click="clearSilence">取消静默</el-button>
            <el-button v-if="canArchive && credential.lifecycle === 'ACTIVE'" size="small" type="warning" plain @click="archive">归档</el-button>
            <el-button v-if="canArchive && credential.lifecycle === 'ARCHIVED'" size="small" type="success" plain @click="restore">恢复</el-button>
            <el-button v-if="canCreate && credential.lifecycle === 'ACTIVE'" size="small" type="primary" plain @click="openCreateTask">发起续期</el-button>
          </div>
        </div>
      </div>

      <el-tabs v-model="activeTab" type="card">
        <el-tab-pane label="基本信息" name="basic">
          <div class="cm-card"><div class="cm-kv">
            <template v-for="f in basicFields" :key="f.key"><div class="cm-k">{{ f.label }}</div><div class="cm-v">{{ f.value }}</div></template>
          </div></div>
        </el-tab-pane>
        <el-tab-pane :label="`分类扩展字段（${credential.categoryLabel}）`" name="ext">
          <div v-if="extGroups.length" class="cm-card">
            <div v-for="g in extGroups" :key="g.title" style="margin-bottom: 16px">
              <div class="cm-section-title">{{ g.title }}</div>
              <div class="cm-kv">
                <template v-for="f in g.fields" :key="f.key"><div class="cm-k">{{ f.label }}</div><div class="cm-v">{{ f.value }}</div></template>
              </div>
            </div>
          </div>
          <div v-else class="cm-card"><div class="cm-muted">该分类暂无扩展字段数据。</div></div>
        </el-tab-pane>
        <el-tab-pane :label="`变更历史（${logs.length}）`" name="logs">
          <div class="cm-card"><el-table :data="logs" size="small" border empty-text="暂无变更记录">
            <el-table-column label="时间" width="170"><template #default="{ row }">{{ formatDateTime(row.changed_at) }}</template></el-table-column>
            <el-table-column label="字段" width="160"><template #default="{ row }">{{ row.field_name === '_create' ? '创建凭证' : row.fieldLabel }}</template></el-table-column>
            <el-table-column label="变更前" min-width="160" show-overflow-tooltip><template #default="{ row }">{{ row.old_value || '—' }}</template></el-table-column>
            <el-table-column label="变更后" min-width="160" show-overflow-tooltip><template #default="{ row }">{{ row.new_value || '—' }}</template></el-table-column>
            <el-table-column label="变更人" width="110"><template #default="{ row }">{{ row.changed_by_name || '系统' }}</template></el-table-column>
            <el-table-column label="来源" width="100"><template #default="{ row }">{{ CHANGE_SOURCE_LABEL[row.change_source] || row.change_source }}</template></el-table-column>
          </el-table></div>
        </el-tab-pane>
        <el-tab-pane :label="`附件（${attachmentCount}）`" name="files">
          <div class="cm-card"><FileManager owner-type="CREDENTIAL" :owner-id="credential.id" :title="credential.name" @change="refreshCounts" /></div>
        </el-tab-pane>
        <el-tab-pane :label="`敏感信息（${secretCount}）`" name="vault">
          <div class="cm-card">
            <el-alert type="info" :closable="false" show-icon style="margin-bottom:12px" title="平台账号密码、CA PIN 默认脱敏；查看需显式授权并二次确认，全程审计；系统不存储 CA 私钥文件。" />
            <SecretField v-if="credential.category === 'PLATFORM'" :credential-id="credential.id" secret-type="platform_password" @change="refreshCounts" />
            <SecretField v-else-if="credential.category === 'CA'" :credential-id="credential.id" secret-type="ca_pin" @change="refreshCounts" />
            <SecretField :credential-id="credential.id" secret-type="other" @change="refreshCounts" />
          </div>
        </el-tab-pane>
        <el-tab-pane :label="`关联续期任务（${renewalTasks.length}）`" name="tasks">
          <div class="cm-card">
            <el-table :data="renewalTasks" size="small" border empty-text="该凭证暂无续期任务" v-loading="tasksLoading">
              <el-table-column label="任务编号" width="90"><template #default="{ row }"><span class="cm-link cm-mono" @click="goTask(row.id)">{{ row.id }}</span></template></el-table-column>
              <el-table-column label="触发类型" width="120"><template #default="{ row }"><StatusTag type="trigger" :value="row.trigger_type" /></template></el-table-column>
              <el-table-column label="状态" width="100"><template #default="{ row }"><StatusTag type="task" :value="row.status" /></template></el-table-column>
              <el-table-column label="经办人" width="120"><template #default="{ row }">{{ row.assignee_name || '—' }}</template></el-table-column>
              <el-table-column label="期望完成" width="120"><template #default="{ row }">{{ row.due_date || '—' }}</template></el-table-column>
              <el-table-column label="完成回写" min-width="180"><template #default="{ row }">{{ row.new_is_long_term ? '长期有效' : (row.new_expiry_date || row.new_review_date || '—') }}</template></el-table-column>
            </el-table>
          </div>
        </el-tab-pane>
      </el-tabs>
    </template>
    <el-alert v-else type="warning" :closable="false" show-icon title="凭证不存在或不在您的数据范围内" />

    <CredentialForm v-model="editVisible" :credential-id="credential ? credential.id : null" @saved="loadAll" />
    <CreateTaskDialog :visible="createTaskVisible" :preset-credential-id="credential ? credential.id : null"
      @update:visible="createTaskVisible = $event" @created="onTaskCreated" />

    <el-dialog v-model="silenceVisible" title="设置静默" width="480px" destroy-on-close append-to-body>
      <el-alert type="info" :closable="false" show-icon style="margin-bottom:12px" title="静默期间该凭证不生成到期预警；静默只停止通知，不影响列表与工作台状态展示。" />
      <el-form label-width="110px">
        <el-form-item label="静默截止日期" required>
          <el-date-picker v-model="silenceForm.until" type="date" value-format="YYYY-MM-DD" placeholder="请选择日期" style="width:220px" />
        </el-form-item>
        <el-form-item label="静默原因" required>
          <el-input v-model="silenceForm.reason" type="textarea" :rows="3" maxlength="200" show-word-limit placeholder="例如：已提交换证申请，等待审批" />
        </el-form-item>
      </el-form>
      <template #footer><el-button @click="silenceVisible=false">取消</el-button><el-button type="primary" @click="submitSilence">确认设置</el-button></template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, watch, h } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useSessionStore } from '@/stores/session'
import { credentialsApi } from '@/api/credentials'
import { renewalsApi } from '@/api/renewals'
import CreateTaskDialog from '@/views/renewals/components/CreateTaskDialog.vue'
import { FIELD_LABEL, EXTENSION_FIELDS, EXTENSION_GROUPS, CATEGORY_LABEL, SUBCATEGORY_LABEL, fullSubcategoryLabel } from '@/utils/constants'
const CHANGE_SOURCE_LABEL = { MANUAL: '手工', IMPORT: '导入', RENEWAL: '续期回写' }
import { formatDateTime } from '@/utils/date'
import PageHeader from '@/components/PageHeader.vue'
import StatusTag from '@/components/StatusTag.vue'
import FileManager from '@/components/FileManager.vue'
import SecretField from '@/components/SecretField.vue'
import CredentialForm from './CredentialForm.vue'

const route = useRoute()
const router = useRouter()
const session = useSessionStore()
const canEdit = computed(() => session.hasPermission('credential:edit'))
const canArchive = computed(() => session.hasPermission('credential:archive'))
const canCreate = computed(() => session.hasPermission('renewal:create'))
const renewalTasks = ref([])
const tasksLoading = ref(false)
const createTaskVisible = ref(false)
function openCreateTask() { createTaskVisible.value = true }
function goTask(id) { router.push({ path: '/renewals', query: { taskId: String(id) } }) }
async function loadRenewalTasks() {
  if (!credential.value) return
  tasksLoading.value = true
  try {
    const data = await renewalsApi.list({ credentialId: credential.value.id, pageSize: 100 })
    renewalTasks.value = data.items || []
  } catch { renewalTasks.value = [] } finally { tasksLoading.value = false }
}
function onTaskCreated() { createTaskVisible.value = false; loadRenewalTasks(); loadAll() }

const credential = ref(null)
const logs = ref([])
const loading = ref(false)
const activeTab = ref('basic')
const editVisible = ref(false)
const attachmentCount = ref(0)
const secretCount = ref(0)
async function refreshCounts() {
  const id = credential.value?.id
  if (!id) return
  try {
    const c = await credentialsApi.get(id)
    if (credential.value?.id !== id) return
    attachmentCount.value = Number(c.attachmentCount) || 0
    secretCount.value = Number(c.secretCount) || 0
  } catch { /* 保持当前计数，不阻塞其它操作 */ }
}

const BASIC_KEYS = ['name', 'category', 'subcategory', 'owner_user_id', 'owner_dept_id', 'custodian_user_id',
  'effective_date', 'expiry_date', 'is_long_term', 'review_date', 'issuing_authority', 'tags', 'notes',
  'lifecycle', 'silence_until', 'silence_reason']
const BOOL_KEYS = new Set(['is_long_term', 'continuing_education_required', 'auto_renewal', 'mfa_enabled'])
const NAME_KEYS = {
  owner_user_id: 'owner_name', owner_dept_id: 'owner_dept_name',
  custodian_user_id: 'custodian_name', account_owner_user_id: 'account_owner_name'
}
const LIFECYCLE_LABEL = { ACTIVE: '在用', ARCHIVED: '已归档' }
const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/
const toSnake = (s) => s.replace(/([A-Z])/g, '_$1').toLowerCase()
// 表单驼峰字段 → 数据库下划线字段（与 CredentialForm.CAMEL_TO_SNAKE 同源）
const EXT_DB_KEY = { cost: 'cost_cents' }
const displayValue = (key, v, extra = {}) => {
  if (v === null || v === undefined || v === '') return '—'
  if (key === 'mfa_enabled') return v ? '是' : '否（未开启 MFA，存在风险）'
  if (BOOL_KEYS.has(key)) return v ? '是' : '否'
  if (key === 'category') return CATEGORY_LABEL[v] || v
  if (key === 'subcategory') return fullSubcategoryLabel(v)
  if (key === 'lifecycle') return LIFECYCLE_LABEL[v] || v
  if (key === 'cost_cents') return `${(Number(v) / 100).toFixed(2)} ${extra.costCurrency || 'CNY'}`
  if (Array.isArray(v)) return v.join('、')
  if (typeof v === 'string' && ISO_DATETIME_RE.test(v)) return formatDateTime(v)
  return String(v)
}
const basicFields = computed(() => !credential.value ? [] : BASIC_KEYS
  .filter((k) => credential.value[k] !== null && credential.value[k] !== undefined && credential.value[k] !== '' && (!Array.isArray(credential.value[k]) || credential.value[k].length))
  .map((k) => {
    const displayKey = NAME_KEYS[k]
    const v = displayKey ? credential.value[displayKey] : credential.value[k]
    return { key: k, label: FIELD_LABEL[k] || k, value: v === null || v === undefined || v === '' ? '—' : displayValue(k, v) }
  }))
// 仅渲染当前分类定义的扩展字段（白名单），按分组展示；历史停用字段有值时单独展示
const extGroups = computed(() => {
  if (!credential.value) return []
  const cat = credential.value.category
  const defs = EXTENSION_FIELDS[cat] || []
  const byKey = new Map(defs.map((f) => [f.key, f]))
  const used = new Set()
  const fieldOf = (f) => {
    const dbKey = EXT_DB_KEY[f.key] || toSnake(f.key)
    const nameKey = NAME_KEYS[dbKey]
    const raw = nameKey ? credential.value[nameKey] : credential.value[dbKey]
    if (raw === null || raw === undefined || raw === '') return null
    return { key: dbKey, label: f.label, value: displayValue(dbKey, raw, { costCurrency: credential.value.cost_currency }) }
  }
  const result = []
  for (const g of EXTENSION_GROUPS[cat] || []) {
    if (g.when?.subcategory && credential.value.subcategory !== g.when.subcategory) continue
    for (const k of g.keys) used.add(k)
    const fields = g.keys.map((k) => byKey.get(k)).filter((f) => f && !f.deprecated).map(fieldOf).filter(Boolean)
    if (fields.length) result.push({ title: g.title, fields })
  }
  const rest = defs.filter((f) => !used.has(f.key) && !f.deprecated).map(fieldOf).filter(Boolean)
  if (rest.length) result.push({ title: '其他扩展字段', fields: rest })
  const legacy = defs.filter((f) => f.deprecated).map(fieldOf).filter(Boolean)
  if (legacy.length) result.push({ title: '历史兼容字段', fields: legacy })
  return result
})

async function loadAll() {
  loading.value = true
  attachmentCount.value = 0
  secretCount.value = 0
  try {
    const id = Number(route.params.id)
    const [c, l] = await Promise.all([credentialsApi.get(id), credentialsApi.changeLogs(id)])
    credential.value = c
    attachmentCount.value = Number(c.attachmentCount) || 0
    secretCount.value = Number(c.secretCount) || 0
    logs.value = l || []
    await loadRenewalTasks()
  } catch { credential.value = null; attachmentCount.value = 0; secretCount.value = 0 }
  finally { loading.value = false }
}
watch(() => route.params.id, loadAll, { immediate: true })

async function archive() {
  try {
    const { value } = await ElMessageBox.prompt(() => h('div', [
      h('div', '归档后不出现在默认列表，不参与预警与统计。'),
      h('div', { style: 'margin-top:8px;font-weight:600' }, '归档原因（必填）')
    ]), '归档凭证', {
      inputPlaceholder: '请输入归档原因',
      inputValidator: (v) => (v && v.trim() ? true : '请填写归档原因（必填）'),
      confirmButtonText: '归档', cancelButtonText: '取消', type: 'warning'
    })
    await credentialsApi.archive(credential.value.id, value)
    ElMessage.success('凭证已归档'); loadAll()
  } catch (e) {
    if (e === 'cancel' || e === 'close') return
    ElMessage.error(e.message || '归档失败')
  }
}
async function restore() {
  try {
    await ElMessageBox.confirm('确认恢复该凭证？', '恢复凭证', { type: 'warning', confirmButtonText: '恢复', cancelButtonText: '取消' })
    await credentialsApi.restore(credential.value.id)
    ElMessage.success('凭证已恢复'); loadAll()
  } catch {}
}

// 静默设置（阶段 4）
const silenceVisible = ref(false)
const silenceForm = ref({ until: '', reason: '' })
function openSilence() { silenceForm.value = { until: '', reason: '' }; silenceVisible.value = true }
async function submitSilence() {
  if (!silenceForm.value.until) { ElMessage.warning('请选择静默截止日期'); return }
  if (!silenceForm.value.reason.trim()) { ElMessage.warning('请填写静默原因'); return }
  try {
    await credentialsApi.setSilence(credential.value.id, silenceForm.value.until, silenceForm.value.reason)
    ElMessage.success('静默已设置'); silenceVisible.value = false; loadAll()
  } catch (e) { ElMessage.error(e.message || '设置失败') }
}
async function clearSilence() {
  try {
    await ElMessageBox.confirm('取消静默后该凭证将重新参与预警。确认取消？', '取消静默', { type: 'warning' })
    await credentialsApi.clearSilence(credential.value.id)
    ElMessage.success('静默已取消'); loadAll()
  } catch {}
}
</script>

<style scoped>
/* 计数标签与数字不换行、不截断，与现有 Tab 样式保持一致 */
:deep(.el-tabs__item) { white-space: nowrap; }
</style>
