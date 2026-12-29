<template>
  <div>
    <div class="cm-toolbar" style="margin-bottom: 10px">
      <span class="cm-muted cm-small">面向投标/对外提供的证照水印打包导出 · 仅创建者本人与系统管理员可见 · 输出包保留 30 天</span>
      <div class="cm-toolbar-right">
        <el-button size="small" @click="loadData">刷新</el-button>
        <el-button size="small" type="primary" @click="goNew">新建导出项目</el-button>
      </div>
    </div>
    <el-alert type="info" :closable="false" show-icon style="margin-bottom: 10px"
      title="仅支持资质证照与员工个人证书；图片输出带水印 PNG，PDF 逐页栅格化为多页纯图 PDF；纯图水印提高篡改成本但不替代加密签名。" />
    <el-table :data="rows" size="small" border v-loading="loading" empty-text="暂无导出项目，点击右上角「新建导出项目」">
      <el-table-column prop="name" label="项目名称 / 用途" min-width="200" show-overflow-tooltip>
        <template #default="{ row }">
          <div>{{ row.name || '未命名草稿' }}</div>
          <div class="cm-muted cm-small">{{ row.purpose || '—' }}</div>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="130">
        <template #default="{ row }">
          <el-tag v-if="row.needsRegenerate" size="small" type="warning">需重新生成</el-tag>
          <el-tag v-else size="small" :type="STATUS_TYPE[row.status] || 'info'">{{ STATUS_LABEL[row.status] || row.status }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="证照 / 附件" width="110" align="center">
        <template #default="{ row }">{{ row.itemCount }} / {{ row.itemCount }}</template>
      </el-table-column>
      <el-table-column label="水印摘要" min-width="180" show-overflow-tooltip>
        <template #default="{ row }">
          <div>{{ row.watermarkConfig?.enabled === false ? '无水印' : (row.watermarkConfig?.text || (autoAppendLabels(row.watermarkConfig) ? '项目信息水印' : '—')) }}</div>
          <div v-if="row.watermarkConfig?.enabled !== false" class="cm-muted cm-small">
            透明度 {{ row.watermarkConfig?.alpha }} · {{ row.watermarkConfig?.angle }}° · {{ row.watermarkConfig?.fontSize }}px · {{ Math.round((row.watermarkConfig?.scale || 1) * 100) }}%<span v-if="autoAppendLabels(row.watermarkConfig)"> · 内容：{{ autoAppendLabels(row.watermarkConfig) }}</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="告警" min-width="160">
        <template #default="{ row }">
          <span v-if="!row.warnings?.length" class="cm-muted">—</span>
          <el-tag v-for="(w, i) in row.warnings" :key="i" size="small" type="warning" effect="plain" style="margin: 2px 4px 2px 0">
            {{ w.type === 'EXPIRED' ? `过期 ${w.count}` : w.type === 'ITEM_FAILED' ? `失败 ${w.fileName}` : w.message }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="生成 / 过期时间" width="160">
        <template #default="{ row }">
          <div>{{ row.generatedAt ? formatDateTime(row.generatedAt) : '—' }}</div>
          <div class="cm-muted cm-small">{{ row.expiresAt ? formatDateTime(row.expiresAt) : '—' }}</div>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="220" fixed="right">
        <template #default="{ row }">
          <el-button v-if="row.status === 'DRAFT' || row.status === 'FAILED'" link type="primary" size="small" @click="goEdit(row)">编辑</el-button>
          <el-button v-if="row.status === 'DRAFT' || row.status === 'FAILED'" link type="primary" size="small" :loading="busyId === row.id" @click="doGenerate(row)">生成</el-button>
          <el-button v-if="row.needsRegenerate" link type="warning" size="small" :loading="busyId === row.id" @click="doRegenerate(row)">重新生成</el-button>
          <el-button v-if="row.status === 'COMPLETED' && row.outputExists" link type="primary" size="small" @click="download(row)">下载</el-button>
          <el-button link type="danger" size="small" @click="remove(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { certificateExportsApi } from '@/api/certificate-exports'
import { formatDateTime } from '@/utils/date'

const router = useRouter()
const rows = ref([])
const loading = ref(false)
const busyId = ref(null)
const STATUS_LABEL = { DRAFT: '草稿', GENERATING: '生成中', COMPLETED: '已完成', FAILED: '生成失败' }
const STATUS_TYPE = { DRAFT: 'info', GENERATING: 'primary', COMPLETED: 'success', FAILED: 'danger' }
const AUTO_LABELS = [['appendProjectName', '项目名'], ['appendPurpose', '用途'], ['appendDate', '日期'], ['appendOperator', '操作人']]
function autoAppendLabels(wm) {
  return AUTO_LABELS.filter(([k]) => wm?.[k]).map(([, label]) => label).join('/')
}

async function loadData() {
  loading.value = true
  try { rows.value = (await certificateExportsApi.list())?.items || [] }
  catch { rows.value = [] }
  finally { loading.value = false }
}
function goNew() { router.push('/import-export/certificate-exports/new') }
function goEdit(row) { router.push(`/import-export/certificate-exports/${row.id}/edit`) }
async function doGenerate(row) {
  busyId.value = row.id
  try {
    const r = await certificateExportsApi.generate(row.id)
    ElMessage.success(`已生成导出包：${r.outputName || ''}`)
    await loadData()
  } catch (e) { ElMessage.error(e.message || '生成失败') } finally { busyId.value = null }
}
async function doRegenerate(row) {
  busyId.value = row.id
  try {
    await certificateExportsApi.regenerate(row.id)
    ElMessage.success('已重新生成导出包')
    await loadData()
  } catch (e) { ElMessage.error(e.message || '重新生成失败') } finally { busyId.value = null }
}
function download(row) {
  const a = document.createElement('a')
  a.href = certificateExportsApi.downloadUrl(row.id)
  a.download = row.outputName || `export-${row.id}.zip`
  document.body.appendChild(a); a.click(); a.remove()
}
async function remove(row) {
  try {
    await ElMessageBox.confirm(`确认删除导出项目「${row.name || '未命名草稿'}」及其输出包？此操作不可恢复，审计仍保留。`, '删除导出项目', { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' })
    await certificateExportsApi.remove(row.id)
    ElMessage.success('已删除导出项目和输出包')
    await loadData()
  } catch (e) { if (e !== 'cancel' && e !== 'close') ElMessage.error(e.message || '删除失败') }
}
onMounted(loadData)
</script>
