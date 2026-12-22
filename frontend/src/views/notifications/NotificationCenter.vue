<template>
  <div class="cm-notif-page">
    <PageHeader title="通知中心" :subtitle="`共 ${total} 条通知，未读 ${unreadCount} 条`">
      <template #actions>
        <el-button v-if="canMark" type="primary" plain :disabled="!unreadCount" @click="markAll">全部已读</el-button>
      </template>
    </PageHeader>
    <el-alert type="info" :closable="false" show-icon title="通知由定时任务生成，用户登录后即可查看，系统不做实时推送；系统只提供站内通知。" style="margin-bottom: 12px" />

    <div class="cm-filter-card">
      <el-form :inline="true" @submit.prevent>
        <el-form-item label="级别">
          <el-select v-model="filters.level" placeholder="全部" clearable style="width: 130px" @change="applyFilters">
            <el-option v-for="(label, code) in LEVELS" :key="code" :label="label" :value="code" />
          </el-select>
        </el-form-item>
        <el-form-item label="状态">
          <el-select v-model="filters.read" placeholder="全部" clearable style="width: 120px" @change="applyFilters">
            <el-option label="未读" value="unread" /><el-option label="已读" value="read" />
          </el-select>
        </el-form-item>
        <el-form-item label="类型">
          <el-select v-model="filters.type" placeholder="全部" clearable style="width: 150px" @change="applyFilters">
            <el-option v-for="(label, code) in NOTIF_TYPES" :key="code" :label="label" :value="code" />
          </el-select>
        </el-form-item>
        <el-form-item label="时间范围">
          <el-date-picker v-model="filters.dateRange" type="daterange" value-format="YYYY-MM-DD" range-separator="至" start-placeholder="开始日期" end-placeholder="结束日期" :clearable="true" @change="applyFilters" />
        </el-form-item>
        <el-form-item><el-button @click="resetFilters">重置筛选</el-button></el-form-item>
      </el-form>
    </div>

    <div class="cm-card">
      <div class="cm-toolbar" style="margin-bottom: 10px"><span class="cm-muted cm-small">共 {{ total }} 条，点击通知可查看详情并标记已读。</span></div>
      <div v-if="!rows.length" class="cm-empty-tip">{{ total ? '没有符合筛选条件的通知' : '暂无通知' }}</div>
      <div v-for="n in rows" :key="n.id" class="cm-notif-row" :class="{ 'is-unread': !n.isRead }" @click="open(n)">
        <div class="cm-notif-main">
          <div class="cm-notif-head">
            <StatusTag type="level" :value="n.level" />
            <StatusTag type="notifType" :value="n.type" />
            <span class="cm-notif-title">{{ n.title }}</span>
            <el-tag v-if="!n.isRead" size="small" type="danger" effect="plain">未读</el-tag>
            <el-tag v-else size="small" type="info" effect="plain">已读</el-tag>
          </div>
          <div class="cm-notif-body">{{ n.body }}</div>
          <div class="cm-notif-meta cm-muted cm-small">
            {{ formatDateTime(n.createdAt) }}
            <template v-if="linkHint(n)"> · {{ linkHint(n) }}</template>
          </div>
        </div>
        <div class="cm-notif-op">
          <el-button v-if="canMark && !n.isRead" link type="primary" size="small" @click.stop="markRead(n)">标记已读</el-button>
        </div>
      </div>
      <div class="cm-pager">
        <el-pagination v-model:current-page="page" v-model:page-size="pageSize" :page-sizes="[20,50,100]" layout="total, sizes, prev, pager, next" :total="total" @current-change="loadData" @size-change="onSizeChange" />
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useSessionStore } from '@/stores/session'
import { notificationsApi } from '@/api/notifications'
import { LEVELS, NOTIF_TYPES } from '@/utils/constants'
import { formatDateTime } from '@/utils/date'
import PageHeader from '@/components/PageHeader.vue'
import StatusTag from '@/components/StatusTag.vue'

const router = useRouter()
const session = useSessionStore()
const canMark = computed(() => session.hasPermission('notification:view'))

const filters = reactive({ level: '', read: '', type: '', dateRange: [] })
const rows = ref([])
const total = ref(0)
const unreadCount = ref(0)
const page = ref(1)
const pageSize = ref(20)

function mapRow(n) {
  return { ...n, isRead: !!n.is_read, linkType: n.link_type, credentialId: n.credential_id, taskId: n.task_id, createdAt: n.created_at, readAt: n.read_at }
}
async function apiParams() {
  const p = { page: page.value, pageSize: pageSize.value }
  if (filters.level) p.level = filters.level
  if (filters.type) p.type = filters.type
  if (filters.read) p.isRead = filters.read === 'unread' ? '0' : '1'
  const range = filters.dateRange || []
  if (range[0]) p.dateFrom = range[0]
  if (range[1]) p.dateTo = range[1]
  return p
}
async function loadData() {
  try {
    const [data, cnt] = await Promise.all([notificationsApi.list(await apiParams()), notificationsApi.unreadCount()])
    rows.value = (data.items || []).map(mapRow)
    total.value = data.total || 0
    unreadCount.value = cnt.count || 0
  } catch {}
}
function applyFilters() { page.value = 1; loadData() }
function resetFilters() { Object.assign(filters, { level: '', read: '', type: '', dateRange: [] }); applyFilters() }
function onSizeChange() { page.value = 1; loadData() }
onMounted(loadData)

async function markRead(n) {
  if (!canMark.value) return
  try { await notificationsApi.read(n.id); ElMessage.success('已标记为已读'); loadData() }
  catch (e) { ElMessage.error(e.message || '操作失败') }
}
async function markAll() {
  try { await notificationsApi.readAll(); ElMessage.success('已全部标记为已读'); loadData() }
  catch (e) { ElMessage.error(e.message || '操作失败') }
}
function linkHint(n) {
  if (n.linkType === 'CREDENTIAL' && n.credentialId) return '点击查看凭证详情'
  if (n.linkType === 'TASK' && n.taskId) return '点击查看续期任务详情'
  return ''
}
async function open(n) {
  try { await notificationsApi.read(n.id) } catch {}
  if (n.linkType === 'CREDENTIAL' && n.credentialId) router.push(`/credentials/${n.credentialId}`)
  else if (n.linkType === 'TASK' && n.taskId) router.push({ path: '/renewals', query: { taskId: String(n.taskId) } })
  loadData()
}
</script>

<style scoped>
.cm-notif-row { display: flex; align-items: flex-start; gap: 12px; padding: 12px 14px; border: 1px solid var(--cm-border); border-radius: 6px; margin-bottom: 8px; cursor: pointer; transition: background 0.15s, border-color 0.15s; }
.cm-notif-row:hover { border-color: #c9d4ea; background: #fafbfe; }
.cm-notif-row.is-unread { border-left: 3px solid var(--cm-primary); background: #f5f8ff; }
.cm-notif-main { min-width: 0; flex: 1; }
.cm-notif-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.cm-notif-title { font-weight: 600; }
.cm-notif-body { margin-top: 6px; font-size: 13px; color: var(--cm-text-secondary); white-space: pre-line; word-break: break-word; }
.cm-notif-meta { margin-top: 6px; }
.cm-notif-op { flex-shrink: 0; margin-left: auto; min-width: 72px; text-align: right; }
</style>
