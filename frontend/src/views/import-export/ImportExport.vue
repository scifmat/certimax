<template>
  <div class="cm-ie-page">
    <PageHeader title="导入导出" :subtitle="pageSubtitle" />
    <el-tabs v-model="activeTab" class="cm-ie-tabs" @tab-change="onTabChange">
      <el-tab-pane label="台账导入导出" name="ledger">
    <el-alert v-if="!canImport && !canExport" type="warning" :closable="false" show-icon title="当前角色没有导入或导出权限。" />

    <template v-if="canImport">
      <div class="cm-card">
        <div class="cm-section-title">模板导入</div>
        <el-steps :active="stepActive" finish-status="success" simple class="cm-ie-steps">
          <el-step title="① 下载模板" /><el-step title="② 上传文件并校验" /><el-step title="③ 确认导入" />
        </el-steps>
        <div class="cm-ie-block">
          <div class="cm-ie-block-title">① 下载模板</div>
          <div class="cm-muted cm-small">模板包含通用字段与分类扩展字段、填写说明与枚举取值；不含密码/PIN。单次导入不超过 2000 行。</div>
          <div class="cm-ie-actions">
            <el-button size="small" type="primary" plain @click="downloadTemplate">下载导入模板</el-button>
          </div>
        </div>
        <div class="cm-ie-block">
          <div class="cm-ie-block-title">② 上传文件并校验</div>
          <div class="cm-muted cm-small">上传后系统解析校验并返回校验报告，确认后才写入台账；默认仅新增，库内已存在或文件内重复的行自动跳过，错误行不会导入，可下载明细修正后重新上传。</div>
          <div class="cm-ie-actions">
            <input ref="fileInputRef" type="file" accept=".xlsx,.xls" style="display:none" @change="onFileChange" />
            <el-button size="small" type="primary" :loading="parsing" @click="fileInputRef && fileInputRef.click()">选择文件并校验</el-button>
            <span v-if="currentFileName" class="cm-muted cm-small">当前文件：{{ currentFileName }}</span>
          </div>
        </div>
        <div v-if="report" class="cm-ie-block">
          <div class="cm-ie-block-title">③ 校验报告与确认导入</div>
          <div class="cm-muted cm-small">文件：{{ report.fileName }} · 批次：{{ report.batchId.slice(0, 8) }}</div>
          <div class="cm-ie-stats">
            <StatCard label="总行数" :value="report.total" tone="primary" />
            <StatCard label="可新增行数" :value="report.okCount" tone="success" />
            <StatCard label="跳过重复" :value="report.skipCount || 0" :tone="report.skipCount ? 'warning' : 'default'" />
            <StatCard label="错误行数" :value="report.invalidCount ?? report.errorCount" :tone="report.invalidCount ? 'danger' : 'default'" />
          </div>
          <div class="cm-ie-sub">未导入明细（{{ report.errorCount }} 行：跳过重复 {{ report.skipCount || 0 }} · 错误 {{ report.invalidCount ?? 0 }}）</div>
          <div class="cm-toolbar">
            <span class="cm-muted cm-small">重复行与错误行均不会导入，可下载明细查看原因；重复行不覆盖已有数据。</span>
            <div class="cm-toolbar-right">
              <el-button size="small" :disabled="!report.errorCount" @click="downloadErrors">下载错误明细</el-button>
            </div>
          </div>
          <el-table :data="report.errorRows" size="small" border max-height="260" empty-text="没有未导入行">
            <el-table-column prop="rowNo" label="行号" width="80" align="center" />
            <el-table-column prop="name" label="凭证名称" min-width="180" show-overflow-tooltip />
            <el-table-column label="类型" width="100" align="center">
              <template #default="{ row }">
                <el-tag v-if="row.type === 'duplicate'" size="small" type="warning">跳过重复</el-tag>
                <el-tag v-else size="small" type="danger">错误</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="原因" min-width="320"><template #default="{ row }">{{ row.reasons.join('；') }}</template></el-table-column>
          </el-table>
          <div class="cm-ie-sub">可导入行预览（前 5 条）</div>
          <el-table :data="report.preview" size="small" border empty-text="没有可导入的行">
            <el-table-column prop="name" label="凭证名称" min-width="200" show-overflow-tooltip />
            <el-table-column prop="category" label="分类" width="140" />
            <el-table-column prop="owner" label="归属人" width="110" />
            <el-table-column prop="expiry" label="到期日" width="130" />
          </el-table>
          <div class="cm-ie-confirm">
            <el-button type="primary" :disabled="!report.okCount || remainMinutes === 0" :loading="importing" @click="confirmImport">确认导入</el-button>
            <span class="cm-muted cm-small">仅新增校验通过的行，重复行自动跳过；校验结果 30 分钟内有效（剩余约 {{ remainMinutes }} 分钟）。</span>
          </div>
        </div>
        <div v-if="imported" class="cm-ie-done">
          <span>已成功新增 <b>{{ imported.count }}</b> 条凭证（跳过重复 {{ imported.skipped || 0 }} 条、错误 {{ imported.errors || 0 }} 条；文件：{{ imported.fileName }}）；批次与审计已写入。</span>
          <el-button size="small" type="primary" plain @click="goCredentials">查看台账</el-button>
        </div>
        <el-alert type="info" :closable="false" show-icon title="模板不含密码、PIN 等敏感字段，导入后由授权人员单独录入。" style="margin-top:12px" />
      </div>
      <div class="cm-card">
        <div class="cm-section-title">导入批次历史</div>
        <el-table :data="batches" size="small" border empty-text="暂无导入批次">
          <el-table-column prop="file_name" label="文件名" min-width="220" show-overflow-tooltip />
          <el-table-column prop="total_rows" label="总行数" width="90" align="right" />
          <el-table-column prop="success_rows" label="新增" width="90" align="right" />
          <el-table-column prop="skipped_rows" label="跳过重复" width="100" align="right" />
          <el-table-column prop="invalid_rows" label="错误" width="80" align="right" />
          <el-table-column label="导入人" width="110"><template #default="{ row }">{{ row.imported_by_name || '—' }}</template></el-table-column>
          <el-table-column label="时间" width="160"><template #default="{ row }">{{ formatDateTime(row.created_at) }}</template></el-table-column>
          <el-table-column label="错误明细" width="100">
            <template #default="{ row }">
              <el-button v-if="row.error_file_path" link type="primary" size="small" @click="downloadBatchErrors(row.id)">下载</el-button>
              <span v-else class="cm-muted cm-small">—</span>
            </template>
          </el-table-column>
        </el-table>
      </div>
    </template>

    <template v-if="canExport">
      <div class="cm-card">
        <div class="cm-section-title">导出</div>
        <el-alert type="info" :closable="false" show-icon
          title="导出包含凭证字段与附件文件名清单（不含附件本身）；密码/PIN 显示 [已脱敏]，账号登录名/绑定手机/绑定邮箱掩码；导出写审计。"
          style="margin-bottom:12px" />
        <div class="cm-filter-card">
          <el-form :inline="true" @submit.prevent>
            <el-form-item label="关键字"><el-input v-model="ex.keyword" placeholder="名称 / 编号 / 平台" clearable style="width:220px" /></el-form-item>
            <el-form-item label="一级分类">
              <el-select v-model="ex.category" placeholder="全部" clearable style="width:160px">
                <el-option v-for="c in CATEGORIES" :key="c.value" :label="c.short" :value="c.value" />
              </el-select>
            </el-form-item>
            <el-form-item label="显示状态">
              <el-select v-model="ex.status" placeholder="全部" clearable style="width:140px">
                <el-option v-for="(label, code) in DISPLAY_STATUS" :key="code" :label="label" :value="code" />
              </el-select>
            </el-form-item>
            <el-form-item label="归属部门">
              <DeptTreeSelect v-model="ex.deptId" :data="deptTree" placeholder="全部部门（含下级）" width="220px" />
            </el-form-item>
            <el-form-item><el-button @click="resetExportFilters">重置筛选</el-button></el-form-item>
          </el-form>
        </div>
        <div class="cm-toolbar">
          <span class="cm-muted cm-small">共 {{ exportTotal }} 条{{ exportTotal > PREVIEW_MAX ? `，仅预览前 ${PREVIEW_MAX} 条` : '' }}；预览与导出文件使用同一套脱敏结果。</span>
          <div class="cm-toolbar-right">
            <el-button type="primary" :disabled="!exportTotal || overLimit" :loading="exporting" @click="doExport">导出 Excel</el-button>
          </div>
        </div>
        <div class="cm-muted cm-small" style="margin:6px 0 10px">单次导出上限 10000 行；导出操作写入审计日志。</div>
        <el-alert v-if="overLimit" type="warning" :closable="false" show-icon
          :title="`筛选结果 ${exportTotal} 条，超过单次导出上限 10000 行，请缩小筛选范围。`" style="margin-bottom:10px" />
        <el-table :data="previewRows" size="small" border max-height="440" empty-text="没有符合条件的凭证" v-loading="previewLoading">
          <el-table-column v-for="(label, key) in previewColumns" :key="key" :prop="key" :label="label" min-width="140" show-overflow-tooltip>
            <template #default="{ row }"><span :class="{ 'cm-mask': isMasked(row[key]) }">{{ row[key] }}</span></template>
          </el-table-column>
        </el-table>
      </div>
    </template>
      </el-tab-pane>
      <el-tab-pane v-if="canCertExport" label="证照导出" name="certificate">
        <CertificateExports />
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useSessionStore } from '@/stores/session'
import { importExportApi, isMasked } from '@/api/import-export'
import { refApi } from '@/api/ref'
import { CATEGORIES, DISPLAY_STATUS } from '@/utils/constants'
import { todayLocal, formatDateTime } from '@/utils/date'
import DeptTreeSelect from '@/components/DeptTreeSelect.vue'
import PageHeader from '@/components/PageHeader.vue'
import StatCard from '@/components/StatCard.vue'
import CertificateExports from './CertificateExports.vue'

