<template>
  <div class="cm-export-editor">
    <div class="cm-toolbar" style="margin-bottom: 10px">
      <el-button size="small" @click="goBack">← 返回项目列表</el-button>
      <span style="font-weight: 600">{{ isEdit ? '编辑导出项目' : '新建导出项目' }}</span>
      <el-tag v-if="projectId" size="small" effect="plain">草稿 #{{ projectId }}</el-tag>
      <div class="cm-toolbar-right">
        <span class="cm-muted cm-small">{{ dirty ? '有未保存更改' : (projectId ? '已保存' : '未保存草稿') }}</span>
      </div>
    </div>

    <div class="cm-export-workbench">
      <!-- 左栏：配置区 -->
      <div class="cm-export-left">
        <div class="cm-card" style="margin-bottom: 12px">
          <div class="cm-section-title">① 项目基本信息</div>
          <el-form label-width="92px" size="small">
            <el-form-item label="项目名称" required><el-input v-model="form.name" maxlength="100" placeholder="如：2026 投标资质证照包" @input="markDirty" /></el-form-item>
            <el-form-item label="项目用途" required><el-input v-model="form.purpose" maxlength="500" placeholder="如：XX 项目投标专用" @input="markDirty" /></el-form-item>
          </el-form>
        </div>

        <div class="cm-card" style="margin-bottom: 12px">
          <div class="cm-section-title">② 水印配置</div>
          <div class="cm-wm-grid">
            <div class="cm-wm-row cm-wm-row-full">
              <div class="cm-wm-label">启用水印</div>
              <el-switch v-model="form.watermarkConfig.enabled" active-text="加水印" inactive-text="不加水印" @change="markDirty" />
            </div>
            <div class="cm-wm-row cm-wm-row-full">
              <div class="cm-wm-label">水印内容</div>
              <div class="cm-wm-checks">
                <el-checkbox v-model="form.watermarkConfig.appendProjectName" :disabled="!form.watermarkConfig.enabled" @change="markDirty">项目名称</el-checkbox>
                <el-checkbox v-model="form.watermarkConfig.appendPurpose" :disabled="!form.watermarkConfig.enabled" @change="markDirty">项目用途</el-checkbox>
                <el-checkbox v-model="form.watermarkConfig.appendDate" :disabled="!form.watermarkConfig.enabled" @change="markDirty">日期</el-checkbox>
                <el-checkbox v-model="form.watermarkConfig.appendOperator" :disabled="!form.watermarkConfig.enabled" @change="markDirty">操作人</el-checkbox>
              </div>
            </div>
            <div class="cm-wm-row">
              <div class="cm-wm-label">水印字号</div>
              <el-slider v-model="form.watermarkConfig.fontSize" :min="12" :max="36" :step="1" :disabled="!form.watermarkConfig.enabled" @input="markDirty" />
              <span class="cm-wm-val">{{ form.watermarkConfig.fontSize }}px</span>
            </div>
            <div class="cm-wm-row">
              <div class="cm-wm-label">整体缩放</div>
              <el-slider v-model="form.watermarkConfig.scale" :min="0.5" :max="2" :step="0.05" :format-tooltip="(v) => `${Math.round(v * 100)}%`" :disabled="!form.watermarkConfig.enabled" @input="markDirty" />
              <span class="cm-wm-val">{{ Math.round(form.watermarkConfig.scale * 100) }}%</span>
            </div>
            <div class="cm-wm-row">
              <div class="cm-wm-label">透明度</div>
              <el-slider v-model="form.watermarkConfig.alpha" :min="0.10" :max="0.50" :step="0.01" :format-tooltip="(v) => `${Math.round(v * 100)}%`" :disabled="!form.watermarkConfig.enabled" @input="markDirty" />
              <span class="cm-wm-val">{{ Math.round(form.watermarkConfig.alpha * 100) }}%</span>
            </div>
            <div class="cm-wm-row">
              <div class="cm-wm-label">倾斜角度</div>
              <el-slider v-model="form.watermarkConfig.angle" :min="-90" :max="90" :step="5" :disabled="!form.watermarkConfig.enabled" @input="markDirty" />
              <span class="cm-wm-val">{{ form.watermarkConfig.angle }}°</span>
            </div>
            <div class="cm-wm-row">
              <div class="cm-wm-label">平铺密度</div>
              <el-slider v-model="form.watermarkConfig.spacing" :min="200" :max="320" :step="10" :disabled="!form.watermarkConfig.enabled" @input="markDirty" />
              <span class="cm-wm-val">{{ form.watermarkConfig.spacing }}px</span>
            </div>
            <div class="cm-wm-row">
              <div class="cm-wm-label">水印颜色</div>
              <el-color-picker v-model="form.watermarkConfig.color" size="small"
                :predefine="['#475569', '#94a3b8', '#dc2626', '#2563eb', '#ffffff', '#000000']"
                :disabled="!form.watermarkConfig.enabled" @change="markDirty" />
            </div>
            <div class="cm-wm-row cm-wm-row-full">
              <div class="cm-wm-label">过期标注</div>
              <el-switch v-model="form.watermarkConfig.appendExpired" active-text="自动追加【已过期】"
                :disabled="!form.watermarkConfig.enabled" @change="markDirty" />
            </div>
          </div>
        </div>

        <div class="cm-card">
          <div class="cm-section-title">
            ③ 证照选择
            <el-button link type="primary" size="small" class="cm-filter-toggle" @click="filterOpen = !filterOpen">
              {{ filterOpen ? '收起筛选' : '展开筛选' }}
            </el-button>
          </div>
          <div v-show="filterOpen" class="cm-export-filters">
            <el-select v-model="candFilter.category" clearable placeholder="分类" size="small" style="width: 130px" @change="loadCandidates">
              <el-option v-for="c in CATEGORIES.filter((x) => ['QUALIFICATION', 'PERSONAL'].includes(x.value))" :key="c.value" :value="c.value" :label="c.label" />
            </el-select>
            <DeptTreeSelect v-model="candFilter.deptId" :data="depts" width="180px" placeholder="归属部门（含下级）" @change="loadCandidates" />
            <el-select v-model="candFilter.personId" clearable filterable placeholder="人员" size="small" style="width: 140px" @change="loadCandidates">
              <el-option v-for="u in users" :key="u.id" :value="u.id" :label="u.name" />
            </el-select>
            <el-input v-model="candFilter.keyword" clearable placeholder="凭证名称 / 持证人 / 编号" size="small" style="width: 190px" @keyup.enter="loadCandidates" @clear="loadCandidates" />
            <el-button size="small" @click="loadCandidates">查询</el-button>
          </div>

          <el-table :data="flatCandidates" size="small" border max-height="300" v-loading="candLoading" empty-text="暂无符合条件的证照附件">
            <el-table-column width="40" align="center">
              <template #default="{ row }">
                <el-checkbox :model-value="isSelected(row)" :disabled="row.noAttachment" @change="(v) => onSelect(row, v)" />
              </template>
            </el-table-column>
            <el-table-column label="证照名称" min-width="170" show-overflow-tooltip>
              <template #default="{ row }">
                <span :class="{ 'cm-cell-expired': row.expired }">{{ row.name }}</span>
                <div class="cm-muted cm-small">{{ row.category === 'PERSONAL' ? `${row.personGroupName}_${row.personUniqueId}` : row.ownerName }}</div>
              </template>
            </el-table-column>
            <el-table-column label="状态 / 到期日" width="125">
              <template #default="{ row }">
                <el-tag v-if="row.expired" size="small" type="danger">已过期</el-tag>
                <el-tag v-else-if="row.expiring" size="small" type="warning">即将到期</el-tag>
                <el-tag v-else size="small" type="success">{{ row.isLongTerm ? '长期有效' : '正常' }}</el-tag>
                <div class="cm-muted cm-small">{{ row.expiryDate || '—' }}</div>
              </template>
            </el-table-column>
            <el-table-column label="附件" min-width="160" show-overflow-tooltip>
              <template #default="{ row }">
                <span v-if="row.noAttachment" class="cm-danger-text cm-small">无附件，请先上传</span>
                <span v-else>{{ row.fileName }} <span class="cm-muted cm-small">({{ row.fileType?.toUpperCase() }})</span></span>
              </template>
            </el-table-column>
          </el-table>

          <div class="cm-ie-sub">已选清单（{{ form.items.length }}）</div>
          <el-table :data="form.items" size="small" border max-height="240" empty-text="请从上方勾选证照附件">
            <el-table-column type="index" width="46" align="center" />
            <el-table-column label="证照 / 附件" min-width="190" show-overflow-tooltip>
              <template #default="{ row }">
                <div>{{ row.credentialName }}</div>
                <div class="cm-muted cm-small">{{ row.fileName }}{{ row.expired ? ' · 【已过期】' : '' }}</div>
              </template>
            </el-table-column>
            <el-table-column label="预览" width="70" align="center">
              <template #default="{ row }">
                <el-button link type="primary" size="small" @click="selectPreview(row)">预览</el-button>
              </template>
            </el-table-column>
            <el-table-column label="排序 / 移除" width="140" align="center">
              <template #default="{ row, $index }">
                <el-button link size="small" :disabled="$index === 0" @click="moveItem($index, -1)">上移</el-button>
                <el-button link size="small" :disabled="$index === form.items.length - 1" @click="moveItem($index, 1)">下移</el-button>
                <el-button link type="danger" size="small" @click="removeItem($index)">移除</el-button>
              </template>
            </el-table-column>
          </el-table>
        </div>
      </div>

      <!-- 右栏：粘性同源预览区 -->
      <div class="cm-export-right">
        <div class="cm-card cm-export-preview">
          <div class="cm-section-title">水印预览</div>
          <div v-if="previewItem" class="cm-preview-head">
            <el-select v-model="previewItemKey" size="small" placeholder="切换预览附件" style="width: 100%" @change="onPreviewItemChange">
              <el-option v-for="(it, i) in form.items" :key="`${it.credentialId}:${it.fileId}`" :value="`${it.credentialId}:${it.fileId}`"
                :label="`${it.credentialName} · ${it.fileName}`" />
            </el-select>
            <div v-if="previewItem.fileType === 'pdf'" class="cm-preview-pager">
              <el-button size="small" :disabled="previewPage <= 1" @click="changePage(previewPage - 1)">上一页</el-button>
              <span>第 {{ previewPage }} / {{ previewTotalPages }} 页</span>
              <el-button size="small" :disabled="previewPage >= previewTotalPages" @click="changePage(previewPage + 1)">下一页</el-button>
            </div>
          </div>
          <div v-loading="previewLoading" class="cm-preview-body">
            <img v-if="previewUrl" :src="previewUrl" alt="水印预览" />
            <div v-else-if="previewError" class="cm-danger-text cm-small" style="text-align: center; padding: 20px">{{ previewError }}</div>
            <div v-else class="cm-muted cm-small" style="text-align: center">勾选证照附件后显示水印预览</div>
          </div>
          <div class="cm-muted cm-small cm-preview-desc">
            预览与正式成品由后端同一渲染函数生成；图片输出带水印 PNG，PDF 逐页栅格化合成多页纯图 PDF。纯图水印提高篡改成本，但不替代加密签名，不作为具备法律抗抵赖能力的证明。
          </div>
        </div>
      </div>

      <!-- 左下角操作栏与告警：与左列同属左侧区域，使右侧预览列可延伸至视口底部 -->
      <div class="cm-export-bottom">
        <div class="cm-card cm-export-actions">
          <el-button @click="goBack">取消</el-button>
          <el-button :loading="saving" @click="saveDraft">保存草稿</el-button>
          <el-button type="primary" :loading="generating" @click="generate">生成并打包</el-button>
          <span v-if="result" class="cm-muted cm-small" style="margin-left: 12px">
            已生成 {{ result.outputName }}（{{ result.itemCount }} 项） ·
            <el-button link type="primary" size="small" @click="doDownload">下载</el-button>
          </span>
        </div>
        <el-alert v-if="lastWarnings.length" type="warning" :closable="false" show-icon style="margin-top: 10px"
          :title="`告警明细：${lastWarnings.map((w) => w.message || w.type).join('；')}`" />
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter, onBeforeRouteLeave } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { certificateExportsApi } from '@/api/certificate-exports'
import { refApi } from '@/api/ref'
import { CATEGORIES } from '@/utils/constants'
import { daysLeft } from '@/utils/date'
import DeptTreeSelect from '@/components/DeptTreeSelect.vue'

