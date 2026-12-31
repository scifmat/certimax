<template>
  <div>
    <PageHeader title="凭证台账" :subtitle="`共 ${total} 条 · 数据范围：${scopeName}`">
      <template #actions>
        <el-button v-if="canCreate" type="primary" @click="openCreate">
          <el-icon><Plus /></el-icon><span>新建凭证</span>
        </el-button>
        <el-dropdown v-if="batchItems.length" trigger="click" @command="onBatchCommand">
          <el-button>批量操作<el-icon class="el-icon--right"><ArrowDown /></el-icon></el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item v-for="it in batchItems" :key="it.command" :command="it.command">{{ it.label }}</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </template>
    </PageHeader>

    <div class="cm-filter-card">
      <el-form class="cm-query-form" label-width="76px" @submit.prevent>
        <div class="cm-query-grid">
          <el-form-item label="关键字">
            <el-input v-model="filters.keyword" placeholder="名称 / 编号 / 平台 / 标签 / 权利人" clearable @keyup.enter="applyFilters" @clear="applyFilters" />
          </el-form-item>
          <el-form-item label="一级分类">
            <el-select v-model="filters.category" clearable placeholder="全部" @change="filters.subcategory=''">
              <el-option v-for="c in CATEGORIES" :key="c.value" :value="c.value" :label="c.label" />
            </el-select>
          </el-form-item>
          <el-form-item label="二级分类">
            <el-select v-model="filters.subcategory" clearable placeholder="全部" :disabled="!filters.category">
              <el-option v-for="s in SUBCATEGORIES[filters.category] || []" :key="s.value" :value="s.value" :label="s.label" />
            </el-select>
          </el-form-item>
          <el-form-item label="状态">
            <el-select v-model="filters.status" clearable placeholder="全部">
              <el-option v-for="(label, value) in DISPLAY_STATUS" :key="value" :value="value" :label="label" />
            </el-select>
          </el-form-item>
          <el-form-item label="归属部门">
            <DeptTreeSelect v-model="filters.owner_dept_id" :data="refDepts" placeholder="全部部门（含下级）" width="100%"
              tip="点击部门名称选择本级（筛选含下级），点击箭头展开下级" />
          </el-form-item>
          <el-form-item label="归属人">
            <el-select v-model="filters.owner_user_id" clearable filterable placeholder="全部"><el-option v-for="u in refUsers" :key="u.id" :value="u.id" :label="formatUserName(u)" /></el-select>
          </el-form-item>
          <el-form-item label="保管人">
            <el-select v-model="filters.custodian_user_id" clearable filterable placeholder="全部"><el-option v-for="u in refUsers" :key="u.id" :value="u.id" :label="formatUserName(u)" /></el-select>
          </el-form-item>
          <el-form-item label="账号责任人">
            <el-select v-model="filters.account_owner_user_id" clearable filterable placeholder="全部"><el-option v-for="u in refUsers" :key="u.id" :value="u.id" :label="formatUserName(u)" /></el-select>
          </el-form-item>
          <el-form-item label="到期日">
            <el-date-picker v-model="expiryRange" type="daterange" value-format="YYYY-MM-DD" start-placeholder="起" end-placeholder="止" />
          </el-form-item>
          <el-form-item label="长期有效">
            <el-select v-model="filters.is_long_term" clearable placeholder="全部"><el-option label="是" value="true" /><el-option label="否" value="false" /></el-select>
          </el-form-item>
          <el-form-item label="静默">
            <el-select v-model="filters.is_silenced" clearable placeholder="全部"><el-option label="是" value="true" /><el-option label="否" value="false" /></el-select>
          </el-form-item>
          <el-form-item label="标签">
            <el-input v-model="filters.tags" clearable placeholder="标签关键字" />
          </el-form-item>
        </div>
        <div class="cm-query-actions">
          <el-form-item label="含已归档">
            <el-switch v-model="showArchived" @change="applyFilters" />
          </el-form-item>
          <div class="cm-query-buttons">
            <el-button type="primary" @click="applyFilters">查询</el-button>
            <el-button @click="resetFilters">重置</el-button>
          </div>
        </div>
      </el-form>
    </div>

    <div class="cm-card">
      <div class="cm-toolbar" style="margin-bottom: 8px">
        <span class="cm-small">已选 <b>{{ selectedIds.length }}</b> 条</span>
        <div class="cm-toolbar-right">
          <span class="cm-muted cm-small">排序</span>
          <el-select v-model="sort" style="width: 150px" @change="applyFilters">
            <el-option value="expiry" label="到期日升序" />
            <el-option value="expiry_desc" label="到期日降序" />
            <el-option value="updated" label="更新时间" />
            <el-option value="name" label="名称" />
          </el-select>
        </div>
      </div>

      <el-table ref="tableRef" :data="rows" row-key="id" size="small" border v-loading="loading" empty-text="没有符合条件的凭证" @selection-change="onSelectionChange">
        <el-table-column type="selection" width="46" align="center" />
        <el-table-column label="名称" min-width="220" show-overflow-tooltip>
          <template #default="{ row }"><span class="cm-link" @click="goDetail(row)">{{ row.name }}</span></template>
        </el-table-column>
        <el-table-column label="分类" width="140">
          <template #default="{ row }">
            <div>{{ row.categoryLabel }}</div>
            <div class="cm-muted cm-small">{{ row.subcategoryLabel }}</div>
          </template>
        </el-table-column>
        <el-table-column label="归属人" width="130">
          <template #default="{ row }">
            {{ row.owner_name || '—' }}
            <el-tag v-if="row.state.ownerInactive" size="small" type="danger" effect="plain">已停用</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="归属部门" width="110">
          <template #default="{ row }">{{ row.owner_dept_name || '—' }}</template>
        </el-table-column>
        <el-table-column label="到期日" width="120">
          <template #default="{ row }">
            <el-tag v-if="row.is_long_term" size="small" effect="plain">长期有效</el-tag>
            <span v-else :class="expiryClass(row.state.daysLeft)">{{ row.expiry_date || '—' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="剩余天数" width="100">
          <template #default="{ row }"><span :class="expiryClass(row.state.daysLeft)">{{ daysLeftText(row.state.daysLeft) }}</span></template>
        </el-table-column>
        <el-table-column label="状态" width="100">
          <template #default="{ row }"><StatusTag type="credential" :value="row.state.display" /></template>
        </el-table-column>
        <el-table-column label="标签" min-width="130">
          <template #default="{ row }">
            <el-tag v-for="t in row.tags" :key="t" size="small" effect="plain" style="margin: 2px 4px 2px 0">{{ t }}</el-tag>
            <span v-if="!row.tags?.length" class="cm-muted">—</span>
          </template>
        </el-table-column>
        <el-table-column label="预警" width="110">
          <template #default="{ row }">
            <el-tag v-if="row.state.silenced" size="small" type="info">已静默</el-tag>
            <StatusTag v-else-if="row.state.level" type="level" :value="row.state.level" />
            <span v-else class="cm-muted">—</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="190" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="goDetail(row)">查看</el-button>
            <el-button v-if="canEdit && row.lifecycle === 'ACTIVE'" link type="primary" size="small" @click="openEdit(row)">编辑</el-button>
            <el-button v-if="canArchive && row.lifecycle === 'ACTIVE'" link type="warning" size="small" @click="archiveRow(row)">归档</el-button>
            <el-button v-if="canArchive && row.lifecycle === 'ARCHIVED'" link type="success" size="small" @click="restoreRow(row)">恢复</el-button>
          </template>
        </el-table-column>
      </el-table>

      <div class="cm-pager">
        <el-pagination v-model:current-page="page" v-model:page-size="pageSize" :page-sizes="[20,50,100]" :total="total" layout="total, sizes, prev, pager, next" background @current-change="loadData" @size-change="onSizeChange" />
      </div>
    </div>

    <CredentialForm v-model="formVisible" :credential-id="formId" @saved="loadData" />
    <BatchCreateTaskDialog :visible="batchCreate.visible" :credential-ids="selectedIds.slice()"
      @update:visible="batchCreate.visible = $event" @created="onBatchCreated" />

    <el-dialog v-model="batchEdit.visible" title="批量修改分类 / 部门 / 标签" width="540px" destroy-on-close append-to-body>
      <el-alert type="info" :closable="false" show-icon style="margin-bottom: 12px" :title="`已选 ${selectedIds.length} 条；未填写的项保持不变。`" />
      <el-form label-width="100px">
        <el-form-item label="一级分类">
          <el-select v-model="batchEdit.category" clearable placeholder="不修改" style="width:100%" @change="batchEdit.subcategory=''">
            <el-option v-for="c in CATEGORIES" :key="c.value" :value="c.value" :label="c.label" />
          </el-select>
        </el-form-item>
        <el-form-item label="二级分类">
          <el-select v-model="batchEdit.subcategory" clearable :disabled="!batchEdit.category" placeholder="不修改" style="width:100%">
            <el-option v-for="s in SUBCATEGORIES[batchEdit.category] || []" :key="s.value" :value="s.value" :label="s.label" />
          </el-select>
        </el-form-item>
        <el-form-item label="标签"><el-input v-model="batchEdit.tagsText" placeholder="多个标签用分号分隔；填写后替换原标签" /></el-form-item>
        <el-alert v-if="batchEdit.category" type="warning" :closable="false" show-icon
          title="修改分类将清空不适用于新分类的扩展字段，并写入变更历史，请确认后继续。" />
      </el-form>
      <template #footer><el-button @click="batchEdit.visible=false">取消</el-button><el-button type="primary" @click="submitBatchEdit">确认修改</el-button></template>
    </el-dialog>

    <el-dialog v-model="batchTransfer.visible" title="批量转移责任人" width="520px" destroy-on-close append-to-body>
      <el-alert type="info" :closable="false" show-icon style="margin-bottom: 12px" title="至少指定一项；新责任人必须是启用状态。" />
      <el-alert v-if="transferMetaError" type="error" :closable="false" show-icon style="margin-bottom:12px" :title="transferMetaError" />
      <el-form label-width="110px">
        <el-form-item label="归属人"><el-select v-model="batchTransfer.ownerUserId" clearable filterable placeholder="留空表示不转移" style="width:100%"><el-option v-for="u in transferUsers" :key="u.id" :value="u.id" :label="formatUserName(u)" /></el-select></el-form-item>
        <el-form-item label="保管人"><el-select v-model="batchTransfer.custodianUserId" clearable filterable placeholder="留空表示不转移" style="width:100%"><el-option v-for="u in transferUsers" :key="u.id" :value="u.id" :label="formatUserName(u)" /></el-select></el-form-item>
        <el-form-item label="账号责任人"><el-select v-model="batchTransfer.accountOwnerUserId" clearable filterable placeholder="留空表示不转移" style="width:100%"><el-option v-for="u in transferUsers" :key="u.id" :value="u.id" :label="formatUserName(u)" /></el-select></el-form-item>
      </el-form>
      <template #footer><el-button @click="batchTransfer.visible=false">取消</el-button><el-button type="primary" @click="submitBatchTransfer">确认转移</el-button></template>
    </el-dialog>

    <el-dialog v-model="batchArchive.visible" title="批量归档" width="500px" destroy-on-close append-to-body>
      <el-form label-width="100px">
        <el-form-item label="归档原因" required><el-input v-model="batchArchive.reason" type="textarea" :rows="3" maxlength="200" show-word-limit placeholder="请填写统一的归档原因" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="batchArchive.visible=false">取消</el-button><el-button type="primary" @click="submitBatchArchive">确认归档</el-button></template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch, h } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useSessionStore } from '@/stores/session'
