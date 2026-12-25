<template>
  <div>
    <PageHeader title="数据备份管理" subtitle="数据库在线快照与附件目录一致性备份；恢复请使用命令行脚本">
      <template #actions>
        <el-button type="primary" :loading="creating" @click="createBackup"><el-icon><Plus /></el-icon><span>立即备份</span></el-button>
      </template>
    </PageHeader>

    <el-alert type="warning" :closable="false" show-icon style="margin-bottom: 12px"
      title="恢复请使用命令行脚本与运维文档，不提供 Web 一键恢复">
      <div>恢复期间必须停止服务；备份包不包含敏感信息加密密钥，恢复时需确认密钥与备份时一致。详见《部署与运维指南》。</div>
    </el-alert>
    <el-alert type="info" :closable="false" show-icon style="margin-bottom: 12px"
      :title="`保留策略：自动保留最近 ${keepCount} 份备份，超出的最旧备份自动删除并写审计。`" />

    <div class="cm-filter-card">
      <el-form :inline="true" :model="filters" label-width="76px">
        <el-form-item label="状态">
          <el-select v-model="filters.status" clearable placeholder="全部" style="width:120px" @change="loadData">
            <el-option label="成功" value="SUCCESS" /><el-option label="失败" value="FAILED" /><el-option label="进行中" value="RUNNING" />
          </el-select>
        </el-form-item>
        <el-form-item label="方式">
          <el-select v-model="filters.triggerType" clearable placeholder="全部" style="width:120px" @change="loadData">
            <el-option label="手动" value="manual" /><el-option label="定时" value="scheduled" />
          </el-select>
        </el-form-item>
        <el-form-item><el-button @click="resetFilters">重置</el-button><el-button type="primary" @click="loadData">查询</el-button></el-form-item>
      </el-form>
    </div>

    <div class="cm-card">
      <el-table :data="rows" border v-loading="loading" empty-text="暂无备份记录">
        <el-table-column label="文件名" min-width="250" show-overflow-tooltip>
          <template #default="{ row }"><span class="cm-mono cm-small">{{ row.file_name }}</span></template>
        </el-table-column>
        <el-table-column label="大小" width="110"><template #default="{ row }">{{ formatSize(row.file_size) }}</template></el-table-column>
        <el-table-column label="校验值" width="180"><template #default="{ row }"><span class="cm-mono cm-small" :title="row.sha256">{{ row.sha256 ? row.sha256.slice(0, 16) + '…' : '—' }}</span></template></el-table-column>
        <el-table-column label="方式" width="90"><template #default="{ row }">{{ row.trigger_type === 'scheduled' ? '定时' : '手动' }}</template></el-table-column>
        <el-table-column label="状态" width="100"><template #default="{ row }"><StatusTag type="backup" :value="row.status" /></template></el-table-column>
        <el-table-column label="创建人" width="120"><template #default="{ row }">{{ row.created_by_name || '系统' }}</template></el-table-column>
        <el-table-column label="时间" width="160"><template #default="{ row }">{{ formatDateTime(row.created_at) }}</template></el-table-column>
        <el-table-column label="操作" width="220" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" :disabled="row.status !== 'SUCCESS'" @click="download(row)">下载</el-button>
            <el-button link type="primary" size="small" :disabled="row.status !== 'SUCCESS'" @click="verify(row)">校验</el-button>
            <el-button link type="danger" size="small" @click="remove(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
      <div class="cm-pager">
        <el-pagination v-model:current-page="page" v-model:page-size="pageSize" :page-sizes="[10,20,50]"
          :total="total" layout="total, sizes, prev, pager, next" background @change="loadData" />
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { backupApi } from '@/api/backup'
import { configApi } from '@/api/config'
import { formatDateTime } from '@/utils/date'
import PageHeader from '@/components/PageHeader.vue'
import StatusTag from '@/components/StatusTag.vue'

const rows = ref([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)
const loading = ref(false)
const creating = ref(false)
const keepCount = ref(30)
const filters = reactive({ status: '', triggerType: '' })

function formatSize(n) {
  if (!n) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

async function loadData() {
  loading.value = true
  try {
    const data = await backupApi.list({ page: page.value, pageSize: pageSize.value, ...filters })
    rows.value = data.items || []
    total.value = data.total || 0
  } catch {} finally { loading.value = false }
}

async function createBackup() {
  creating.value = true
  try {
    const rec = await backupApi.create()
    ElMessage.success(`备份已创建：${rec.file_name}`)
    await loadData()
  } catch (e) { ElMessage.error(e.message || '备份失败') } finally { creating.value = false }
}

function download(row) {
  const a = document.createElement('a')
  a.href = backupApi.downloadUrl(row.id)
  a.download = row.file_name
  document.body.appendChild(a); a.click(); a.remove()
  ElMessage.success('下载已开始')
}

async function verify(row) {
  try {
    const result = await backupApi.verify(row.id)
    if (result.ok) ElMessage.success('校验通过：校验值一致')
    else ElMessage.error('校验失败：校验值不一致')
  } catch (e) { ElMessage.error(e.message || '校验失败') }
}

async function remove(row) {
  try {
    await ElMessageBox.confirm(`确认删除备份「${row.file_name}」？文件将被移除，操作写审计。`, '删除备份', { type: 'warning' })
    await backupApi.remove(row.id)
    ElMessage.success('备份已删除')
    await loadData()
  } catch (e) { if (e?.message) ElMessage.error(e.message) }
}

function resetFilters() { filters.status = ''; filters.triggerType = ''; page.value = 1; loadData() }
onMounted(async () => {
  loadData()
  try {
    const cfg = await configApi.get()
    const item = (cfg.items || []).find((x) => x.key === 'backupKeepCount')
    if (item) keepCount.value = Number(item.value) || 30
  } catch { /* 权限不足时保留默认值 */ }
})
</script>