const DEFAULT_WATERMARK = {
  enabled: true, text: '', color: '#475569', fontSize: 18, scale: 1,
  alpha: 0.25, angle: -30, spacing: 240,
  appendExpired: true, appendProjectName: true, appendPurpose: true, appendDate: false, appendOperator: false
}

const route = useRoute()
const router = useRouter()
const projectId = computed(() => (route.params.id && route.params.id !== 'new') ? Number(route.params.id) : null)
const isEdit = computed(() => !!projectId.value)
const dirty = ref(false)
const filterOpen = ref(true)
const saving = ref(false)
const generating = ref(false)
const result = ref(null)
const lastWarnings = ref([])

const form = reactive({
  name: '', purpose: '',
  watermarkConfig: { ...DEFAULT_WATERMARK },
  expiredConfirmedIds: [],
  items: []
})
const candidates = ref([])
const candLoading = ref(false)
const candFilter = reactive({ category: '', deptId: null, personId: null, keyword: '' })
const users = ref([])
const depts = ref([])
const flatCandidates = computed(() => candidates.value.flatMap((c) =>
  (c.attachments?.length ? c.attachments : [null]).map((f) => ({
    ...c,
    fileId: f?.id || null, fileName: f?.file_name || '', fileType: f?.file_type || '', fileSize: f?.file_size || 0
  }))
))
const isSelected = (row) => form.items.some((it) => it.credentialId === row.id && it.fileId === row.fileId)

