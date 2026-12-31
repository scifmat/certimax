<template>
  <div class="cm-secret">
    <div class="cm-secret-label">{{ label }}</div>
    <div class="cm-secret-value">
      <template v-if="!hasValue"><span class="cm-muted">未录入</span></template>
      <template v-else-if="plain">
        <span class="cm-mono cm-secret-plain">{{ plain }}</span>
        <span class="cm-muted cm-small">{{ remain }} 秒后自动隐藏</span>
      </template>
      <template v-else>
        <span class="cm-mask">••••••••</span>
        <el-tag v-if="!canView" size="small" type="info" effect="plain">未获查看授权</el-tag>
      </template>
    </div>
    <div class="cm-secret-actions">
      <el-button v-if="hasValue && canView" size="small" @click="openConfirm">查看</el-button>
      <el-button v-if="canManage" size="small" type="primary" plain @click="openEdit">{{ hasValue ? '更新' : '录入' }}</el-button>
      <el-button v-if="hasValue && canManage" size="small" type="danger" plain @click="remove">删除</el-button>
    </div>

    <el-dialog v-model="confirmVisible" title="查看敏感信息" width="460px" append-to-body>
      <el-alert type="warning" :closable="false" show-icon style="margin-bottom: 14px"
        title="查看操作会写入审计日志（操作人、时间、凭证、敏感信息类型、IP），不会记录明文。" />
      <el-form label-width="110px" @keyup.enter="confirmView">
        <el-form-item label="本人登录密码">
          <el-input v-model="password" type="password" show-password autocomplete="off" placeholder="请再次输入本人登录密码" />
        </el-form-item>
      </el-form>
      <div class="cm-muted cm-small">明文显示 30 秒后自动恢复掩码；切换页面、刷新或退出登录会立即恢复掩码。明文不提供复制入口。</div>
      <template #footer>
        <el-button @click="confirmVisible = false">取消</el-button>
        <el-button type="primary" :loading="viewing" @click="confirmView">确认查看</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="editVisible" :title="hasValue ? '更新敏感信息' : '录入敏感信息'" width="460px" append-to-body>
      <el-form label-width="90px" @keyup.enter="save">
        <el-form-item label="敏感值">
          <el-input v-model="editValue" type="password" show-password autocomplete="off" placeholder="请输入（加密存储，不记录明文）" />
        </el-form-item>
      </el-form>
      <div class="cm-muted cm-small">敏感值加密存储（AES-256-GCM），不会出现在列表、导出、运行日志与变更历史中。</div>
      <template #footer>
        <el-button @click="editVisible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="save">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useSessionStore } from '@/stores/session'
import { vaultApi } from '@/api/vault'
import { SECRET_TYPES } from '@/utils/constants'

const props = defineProps({ credentialId: { type: Number, required: true }, secretType: { type: String, required: true } })
const emit = defineEmits(['change'])
const session = useSessionStore()
const label = computed(() => SECRET_TYPES[props.secretType] || props.secretType)
const canManage = computed(() => session.hasPermission('secret:manage'))
const canView = computed(() => !!session.user?.canViewSecret)

const hasValue = ref(false)
const plain = ref('')
const remain = ref(0)
let timer = null

const confirmVisible = ref(false)
const password = ref('')
const viewing = ref(false)
const editVisible = ref(false)
const editValue = ref('')
const saving = ref(false)

function hide() {
  plain.value = ''
  remain.value = 0
  if (timer) { clearInterval(timer); timer = null }
}
function startCountdown() {
  remain.value = 30
  if (timer) clearInterval(timer)
  timer = setInterval(() => { remain.value -= 1; if (remain.value <= 0) hide() }, 1000)
}

async function loadMeta() {
  try {
    const list = await vaultApi.list(props.credentialId)
    hasValue.value = list.some((s) => s.secret_type === props.secretType)
  } catch { hasValue.value = false }
}
onMounted(loadMeta)
watch(() => props.credentialId, () => { hide(); loadMeta() })
onBeforeUnmount(hide)
function onVisibility() { if (document.hidden) hide() }
onMounted(() => document.addEventListener('visibilitychange', onVisibility))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisibility))

function openConfirm() { password.value = ''; confirmVisible.value = true }
async function confirmView() {
  if (!password.value) { ElMessage.warning('请输入本人登录密码'); return }
  viewing.value = true
  try {
    const r = await vaultApi.view(props.credentialId, props.secretType, password.value)
    plain.value = r.plain
    confirmVisible.value = false
    password.value = ''
    startCountdown()
  } catch (e) {
    if (e.code === 'SECRET_VIEW_LOCKED' || e.code === 'SECRET_CONFIRM_FAILED' || e.code === 'FORBIDDEN' || e.status === 429) {
      ElMessage.error(e.message || '查看失败')
    }
  } finally { viewing.value = false }
}

function openEdit() { editValue.value = ''; editVisible.value = true }
async function save() {
  if (!editValue.value) { ElMessage.warning('请输入敏感值'); return }
  saving.value = true
  try {
    await vaultApi.save(props.credentialId, props.secretType, editValue.value)
    ElMessage.success('敏感信息已保存')
    editVisible.value = false
    editValue.value = ''
    hide()
    hasValue.value = true
    emit('change')
  } catch (e) { ElMessage.error(e.message || '保存失败') }
  finally { saving.value = false }
}
async function remove() {
  try {
    await ElMessageBox.confirm(`确认删除"${label.value}"？删除操作会写入审计日志。`, '删除敏感信息', { type: 'warning' })
    await vaultApi.remove(props.credentialId, props.secretType)
    ElMessage.success('敏感信息已删除')
    hide()
    hasValue.value = false
    emit('change')
  } catch {}
}
</script>

<style scoped>
.cm-secret { display: flex; align-items: center; gap: 12px; padding: 8px 0; border-bottom: 1px dashed #eef1f5; }
.cm-secret-label { width: 150px; color: var(--cm-text-secondary); flex-shrink: 0; }
.cm-secret-value { display: flex; align-items: center; gap: 10px; min-width: 0; }
.cm-secret-plain { background: #fff7e6; border: 1px solid #ffd591; border-radius: 4px; padding: 2px 8px; color: #ad6800; font-size: 15px; }
.cm-secret-actions { margin-left: auto; display: flex; gap: 4px; }
</style>