import { credentialsApi } from '@/api/credentials'
import { refApi } from '@/api/ref'
import { CATEGORIES, SUBCATEGORIES, DISPLAY_STATUS } from '@/utils/constants'
import { daysLeftText } from '@/utils/date'
import { formatUserName } from '@/utils/user-format'
import DeptTreeSelect from '@/components/DeptTreeSelect.vue'
import PageHeader from '@/components/PageHeader.vue'
import StatusTag from '@/components/StatusTag.vue'
import CredentialForm from './CredentialForm.vue'
import BatchCreateTaskDialog from '@/views/renewals/components/BatchCreateTaskDialog.vue'

const session = useSessionStore()
const route = useRoute()
const router = useRouter()

const canCreate = computed(() => session.hasPermission('credential:create'))
const canEdit = computed(() => session.hasPermission('credential:edit'))
const canArchive = computed(() => session.hasPermission('credential:archive'))
const scopeName = computed(() => session.scopeName)
const batchItems = computed(() => {
  const items = []
  if (session.hasPermission('credential:batch')) items.push({ command: 'update', label: '批量修改分类 / 部门 / 标签' })
  if (session.hasPermission('credential:transfer')) items.push({ command: 'transfer', label: '批量转移责任人' })
  if (canArchive.value) items.push({ command: 'archive', label: '批量归档' })
  if (session.hasPermission('renewal:create')) items.push({ command: 'renewal', label: '批量创建续期任务' })
  return items
})