function markDirty() { dirty.value = true }
function applyProject(data) {
  form.name = data.name || ''
  form.purpose = data.purpose || ''
  form.watermarkConfig = { ...DEFAULT_WATERMARK, ...(data.watermarkConfig || {}) }
  form.expiredConfirmedIds = Array.isArray(data.expiredConfirmedIds) ? [...data.expiredConfirmedIds] : []
  form.items = (data.items || []).map((it) => ({
    itemId: it.id, saved: true,
    credentialId: it.credential_id, fileId: it.file_id,
    credentialName: it.credential_name, fileName: it.file_name, fileType: it.file_type,
    category: it.category, subcategory: it.subcategory,
    personGroupName: it.person_group_name, personUniqueId: it.person_unique_id,
    expired: !it.is_long_term && !!it.expiry_date && (daysLeft(it.expiry_date) ?? 0) < 0,
    expiryDate: it.expiry_date
  }))
  result.value = data.status === 'COMPLETED' && data.outputExists ? data : null
  lastWarnings.value = data.warnings || []
  dirty.value = false
  if (form.items.length) selectPreview(form.items[0])
}

async function loadMeta() {
  try {
    const [us, ds] = await Promise.all([refApi.users(), refApi.departmentsTree()])
    users.value = us || []
    depts.value = ds || []
  } catch { users.value = []; depts.value = [] }
}
async function loadCandidates() {
  candLoading.value = true
  try {
    const params = {}
    if (candFilter.category) params.category = candFilter.category
    if (candFilter.deptId) params.deptId = candFilter.deptId
    if (candFilter.personId) params.personId = candFilter.personId
    if (candFilter.keyword) params.keyword = candFilter.keyword
    const data = await certificateExportsApi.candidates(params)
    candidates.value = data.items || []
  } catch { candidates.value = [] } finally { candLoading.value = false }
}