const session = useSessionStore()
const route = useRoute()
const router = useRouter()
const PREVIEW_MAX = 50
const TTL_MINUTES = 30
const canImport = computed(() => session.hasPermission('credential:import'))
const canExport = computed(() => session.hasPermission('credential:export'))
const canCertExport = computed(() => session.hasPermission('credential:export') && session.hasPermission('file:download'))
const activeTab = ref(route.query.tab === 'certificate' ? 'certificate' : 'ledger')
watch([() => route.query.tab, canCertExport], ([tab, allowed]) => {
  const next = tab === 'certificate' && allowed ? 'certificate' : 'ledger'
  if (activeTab.value !== next) activeTab.value = next
}, { immediate: true })
function onTabChange(name) {
  if (name !== 'certificate' && name !== 'ledger') return
  if ((route.query.tab || 'ledger') !== name) router.replace({ path: '/import-export', query: { tab: name } })
}
const pageSubtitle = computed(() => canImport.value && canExport.value ? '模板导入与凭证导出' : canImport.value ? '模板导入' : '凭证导出')
function goCredentials() { router.push('/credentials') }
function downloadTemplate() {
  const a = document.createElement('a')
  a.href = importExportApi.templateUrl(); a.download = 'CertiMax_凭证导入模板.xlsx'
  document.body.appendChild(a); a.click(); a.remove()
  ElMessage.success('导入模板已开始下载')
}

