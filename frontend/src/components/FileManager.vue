<template>
  <div>
    <div class="cm-toolbar" style="margin-bottom:8px">
      <input ref="inputRef" type="file" multiple :accept="acceptTypes" style="display:none" @change="onPick" />
      <el-button v-if="canUpload && !readonly" size="small" type="primary" plain :loading="uploading" @click="inputRef && inputRef.click()">
        {{ isTask ? '上传证据' : '上传附件' }}
      </el-button>
      <span class="cm-muted cm-small">
        仅支持 {{ allowedTypesLabel }}，单文件 ≤ {{ maxMb }}MB，每条{{ isTask ? '任务' : '凭证' }}最多 {{ maxCount }} 个；删除为软删除。
        <template v-if="configLoadError">（配置加载失败，已按默认值展示）</template>
      </span>
      <el-button v-if="configLoadError" link type="primary" size="small" @click="loadPublicConfig">重试加载配置</el-button>
    </div>
    <el-table :data="files" size="small" border :empty-text="isTask ? '暂无证据附件' : '暂无附件'" v-loading="loading">
      <el-table-column prop="file_name" label="文件名" min-width="220" show-overflow-tooltip />
      <el-table-column label="类型" width="70" align="center"><template #default="{ row }">{{ String(row.file_type || '').toUpperCase() }}</template></el-table-column>
      <el-table-column label="大小" width="100" align="right"><template #default="{ row }">{{ formatFileSize(row.file_size) }}</template></el-table-column>
      <el-table-column label="上传人" width="110"><template #default="{ row }">{{ row.uploaded_by_name || '—' }}</template></el-table-column>
      <el-table-column label="上传时间" width="150"><template #default="{ row }">{{ formatDateTime(row.created_at) }}</template></el-table-column>
      <el-table-column label="操作" width="190" fixed="right">
        <template #default="{ row }">
          <el-button v-if="canDownload" link type="primary" size="small" @click="preview(row)">预览</el-button>
          <el-button v-if="canDownload" link type="primary" size="small" @click="download(row)">下载</el-button>
          <el-button v-if="canDelete && !readonly" link type="danger" size="small" @click="remove(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
    <el-dialog v-model="previewVisible" :title="previewFile ? previewFile.file_name : '预览'" width="860px" destroy-on-close>
      <div v-if="previewFile" class="cm-preview">
        <img v-if="previewFile.file_type !== 'pdf'" :src="previewUrl(previewFile.id)" alt="附件预览" />
        <iframe v-else :src="previewUrl(previewFile.id)" title="PDF 预览"></iframe>
      </div>
      <template #footer><el-button @click="previewVisible = false">关闭</el-button></template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useSessionStore } from '@/stores/session'
import { filesApi } from '@/api/files'
import { renewalsApi } from '@/api/renewals'
import { refApi } from '@/api/ref'
import { LIMITS } from '@/utils/constants'
import { formatDateTime } from '@/utils/date'
import { formatFileSize } from '@/utils/mockFile'

const emit = defineEmits(['change'])
const props = defineProps({
  ownerType: { type: String, default: 'CREDENTIAL' },
  ownerId: { type: Number, required: true },
  title: { type: String, default: '' },
  readonly: { type: Boolean, default: false }
})
const session = useSessionStore()
const isTask = computed(() => props.ownerType === 'TASK')
const canUpload = computed(() => session.hasPermission('file:upload'))
const canDownload = computed(() => session.hasPermission('file:download'))
const canDelete = computed(() => session.hasPermission('file:delete'))
const DEFAULT_MAX_MB = 20
const DEFAULT_TYPES = ['pdf', 'jpg', 'png']
const maxMb = ref(DEFAULT_MAX_MB)
const allowedTypes = ref([...DEFAULT_TYPES])
const configLoadError = ref(false)
const allowedTypesLabel = computed(() => allowedTypes.value.map((t) => String(t).toUpperCase()).join(' / '))
const TYPE_MIME = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' }
const acceptTypes = computed(() => allowedTypes.value.map((t) => `.${t}${TYPE_MIME[t] ? ',' + TYPE_MIME[t] : ''}`).join(','))
const maxCount = LIMITS.FILES_PER_CREDENTIAL || 20

const inputRef = ref(null)
const files = ref([])
const loading = ref(false)
const uploading = ref(false)
const previewVisible = ref(false)
const previewFile = ref(null)

function previewUrl(id) { return isTask.value ? renewalsApi.previewUrl(id) : filesApi.previewUrl(id) }
function downloadUrl(id) { return isTask.value ? renewalsApi.downloadUrl(id) : filesApi.downloadUrl(id) }

async function load() {
  loading.value = true
  try { files.value = isTask.value ? await renewalsApi.files(props.ownerId) : await filesApi.list(props.ownerId) }
  catch { files.value = [] } finally { loading.value = false }
}
// 公开配置与后端上传校验同源；加载失败回退默认值并给轻量提示，不阻塞上传
async function loadPublicConfig() {
  configLoadError.value = false
  try {
    const cfg = await refApi.publicConfig()
    const mb = Number(cfg?.uploadMaxSizeMb)
    maxMb.value = Number.isInteger(mb) && mb >= 1 ? mb : DEFAULT_MAX_MB
    const types = Array.isArray(cfg?.allowedFileTypes) ? cfg.allowedFileTypes.map((t) => String(t).trim().toLowerCase()).filter(Boolean) : []
    allowedTypes.value = types.length ? types : [...DEFAULT_TYPES]
  } catch {
    maxMb.value = DEFAULT_MAX_MB
    allowedTypes.value = [...DEFAULT_TYPES]
    configLoadError.value = true
    ElMessage.warning('附件配置加载失败，已按默认上限展示，可点击重试')
  }
}
onMounted(() => { loadPublicConfig(); load() })
watch(() => props.ownerId, () => load())

async function onPick(e) {
  const list = Array.from(e.target.files || [])
  e.target.value = ''
  uploading.value = true
  for (const f of list) {
    try {
      if (isTask.value) await renewalsApi.uploadFile(props.ownerId, f)
      else await filesApi.upload(props.ownerId, f)
      ElMessage.success(`已上传：${f.name}`)
    } catch (err) { ElMessage.error(`${f.name}：${err.message || '上传失败'}`) }
  }
  uploading.value = false
  await load()
  emit('change')
}

function preview(row) { previewFile.value = row; previewVisible.value = true }
function download(row) {
  const a = document.createElement('a')
  a.href = downloadUrl(row.id)
  a.download = row.file_name
  document.body.appendChild(a); a.click(); a.remove()
}
async function remove(row) {
  try {
    await ElMessageBox.confirm(`确认删除${isTask.value ? '证据' : '附件'}“${row.file_name}”？删除为软删除，保留审计记录。`, '删除确认', { type: 'warning' })
    if (isTask.value) await renewalsApi.removeFile(row.id)
    else await filesApi.remove(row.id)
    ElMessage.success('已删除（软删除）')
    await load()
    emit('change')
  } catch {}
}
</script>

<style scoped>
.cm-preview { height: 620px; display: flex; align-items: center; justify-content: center; background: #f5f7fa; border-radius: 6px; overflow: auto; }
.cm-preview img { max-width: 100%; max-height: 100%; }
.cm-preview iframe { width: 100%; height: 100%; border: none; }
</style>