async function onSelect(row, checked) {
  if (!row.fileId || row.noAttachment) return
  if (checked) {
    if (row.expired && !form.expiredConfirmedIds.includes(row.id)) {
      try {
        await ElMessageBox.confirm(`「${row.name || row.credentialName || row.id}」已过期（到期日 ${row.expiryDate || '—'}）。继续勾选将在导出件水印与清单中标注【已过期】，是否确认？`, '过期证照确认', { type: 'warning', confirmButtonText: '已知悉并勾选', cancelButtonText: '取消' })
        form.expiredConfirmedIds = [...form.expiredConfirmedIds, row.id]
      } catch { return }
    }
    if (!form.items.some((it) => it.credentialId === row.id && it.fileId === row.fileId)) {
      form.items.push({
        credentialId: row.id, fileId: row.fileId, credentialName: row.name || row.credentialName,
        fileName: row.fileName, fileType: row.fileType, category: row.category,
        subcategory: row.subcategory, personGroupName: row.personGroupName,
        personUniqueId: row.personUniqueId, expired: !!row.expired, expiryDate: row.expiryDate
      })
    }
  } else {
    const idx = form.items.findIndex((it) => it.credentialId === row.id && it.fileId === row.fileId)
    if (idx >= 0) form.items.splice(idx, 1)
  }
  markDirty()
  if (!previewItemKey.value && form.items.length) selectPreview(form.items[0])
  else if (previewItemKey.value && !form.items.some((it) => `${it.credentialId}:${it.fileId}` === previewItemKey.value)) {
    if (form.items.length) selectPreview(form.items[0])
    else clearPreview()
  }
}
function moveItem(idx, delta) {
  const target = idx + delta
  if (target < 0 || target >= form.items.length) return
  const [it] = form.items.splice(idx, 1)
  form.items.splice(target, 0, it)
  markDirty()
}
function removeItem(idx) {
  form.items.splice(idx, 1)
  markDirty()
  if (!form.items.length) clearPreview()
  else if (!form.items.some((it) => `${it.credentialId}:${it.fileId}` === previewItemKey.value)) selectPreview(form.items[0])
}