const fileInputRef = ref(null)
const parsing = ref(false)
const importing = ref(false)
const currentFileName = ref('')
const report = ref(null)
const imported = ref(null)
const batches = ref([])
const validatedAt = ref(0)
const nowTick = ref(Date.now())
let tickTimer = null
const stepActive = computed(() => (imported.value ? 3 : report.value ? 2 : 1))
const remainMinutes = computed(() => {
  if (!report.value) return 0
  return Math.max(0, Math.ceil((validatedAt.value + TTL_MINUTES * 60000 - nowTick.value) / 60000))
})
onMounted(() => {
  tickTimer = setInterval(() => { nowTick.value = Date.now() }, 30000)
  if (canImport.value) loadBatches()
  if (canExport.value) { loadDepartments(); loadPreview() }
})
onBeforeUnmount(() => { if (tickTimer) clearInterval(tickTimer) })

async function onFileChange(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  const ext = (file.name.split('.').pop() || '').toLowerCase()
  if (!['xlsx', 'xls'].includes(ext)) { ElMessage.error('仅支持 .xlsx / .xls 文件，请使用系统模板'); return }
  report.value = null; imported.value = null; currentFileName.value = ''
  parsing.value = true
  try {
    const result = await importExportApi.validate(file)
    report.value = result
    validatedAt.value = Date.now(); nowTick.value = Date.now()
    currentFileName.value = file.name
    ElMessage.success(`校验完成：可新增 ${result.okCount} 行，跳过重复 ${result.skipCount || 0} 行，错误 ${result.invalidCount ?? 0} 行`)
    if (result.warnings?.length) ElMessage.warning(result.warnings.slice(0, 3).join('；'))
  } catch (err) {
    ElMessage.error(err.message || '文件解析失败，请确认文件为有效的 Excel')
  } finally { parsing.value = false }
}
async function saveErrorBlob(blob, fileName) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = fileName
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
async function fetchErrorDetail(batchId, staging, fileName) {
  try {
    // 后端 404 返回 JSON 错误体；blob 模式下需解析后再提示
    let blob = await importExportApi.downloadErrorsBlob(batchId, staging)
    if (blob && blob.type && blob.type.includes('application/json')) {
      const msg = JSON.parse(await blob.text()).message || '错误明细文件不存在或已过期'
      ElMessage.error(msg); return
    }
    await saveErrorBlob(blob, fileName)
  } catch (e) {
    ElMessage.error(e.message || '错误明细文件不存在或已过期')
  }
}
function downloadErrors() {
  if (!report.value?.errorRows?.length) return
  fetchErrorDetail(report.value.batchId, true, 'CertiMax_导入错误明细.xlsx')
}
function downloadBatchErrors(id) {
  fetchErrorDetail(id, false, `CertiMax_导入错误明细_${id}.xlsx`)
}
async function confirmImport() {
  if (!report.value) return
  importing.value = true
  try {
    const r = await importExportApi.confirm(report.value.batchId)
    imported.value = { count: r.success, skipped: r.skipped, errors: r.errors, fileName: r.fileName }
    report.value = null; currentFileName.value = ''
    ElMessage.success(`已成功新增 ${r.success} 条凭证${r.skipped ? `，跳过重复 ${r.skipped} 条` : ''}`)
    loadBatches()
  } catch (e) { ElMessage.error(e.message || '导入失败') } finally { importing.value = false }
}
async function loadBatches() {
  try { batches.value = await importExportApi.batches() } catch { batches.value = [] }
}