const rows = ref([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)
const sort = ref('expiry')
const loading = ref(false)
const showArchived = ref(false)
const filters = reactive({ keyword: '', category: '', subcategory: '', status: '', owner_dept_id: '', owner_user_id: '', custodian_user_id: '', account_owner_user_id: '', is_long_term: '', is_silenced: '', tags: '' })
const expiryRange = ref([])
const refUsers = ref([])
const refDepts = ref([])
async function loadRefMeta() {
  try {
    const [us, ds] = await Promise.all([refApi.users(), refApi.departmentsTree()])
    refUsers.value = us || []
    refDepts.value = ds || []
  } catch { refUsers.value = []; refDepts.value = [] }
}

function expiryClass(d) {
  if (d === null || d === undefined) return ''
  if (d < 0) return 'cm-cell-expired'
  if (d <= 7) return 'cm-cell-urgent'
  if (d <= 14) return 'cm-cell-warning'
  return ''
}

async function loadData() {
  loading.value = true
  try {
    const params = { page: page.value, pageSize: pageSize.value, sort: sort.value, lifecycle: showArchived.value ? '' : 'ACTIVE' }
    for (const [k, v] of Object.entries(filters)) if (v) params[k] = v
    if (filters.status) params.displayStatus = filters.status
    if (expiryRange.value?.length === 2) { params.expiry_from = expiryRange.value[0]; params.expiry_to = expiryRange.value[1] }
    const data = await credentialsApi.list(params)
    rows.value = data.items || []
    total.value = data.total || 0
  } catch (e) {
    // request 拦截器已提示
  } finally {
    loading.value = false
  }
}
function applyFilters() { page.value = 1; loadData() }
function resetFilters() {
  Object.assign(filters, { keyword:'', category:'', subcategory:'', status:'', owner_dept_id:'', owner_user_id:'', custodian_user_id:'', account_owner_user_id:'', is_long_term:'', is_silenced:'', tags:'' })
  expiryRange.value = []
  showArchived.value = false
  if (route.query.keyword || route.query.deptId) router.replace({ path: '/credentials', query: {} })
  applyFilters()
}
function onSizeChange() { page.value = 1; loadData() }
function syncFromRoute() {
  const kw = typeof route.query.keyword === 'string' ? route.query.keyword : ''
  if (filters.keyword !== kw) filters.keyword = kw
  // 工作台部门风险排行点击跳转带 deptId：与后端「含下级」部门筛选口径一致
  const deptId = typeof route.query.deptId === 'string' && /^\d+$/.test(route.query.deptId) ? Number(route.query.deptId) : ''
  if (filters.owner_dept_id !== deptId) filters.owner_dept_id = deptId
}
function onGlobalSearch(e) {
  syncFromRoute()
  applyFilters()
}
watch(() => [route.query.keyword, route.query.deptId], () => { syncFromRoute(); applyFilters() })
onMounted(() => {
  syncFromRoute()
  window.addEventListener('cm-global-search', onGlobalSearch)
  loadRefMeta()
  loadData()
})
onBeforeUnmount(() => window.removeEventListener('cm-global-search', onGlobalSearch))

const tableRef = ref(null)
const selectedIds = ref([])
function onSelectionChange(sel) { selectedIds.value = sel.map((r) => r.id) }
function goDetail(row) { router.push(`/credentials/${row.id}`) }

const formVisible = ref(false)
const formId = ref(null)
function openCreate() { formId.value = null; formVisible.value = true }
function openEdit(row) { formId.value = row.id; formVisible.value = true }

async function archiveRow(row) {
  try {
    const { value } = await ElMessageBox.prompt(() => h('div', [
      h('div', '归档后不出现在默认列表，不参与预警与统计。'),
      h('div', { style: 'margin-top:8px;font-weight:600' }, '归档原因（必填）')
    ]), '归档凭证', {
      inputPlaceholder: '请输入归档原因',
      inputValidator: (v) => (v && v.trim() ? true : '请填写归档原因（必填）'),
      confirmButtonText: '归档', cancelButtonText: '取消', type: 'warning'
    })
    await credentialsApi.archive(row.id, value)
    ElMessage.success('凭证已归档'); loadData()
  } catch (e) {
    if (e === 'cancel' || e === 'close') return
    ElMessage.error(e.message || '归档失败')
  }
}
async function restoreRow(row) {
  try {
    await ElMessageBox.confirm(`确认恢复「${row.name}」？`, '恢复凭证', { type: 'warning', confirmButtonText: '恢复', cancelButtonText: '取消' })
    await credentialsApi.restore(row.id)
    ElMessage.success('凭证已恢复'); loadData()
  } catch { /* 取消或失败已处理 */ }
}

function requireSelection() {
  if (!selectedIds.value.length) { ElMessage.warning('请先勾选凭证'); return false }
  return true
}
function onBatchCommand(cmd) {
  if (!requireSelection()) return
  if (cmd === 'update') { Object.assign(batchEdit, { visible:true, category:'', subcategory:'', tagsText:'' }) }
  else if (cmd === 'transfer') { Object.assign(batchTransfer, { visible:true, ownerUserId:null, custodianUserId:null, accountOwnerUserId:null }); loadTransferUsers() }
  else if (cmd === 'archive') { batchArchive.reason = ''; batchArchive.visible = true }
  else if (cmd === 'renewal') { batchCreate.visible = true }
}
const batchEdit = reactive({ visible:false, category:'', subcategory:'', tagsText:'' })
const batchTransfer = reactive({ visible:false, ownerUserId:null, custodianUserId:null, accountOwnerUserId:null })
const transferUsers = ref([])
const transferMetaError = ref('')
async function loadTransferUsers() {
  transferMetaError.value = ''
  try {
    transferUsers.value = await refApi.users()
    if (!transferUsers.value.length) transferMetaError.value = '引用数据加载失败，请重试'
  } catch { transferUsers.value = []; transferMetaError.value = '引用数据加载失败，请重试' }
}
const batchArchive = reactive({ visible:false, reason:'' })
const batchCreate = reactive({ visible:false })
async function onBatchCreated() { selectedIds.value = []; await loadData() }

function parseTags(t) { return String(t||'').split(/[;,，；]/).map(s=>s.trim()).filter(Boolean) }
async function runBatch(fn, msg) {
  try { await fn(); ElMessage.success(msg); batchEdit.visible=batchTransfer.visible=batchArchive.visible=false; selectedIds.value=[]; await loadData() }
  catch { /* 已提示 */ }
}
function submitBatchEdit() {
  const patch = {}
  if (batchEdit.category) { if (!batchEdit.subcategory) { ElMessage.error('改分类须同时选二级分类'); return } patch.category=batchEdit.category; patch.subcategory=batchEdit.subcategory }
  const tags = parseTags(batchEdit.tagsText); if (tags.length) patch.tags = tags
  if (!Object.keys(patch).length) { ElMessage.error('请至少填写一项'); return }
  const doSubmit = () => runBatch(() => credentialsApi.batchEdit(selectedIds.value.slice(), patch), `已批量修改 ${selectedIds.value.length} 条`)
  // 需求 5.4.5：改分类须确认将清空不适用扩展字段
  if (patch.category) {
    ElMessageBox.confirm(`将把已选 ${selectedIds.value.length} 条凭证改为新分类，并清空不适用于新分类的扩展字段（写入变更历史）。是否继续？`,
      '批量修改分类确认', { type: 'warning', confirmButtonText: '确认修改', cancelButtonText: '取消' })
      .then(doSubmit).catch(() => {})
  } else doSubmit()
}
function submitBatchTransfer() {
  const patch = {}
  for (const k of ['ownerUserId','custodianUserId','accountOwnerUserId']) if (batchTransfer[k]) patch[k] = batchTransfer[k]
  if (!Object.keys(patch).length) { ElMessage.error('请至少指定一项责任人'); return }
  runBatch(() => credentialsApi.batchTransfer(selectedIds.value.slice(), patch), `已批量转移 ${selectedIds.value.length} 条`)
}
function submitBatchArchive() {
  if (!batchArchive.reason.trim()) { ElMessage.error('请填写归档原因'); return }
  runBatch(() => credentialsApi.batchArchive(selectedIds.value.slice(), batchArchive.reason), `已批量归档 ${selectedIds.value.length} 条`)
}
</script>