// ---------- 同源预览 ----------
const previewItemKey = ref('')
const previewItem = computed(() => form.items.find((it) => `${it.credentialId}:${it.fileId}` === previewItemKey.value) || null)
const previewPage = ref(1)
const previewTotalPages = ref(1)
const previewUrl = ref('')
const previewLoading = ref(false)
const previewError = ref('')
let previewTimer = null
let previewSeq = 0
let currentObjectUrl = ''

function clearPreview() {
  previewSeq++
  previewItemKey.value = ''
  previewPage.value = 1
  previewTotalPages.value = 1
  previewError.value = ''
  if (currentObjectUrl) URL.revokeObjectURL(currentObjectUrl)
  currentObjectUrl = ''
  previewUrl.value = ''
}
function selectPreview(item) {
  previewItemKey.value = `${item.credentialId}:${item.fileId}`
  previewPage.value = 1
  previewTotalPages.value = 1
  previewError.value = ''
  schedulePreview()
}
function onPreviewItemChange() { previewPage.value = 1; previewError.value = ''; schedulePreview() }
function changePage(p) {
  if (p < 1 || p > previewTotalPages.value) return
  previewPage.value = p
  previewError.value = ''
  schedulePreview()
}
function schedulePreview() {
  if (previewTimer) clearTimeout(previewTimer)
  previewTimer = setTimeout(() => { refreshPreview() }, 250)
}
async function refreshPreview() {
  const item = previewItem.value
  if (!item) return
  const seq = ++previewSeq
  previewLoading.value = true
  try {
    // 统一按「当前附件 + 当前页 + 当前表单水印配置」请求同源单页预览，不整份渲染 PDF、不落盘
    const preview = await certificateExportsApi.previewTemporary({
      fileId: item.fileId, watermarkConfig: form.watermarkConfig,
      projectName: form.name, purpose: form.purpose,
      page: previewPage.value
    })
    if (seq !== previewSeq) return
    if (currentObjectUrl) URL.revokeObjectURL(currentObjectUrl)
    currentObjectUrl = URL.createObjectURL(preview.blob)
    previewUrl.value = currentObjectUrl
    previewError.value = ''
    previewTotalPages.value = Math.max(previewPage.value, preview.numPages || 1)
  } catch (e) {
    if (seq !== previewSeq) return
    if (currentObjectUrl) URL.revokeObjectURL(currentObjectUrl)
    currentObjectUrl = ''
    previewUrl.value = ''
    previewError.value = e.message || '水印预览失败'
    ElMessage.error(e.message || '水印预览失败')
  } finally {
    if (seq === previewSeq) previewLoading.value = false
  }
}
watch(() => ({ ...form.watermarkConfig }), () => { if (previewItem.value) schedulePreview() }, { deep: true })
watch(() => [form.name, form.purpose], () => { if (previewItem.value) schedulePreview() })

