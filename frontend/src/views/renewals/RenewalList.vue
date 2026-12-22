<template>
  <div>
    <PageHeader title="续期任务" :subtitle="subtitle">
      <template #actions>
        <el-button v-if="canCreate" @click="goBatchCreate">批量创建</el-button>
        <el-button v-if="canCreate" type="primary" @click="createVisible = true">
          <el-icon><Plus /></el-icon>
          <span>新建续期任务</span>
        </el-button>
      </template>
    </PageHeader>

    <el-alert
      type="info"
      show-icon
      :closable="false"
      class="cm-renewal-tip"
      title="任务逾期会每日生成站内通知给经办人与证书管理员；逾期任务在列表中标红，请尽快办理、改派或取消。"
    />

    <div class="cm-filter-card">
      <el-form :inline="true" :model="draft" label-width="76px" class="cm-filter-form">
        <el-form-item label="状态">
          <el-select v-model="draft.status" placeholder="全部状态" clearable style="width: 140px">
            <el-option v-for="s in statusOptions" :key="s.value" :value="s.value" :label="s.label" />
          </el-select>
        </el-form-item>
        <el-form-item label="经办人">
          <el-select v-model="draft.assigneeId" placeholder="全部经办人" clearable filterable style="width: 200px">
            <el-option v-for="a in assigneeOptions" :key="a.value" :value="a.value" :label="a.label" />
          </el-select>
        </el-form-item>
        <el-form-item label="触发类型">
          <el-select v-model="draft.triggerType" placeholder="全部类型" clearable style="width: 160px">
            <el-option v-for="t in triggerOptions" :key="t.value" :value="t.value" :label="t.label" />
          </el-select>
        </el-form-item>
        <el-form-item label="关联凭证">
          <el-input v-model="draft.keyword" placeholder="凭证名称 / 任务编号" clearable style="width: 220px" @keyup.enter="applyFilters" />
        </el-form-item>
        <el-form-item label="仅看逾期">
          <el-checkbox v-model="draft.overdue" />
        </el-form-item>
      </el-form>
      <div class="cm-toolbar cm-filter-actions">
        <span class="cm-muted cm-small">当前筛选结果 {{ total }} 条</span>
        <div class="cm-toolbar-right">
          <el-button @click="resetFilters">重置</el-button>
          <el-button type="primary" @click="applyFilters"><el-icon><Search /></el-icon><span>查询</span></el-button>
        </div>
      </div>
    </div>

    <div class="cm-card">
      <el-table :data="tasks" row-key="id" border size="small" v-loading="loading" :row-class-name="rowClassName"
        empty-text="没有符合条件的续期任务">
        <el-table-column label="任务编号" width="88">
          <template #default="{ row }"><span class="cm-link cm-mono" @click="openDetail(row)">{{ row.id }}</span></template>
        </el-table-column>
        <el-table-column label="关联凭证" min-width="240">
          <template #default="{ row }">
            <div class="cm-cred-cell">
              <span class="cm-link cm-cred-name" @click="goCredential(row)">{{ row.credentialName || '—' }}</span>
              <div class="cm-cred-sub">
                <StatusTag type="task" :value="row.status" />
                <span class="cm-muted cm-small">{{ row.triggerLabel }}</span>
              </div>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="110"><template #default="{ row }"><StatusTag type="task" :value="row.status" /></template></el-table-column>
        <el-table-column label="经办人" width="110"><template #default="{ row }">{{ row.assigneeName || '—' }}</template></el-table-column>
        <el-table-column label="创建人" width="110"><template #default="{ row }">{{ row.createdByName || '—' }}</template></el-table-column>
        <el-table-column label="开始日期" width="110"><template #default="{ row }">{{ row.startedAt || '—' }}</template></el-table-column>
        <el-table-column label="期望完成日期" width="180">
          <template #default="{ row }">
            <span :class="{ 'cm-danger-text': row.overdue }">{{ row.dueDate || '—' }}</span>
            <span v-if="row.overdue" class="cm-danger-text cm-small" style="margin-left:6px">逾期 {{ row.overdueDays }} 天</span>
          </template>
        </el-table-column>
        <el-table-column label="证据数" width="90" align="center"><template #default="{ row }">{{ row.evidenceCount || 0 }}</template></el-table-column>
        <el-table-column label="操作" width="100" fixed="right">
          <template #default="{ row }"><el-button link type="primary" size="small" @click="openDetail(row)">详情</el-button></template>
        </el-table-column>
      </el-table>
      <div class="cm-pager">
        <el-pagination v-model:current-page="page" v-model:page-size="pageSize" :page-sizes="PAGE_SIZES"
          :total="total" layout="total, sizes, prev, pager, next" background @change="loadData" />
      </div>
    </div>

    <TaskDetailDrawer :task-id="detailTaskId" :visible="detailVisible" @update:visible="onDrawerVisible" @changed="loadData" />
    <CreateTaskDialog :visible="createVisible" @update:visible="createVisible = $event" @created="onCreated" />
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useSessionStore } from '@/stores/session'
import { renewalsApi } from '@/api/renewals'
import PageHeader from '@/components/PageHeader.vue'
import StatusTag from '@/components/StatusTag.vue'
import TaskDetailDrawer from './components/TaskDetailDrawer.vue'
import CreateTaskDialog from './components/CreateTaskDialog.vue'
import { TASK_STATUS, TRIGGER_TYPES, LIMITS } from '@/utils/constants'
import { todayLocal, diffDays } from '@/utils/date'