const ex = reactive({ keyword: '', category: '', status: '', deptId: null })
const deptTree = ref([])
const previewRows = ref([])
const previewColumns = ref({})
const exportTotal = ref(0)
const previewLoading = ref(false)
const exporting = ref(false)
const overLimit = computed(() => exportTotal.value > 10000)
const exportParams = computed(() => ({
  keyword: ex.keyword.trim() || undefined,
  category: ex.category || undefined,
  status: ex.status || undefined,
  deptId: ex.deptId || undefined,
  filterDesc: filterDesc.value
}))
const filterDesc = computed(() => {
  const parts = []
  if (ex.keyword.trim()) parts.push(`关键字：${ex.keyword.trim()}`)
  if (ex.category) parts.push(`分类：${CATEGORIES.find((c) => c.value === ex.category)?.short || ex.category}`)
  if (ex.status) parts.push(`状态：${DISPLAY_STATUS[ex.status] || ex.status}`)
  if (ex.deptId) parts.push(`归属部门：${ex.deptId}`)
  return parts.length ? parts.join('；') : '当前数据范围全部'
})
async function loadDepartments() {
  try { deptTree.value = await refApi.departmentsTree() } catch { deptTree.value = [] }
}
async function loadPreview() {
  previewLoading.value = true
  try {
    const data = await importExportApi.exportPreview(exportParams.value)
    exportTotal.value = data.count || 0
    previewRows.value = data.rows || []
    previewColumns.value = previewRows.value.length
      ? Object.fromEntries(Object.keys(previewRows.value[0]).map((k) => [k, k])) : {}
  } catch { exportTotal.value = 0; previewRows.value = [] } finally { previewLoading.value = false }
}
function resetExportFilters() { Object.assign(ex, { keyword: '', category: '', status: '', deptId: null }); loadPreview() }
function doExport() {
  if (!exportTotal.value || overLimit.value) return
  const a = document.createElement('a')
  a.href = importExportApi.exportUrl(exportParams.value)
  a.download = `CertiMax_凭证导出_${todayLocal().replace(/-/g, '')}.xlsx`
  document.body.appendChild(a); a.click(); a.remove()
  exporting.value = true
  setTimeout(() => { exporting.value = false; ElMessage.success('导出已开始，操作已写入审计日志') }, 500)
}
let previewTimer = null
watch(() => ({ ...ex }), () => { if (previewTimer) clearTimeout(previewTimer); previewTimer = setTimeout(() => loadPreview(), 300) })
</script>

<style scoped>
.cm-ie-steps { margin-bottom: 4px; }
.cm-ie-block { padding: 12px 0; border-top: 1px dashed var(--cm-border); }
.cm-ie-block-title { font-weight: 600; margin-bottom: 6px; }
.cm-ie-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
.cm-ie-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin: 10px 0 4px; }
.cm-ie-sub { font-size: 13px; font-weight: 600; margin: 14px 0 8px; }
.cm-ie-confirm { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-top: 14px; }
.cm-ie-done { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-top: 12px; padding: 10px 12px; border: 1px solid #bfe3cf; background: var(--cm-success-soft); border-radius: 6px; color: #1f6b48; }
</style>