// ---------- 草稿与生成 ----------
async function saveDraft({ navigate = true } = {}) {
  saving.value = true
  try {
    const payload = {
      name: form.name.trim(), purpose: form.purpose.trim(),
      watermarkConfig: form.watermarkConfig, expiredConfirmedIds: form.expiredConfirmedIds,
      items: form.items.map((it, idx) => ({ credentialId: it.credentialId, fileId: it.fileId, sortOrder: idx }))
    }
    const data = projectId.value
      ? await certificateExportsApi.saveDraft(projectId.value, payload)
      : await certificateExportsApi.create(payload)
    dirty.value = false
    if (!projectId.value) {
      if (navigate) await router.replace(`/import-export/certificate-exports/${data.id}/edit`)
    } else {
      applyProject(data)
    }
    ElMessage.success('草稿已保存')
    return data.id
  } catch (e) { ElMessage.error(e.message || '保存草稿失败'); return null } finally { saving.value = false }
}

async function ensureSaved() {
  if (dirty.value || !projectId.value) {
    // 生成流程中先不跳转，避免 router-view 按 path 重建导致生成结果丢失
    const id = await saveDraft({ navigate: false })
    if (!id) throw new Error('草稿保存失败，请重试')
    return id
  }
  return projectId.value
}

async function generate() {
  if (!form.name.trim()) { ElMessage.warning('请填写项目名称'); return }
  if (!form.purpose.trim()) { ElMessage.warning('请填写项目用途'); return }
  if (!form.items.length) { ElMessage.warning('请至少勾选一个证照附件'); return }
  if (form.items.some((it) => it.expired && !form.expiredConfirmedIds.includes(it.credentialId))) {
    ElMessage.warning('已选凭证包含尚未确认的已过期证照，请先逐张确认标注'); return
  }
  if (projectId.value && result.value && dirty.value) {
    ElMessage.warning('当前项目已生成，修改配置请新建导出项目'); return
  }
  generating.value = true
  let savedId = null
  try {
    savedId = await ensureSaved()
    const data = await certificateExportsApi.generate(savedId)
    dirty.value = false
    result.value = data
    lastWarnings.value = data.warnings || []
    ElMessage.success(`导出包已生成：${data.outputName || ''}`)
  } catch (e) { ElMessage.error(e.message || '生成失败') } finally {
    generating.value = false
    if (!projectId.value && savedId) await router.replace(`/import-export/certificate-exports/${savedId}/edit`)
  }
}