const session = useSessionStore()
const route = useRoute()
const router = useRouter()
const PAGE_SIZES = LIMITS.PAGE_SIZES
const statusOptions = Object.entries(TASK_STATUS).map(([value, label]) => ({ value, label }))
const triggerOptions = Object.entries(TRIGGER_TYPES).map(([value, label]) => ({ value, label }))
const canCreate = computed(() => session.hasPermission('renewal:create'))

const emptyFilters = () => ({ status: '', triggerType: '', overdue: false, assigneeId: '', keyword: '' })
const draft = ref(emptyFilters())
const applied = ref(emptyFilters())
const tasks = ref([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(PAGE_SIZES[0])
const loading = ref(false)
const assigneeOptions = ref([])

const subtitle = computed(() => `共 ${total.value} 条 · 当前页 ${tasks.value.length} 条`)

function mapTask(t) {
  return {
    id: t.id, credentialId: t.credential_id, credentialName: t.credential_name,
    status: t.status, triggerType: t.trigger_type, triggerLabel: TRIGGER_TYPES[t.trigger_type] || t.trigger_type,
    assigneeUserId: t.assignee_user_id, assigneeName: t.assignee_name,
    createdBy: t.created_by, createdByName: t.created_by_name,
    startedAt: t.started_at, dueDate: t.due_date, evidenceCount: t.evidence_count || 0,
    overdue: !!t.overdue,
    overdueDays: t.due_date ? Math.max(0, Number(diffDays(todayLocal(), t.due_date))) : 0
  }
}

async function loadData() {
  loading.value = true
  try {
    const params = {
      page: page.value, pageSize: pageSize.value,
      status: applied.value.status || undefined,
      triggerType: applied.value.triggerType || undefined,
      assigneeId: applied.value.assigneeId || undefined,
      keyword: applied.value.keyword || undefined,
      overdue: applied.value.overdue ? '1' : undefined
    }
    const data = await renewalsApi.list(params)
    tasks.value = (data.items || []).map(mapTask)
    total.value = data.total || 0
    const ids = new Set()
    for (const t of tasks.value) if (t.assigneeUserId) ids.add(t.assigneeUserId)
    assigneeOptions.value = [...ids].map((id) => {
      const t = tasks.value.find((x) => x.assigneeUserId === id)
      return { value: id, label: t?.assigneeName || String(id) }
    })
  } catch {
    tasks.value = []
    total.value = 0
  } finally {
    loading.value = false
  }
}

function applyFilters() {
  applied.value = { ...draft.value }
  page.value = 1
  loadData()
  syncQuery()
}
function resetFilters() {
  draft.value = emptyFilters()
  applied.value = emptyFilters()
  page.value = 1
  loadData()
  syncQuery()
}
function rowClassName({ row }) { return row.overdue ? 'cm-row-overdue' : '' }
function goCredential(row) { if (row.credentialId) router.push(`/credentials/${row.credentialId}`) }
function goBatchCreate() {
  ElMessage.info('请在凭证台账勾选多条凭证，再使用「批量操作 → 批量创建续期任务」')
  router.push('/credentials')
}

const detailVisible = ref(false)
const detailTaskId = ref(null)
function openDetail(row) {
  detailTaskId.value = row.id
  detailVisible.value = true
  syncQuery()
}
function onDrawerVisible(v) {
  detailVisible.value = v
  if (!v) detailTaskId.value = null
  syncQuery()
}
function onCreated() { createVisible.value = false; loadData() }
const createVisible = ref(false)

function readQuery(q) {
  return {
    status: Object.keys(TASK_STATUS).includes(q.status) ? q.status : '',
    triggerType: Object.keys(TRIGGER_TYPES).includes(q.triggerType) ? q.triggerType : '',
    assigneeId: q.assigneeId || '',
    keyword: typeof q.keyword === 'string' ? q.keyword : '',
    overdue: q.overdue === '1'
  }
}
function syncQuery() {
  const f = applied.value
  const q = {}
  if (f.status) q.status = f.status
  if (f.triggerType) q.triggerType = f.triggerType
  if (f.overdue) q.overdue = '1'
  if (f.assigneeId) q.assigneeId = String(f.assigneeId)
  if (f.keyword) q.keyword = String(f.keyword).trim()
  if (detailTaskId.value) q.taskId = String(detailTaskId.value)
  const same = Object.keys(q).length === Object.keys(route.query).length && Object.keys(q).every((k) => String(route.query[k]) === q[k])
  if (!same) router.replace({ path: '/renewals', query: q })
}
function applyTaskId(q) {
  const id = q.taskId ? Number(q.taskId) : null
  if (id && Number.isFinite(id)) { detailTaskId.value = id; detailVisible.value = true }
}

onMounted(() => {
  const next = readQuery(route.query)
  applied.value = next
  draft.value = { ...next }
  applyTaskId(route.query)
  loadData()
})
watch(() => route.query, (q) => {
  applyTaskId(q)
  const next = readQuery(q)
  if (JSON.stringify(next) !== JSON.stringify(applied.value)) {
    applied.value = next
    draft.value = { ...next }
    page.value = 1
    loadData()
  }
})
</script>

<style scoped>
.cm-renewal-tip { margin-bottom: 12px; }
.cm-filter-form :deep(.el-form-item) { margin-bottom: 12px; }
.cm-filter-actions { margin-bottom: 12px; }
.cm-cred-cell { display: flex; flex-direction: column; gap: 2px; }
.cm-cred-name { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; line-height: 1.45; }
.cm-cred-sub { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
</style>