function doDownload() {
  if (!projectId.value) return
  const a = document.createElement('a')
  a.href = certificateExportsApi.downloadUrl(projectId.value)
  a.download = result.value?.outputName || `export-${projectId.value}.zip`
  document.body.appendChild(a); a.click(); a.remove()
}

function goBack() { router.push('/import-export?tab=certificate') }
onBeforeRouteLeave(async () => {
  if (!dirty.value) return true
  try {
    await ElMessageBox.confirm('当前有未保存的更改，确认离开？', '未保存提醒', { type: 'warning', confirmButtonText: '离开', cancelButtonText: '留在页面' })
    return true
  } catch { return false }
})
onMounted(async () => {
  await loadMeta()
  await loadCandidates()
  if (projectId.value) {
    try { applyProject(await certificateExportsApi.get(projectId.value)) }
    catch (e) { ElMessage.error(e.message || '项目加载失败') }
  }
})
onBeforeUnmount(() => {
  if (previewTimer) clearTimeout(previewTimer)
  if (currentObjectUrl) URL.revokeObjectURL(currentObjectUrl)
})
</script>

<style scoped>
.cm-export-workbench { display: grid; grid-template-columns: minmax(0, 1.45fr) minmax(320px, 1fr); grid-template-rows: auto auto; grid-template-areas: "left right" "bottom right"; gap: 12px; align-items: start; }
.cm-export-left { grid-area: left; min-width: 0; }
.cm-export-bottom { grid-area: bottom; min-width: 0; }
/* 右侧预览卡片随视口延伸，底部留约 23px；sticky 顶部 34px 与初始位置一致，滚动不跳动 */
.cm-export-right { grid-area: right; position: sticky; top: 34px; min-width: 0; }
.cm-export-preview { box-sizing: border-box; display: flex; flex-direction: column; height: calc(100vh - 130px); min-height: 420px; overflow: hidden; }
.cm-export-preview .cm-section-title, .cm-preview-head, .cm-preview-desc { flex: 0 0 auto; }
.cm-export-preview .cm-preview-body { flex: 1 1 auto; min-height: 0; overflow: auto; display: flex; align-items: center; justify-content: center; background: #f4f6fa; border-radius: 6px; padding: 8px; }
.cm-export-preview img { max-width: 100%; max-height: 100%; object-fit: contain; box-shadow: 0 4px 16px rgba(15, 29, 54, 0.12); }
.cm-preview-head { display: flex; flex-direction: column; gap: 6px; margin-bottom: 8px; }
.cm-preview-pager { display: flex; align-items: center; justify-content: space-between; font-size: 12px; color: var(--cm-text-secondary); }
.cm-preview-desc { margin-top: 10px; line-height: 1.6; }
.cm-export-filters { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
.cm-export-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.cm-filter-toggle { float: right; }
.cm-wm-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 16px; row-gap: 8px; align-items: center; }
.cm-wm-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.cm-wm-row-full { grid-column: 1 / -1; }
.cm-wm-label { flex: 0 0 62px; font-size: 12px; color: var(--cm-text-secondary); }
.cm-wm-row .el-slider { flex: 1 1 auto; min-width: 80px; }
.cm-wm-val { flex: 0 0 40px; text-align: right; font-size: 12px; color: var(--cm-text-secondary); }
.cm-wm-checks { display: flex; flex-wrap: wrap; gap: 4px 16px; }
@media (max-width: 1450px) {
  .cm-export-workbench { grid-template-columns: 1fr; grid-template-rows: auto; grid-template-areas: "left" "right" "bottom"; }
  .cm-export-right { position: static; }
  .cm-export-bottom { margin-top: 12px; }
}
@media (max-width: 760px) {
  .cm-wm-grid { grid-template-columns: 1fr; }
}
</style>
