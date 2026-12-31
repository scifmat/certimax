<template>
  <div>
    <PageHeader title="审计日志查看" subtitle="系统级操作留痕：操作人、操作类型、操作对象、结果、详情、IP、时间">
      <template #actions>
        <el-button type="primary" @click="exportLogs"><el-icon><Download /></el-icon><span>导出</span></el-button>
      </template>
    </PageHeader>

    <el-alert type="info" :closable="false" show-icon style="margin-bottom: 12px"
      title="审计日志只追加、不可修改、不可删除；导出本身也写审计日志">
      <div>日志详情不记录任何明文敏感值；本页面不提供任何修改或删除入口。</div>
    </el-alert>

    <div class="cm-filter-card">
      <el-form :inline="true" :model="filters" label-width="92px">
        <el-form-item label="时间范围">
          <el-date-picker v-model="filters.dateRange" type="daterange" value-format="YYYY-MM-DD" range-separator="至"
            start-placeholder="开始日期" end-placeholder="结束日期" style="width: 260px" @change="applyFilters" />
        </el-form-item>
        <el-form-item label="操作人"><el-input v-model="filters.actor" clearable placeholder="登录账号" style="width: 160px" @keyup.enter="applyFilters" @clear="applyFilters" /></el-form-item>
        <el-form-item label="操作类型">
          <el-select v-model="filters.action" clearable filterable placeholder="全部类型" style="width: 180px" @change="applyFilters">
            <el-option v-for="(label, code) in AUDIT_ACTIONS" :key="code" :value="code" :label="label" />
          </el-select>
        </el-form-item>
        <el-form-item label="对象类型">
          <el-select v-model="filters.targetType" clearable placeholder="全部对象" style="width: 140px" @change="applyFilters">
            <el-option v-for="(label, code) in AUDIT_TARGETS" :key="code" :value="code" :label="label" />
          </el-select>
        </el-form-item>
        <el-form-item label="结果">
          <el-select v-model="filters.result" clearable placeholder="全部结果" style="width: 120px" @change="applyFilters">
            <el-option label="成功" value="SUCCESS" /><el-option label="失败" value="FAIL" />
          </el-select>
        </el-form-item>
        <el-form-item label="关键字"><el-input v-model="filters.keyword" clearable placeholder="匹配详情内容" style="width: 180px" @keyup.enter="applyFilters" @clear="applyFilters" /></el-form-item>
        <el-form-item><el-button @click="resetFilters">重置</el-button></el-form-item>
      </el-form>
    </div>

    <div class="cm-card">
      <div class="cm-toolbar" style="margin-bottom: 8px">
        <span class="cm-muted cm-small">共 {{ total }} 条记录</span>
      </div>
      <div class="cm-audit-table-wrap">
      <el-table :data="rows" border size="small" v-loading="loading" empty-text="没有符合筛选条件的审计日志">
        <el-table-column label="时间" width="165"><template #default="{ row }">{{ row.createdAtLocal || formatDateTime(row.created_at) }}</template></el-table-column>
        <el-table-column label="操作人" width="170"><template #default="{ row }">{{ actorText(row) }}</template></el-table-column>
        <el-table-column label="操作类型" width="150"><template #default="{ row }">{{ row.actionLabel }}</template></el-table-column>
        <el-table-column label="对象" min-width="200"><template #default="{ row }">{{ objectText(row) }}</template></el-table-column>
        <el-table-column label="结果" width="90"><template #default="{ row }"><StatusTag type="result" :value="row.result" /></template></el-table-column>
        <el-table-column label="详情" min-width="260">
          <template #default="{ row }">
            <span class="cm-mono cm-small">{{ shortDetail(row) }}</span>
            <span v-if="isLongDetail(row)" class="cm-link cm-small" style="margin-left: 6px" @click="openDetail(row)">查看完整内容</span>
          </template>
        </el-table-column>
        <el-table-column label="IP" min-width="150" show-overflow-tooltip><template #default="{ row }"><span class="cm-mono cm-small" :title="row.ip_address">{{ row.ip_address }}</span></template></el-table-column>
      </el-table>
      </div>
      <div class="cm-pager">
        <el-pagination v-model:current-page="page" v-model:page-size="pageSize" :page-sizes="[20,50,100]" :total="total" layout="total, sizes, prev, pager, next" @current-change="loadData" @size-change="onSizeChange" />
      </div>
    </div>

    <el-dialog v-model="detail.visible" title="审计日志详情" width="640px">
      <div v-if="detail.log" class="cm-kv">
        <div class="cm-k">时间</div><div class="cm-v">{{ detail.log.createdAtLocal || formatDateTime(detail.log.created_at) }}</div>
        <div class="cm-k">操作人</div><div class="cm-v">{{ actorText(detail.log) }}</div>
        <div class="cm-k">操作类型</div><div class="cm-v">{{ detail.log.actionLabel }}</div>
        <div class="cm-k">对象</div><div class="cm-v">{{ objectText(detail.log) }}</div>
        <div class="cm-k">结果</div><div class="cm-v"><StatusTag type="result" :value="detail.log.result" /></div>
        <div class="cm-k">IP / 客户端</div><div class="cm-v">{{ detail.log.ip_address }} · {{ detail.log.user_agent || '—' }}</div>
        <div class="cm-k">详情</div><div class="cm-v"><pre class="detail-pre cm-mono cm-small">{{ prettyDetail(detail.log) }}</pre></div>
      </div>
      <template #footer><el-button type="primary" @click="detail.visible = false">关闭</el-button></template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, reactive, onMounted } from 'vue'
import { ElMessage } from 'element-plus'
import { useSessionStore } from '@/stores/session'
import { auditApi } from '@/api/audit'
import { AUDIT_ACTIONS, AUDIT_TARGETS, SECRET_TYPES } from '@/utils/constants'
import { formatDateTime } from '@/utils/date'
import PageHeader from '@/components/PageHeader.vue'
import StatusTag from '@/components/StatusTag.vue'

const session = useSessionStore()
const filters = reactive({ dateRange: null, actor: '', action: '', targetType: '', result: '', keyword: '' })
const rows = ref([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)
const loading = ref(false)
const detail = ref({ visible: false, log: null })

const DETAIL_LABELS = {
  account: '登录账号', name: '名称', role: '角色', roleId: '角色', dept: '部门', deptId: '部门',
  manager: '负责人', parent: '上级部门', parentId: '上级部门编号',
  code: '编码', category: '分类', reason: '原因', failedCount: '失败次数', leftMinutes: '剩余分钟',
  lockMinutes: '锁定时长（分钟）', credential: '凭证', credentialId: '凭证编号', assignee: '经办人',
  assigneeId: '经办人编号', custodian: '保管人', owner: '归属人', accountOwner: '账号持有人',
  trigger: '触发方式', triggerType: '触发方式', dueDate: '期望完成日期', taskIds: '任务编号',
  fileName: '文件名', file: '文件', fileId: '文件编号', ownerType: '归属类型', ownerId: '归属编号',
  success: '成功行数', fail: '失败行数', size: '大小', sha256: 'SHA-256', expected: '预期值', actual: '实际值',
  count: '数量', operation: '操作', dataScope: '数据范围', permissions: '权限', filter: '筛选条件',
  ids: '编号列表', batchId: '批次编号', error: '错误', generated: '生成数', scanned: '扫描数',
  skipped: '跳过数', failed: '失败数', failures: '失败明细', byLevel: '按级别', byType: '按类型',
  from: '变更前', to: '变更后', before: '变更前', after: '变更后', fromName: '原经办人', toName: '新经办人',
  key: '配置项', value: '值', level: '级别', days: '提前天数', enabled: '启用',
  isSuperAdmin: '超级管理员', status: '状态', employmentStatus: '在职状态', flag: '标记',
  syncDept: '同步部门', updated: '更新条数', grant: '授权',
  newExpiryDate: '新到期日', newIsLongTerm: '新长期有效', newReviewDate: '新复核日期',
  silenceUntil: '静默截止', until: '静默截止', secretType: '敏感信息类型', patch: '修改内容', detail: '详情',
  cost: '实际费用', completionNotes: '完成说明', correctionNote: '修正说明', correction: '核验修正',
  declared: '原申报值', final: '修正后值', changes: '差异明细', field: '字段', evidence: '证据数',
  byInitCommand: '初始化命令', encrypted: '已加密', type: '类型'
}
const VALUE_ENUMS = {
  secretType: SECRET_TYPES,
  triggerType: { MANUAL: '手动', ALERT: '预警触发', REVIEW: '定期复核' },
  employmentStatus: { ACTIVE: '在职', LEFT: '离职' },
  status: { ENABLED: '启用', DISABLED: '禁用' }
}
const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/

function readableValue(value, key) {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (Array.isArray(value)) return value.map((v) => readableValue(v, key)).join('、') || '—'
  if (typeof value === 'object') return Object.entries(value).map(([k, v]) => formatEntry(k, v)).join('；')
  if (typeof value === 'string' && ISO_DATETIME_RE.test(value)) return formatDateTime(value)
  const enums = VALUE_ENUMS[key]
  if (enums && enums[value]) return enums[value]
  return String(value)
}
function formatEntry(k, v) { return `${DETAIL_LABELS[k] || k}：${readableValue(v, k)}` }
function parseDetail(row) {
  try { return JSON.parse(row.detail_json || '{}') } catch { return {} }
}
function detailText(log) {
  const entries = Object.entries(parseDetail(log))
  return entries.length ? entries.map(([k, v]) => formatEntry(k, v)).join('；') : '无'
}
const isLongDetail = (log) => detailText(log).length > 60
const shortDetail = (log) => { const t = detailText(log); return t.length > 60 ? t.slice(0, 60) + '…' : t }
const prettyDetail = (log) => Object.entries(parseDetail(log)).map(([k, v]) => formatEntry(k, v)).join('\n') || '无'

function actorText(row) {
  if (!row.actor_user_id) return `${row.actor_account || 'system'}（系统）`
  return `${row.actor_account}${row.actor_account ? '' : ''}`
}
function objectText(row) {
  if (row.objectLabel) return row.objectLabel
  const label = AUDIT_TARGETS[row.target_type] || row.target_type || '—'
  return row.target_id ? `${label} #${row.target_id}` : label
}

function apiParams() {
  const range = filters.dateRange || []
  const p = { page: page.value, pageSize: pageSize.value }
  if (range[0]) p.dateFrom = range[0]
  if (range[1]) p.dateTo = range[1]
  if (filters.actor) p.actor = filters.actor
  if (filters.action) p.action = filters.action
  if (filters.targetType) p.targetType = filters.targetType
  if (filters.result) p.result = filters.result
  if (filters.keyword) p.keyword = filters.keyword
  return p
}
async function loadData() {
  loading.value = true
  try { const data = await auditApi.list(apiParams()); rows.value = data.items || []; total.value = data.total || 0 }
  catch {} finally { loading.value = false }
}
function applyFilters() { page.value = 1; loadData() }
function resetFilters() {
  Object.assign(filters, { dateRange: null, actor: '', action: '', targetType: '', result: '', keyword: '' })
  applyFilters()
}
function onSizeChange() { page.value = 1; loadData() }
onMounted(loadData)

function openDetail(log) { detail.value = { visible: true, log } }
function exportLogs() {
  const url = auditApi.exportUrl(apiParams())
  const a = document.createElement('a')
  a.href = url; a.download = 'audit.csv'
  document.body.appendChild(a); a.click(); a.remove()
  ElMessage.success('审计日志导出中（导出操作已写入审计日志）')
}
</script>

<style scoped>
/* 1366 宽度下保留完整列宽并提供明显横向滚动，避免 IP 列被裁切 */
.cm-audit-table-wrap { overflow-x: auto; }
.cm-audit-table-wrap :deep(.el-table) { min-width: 1240px; }
.detail-pre { margin: 0; padding: 10px 12px; background: #f5f7fa; border-radius: 6px; white-space: pre-wrap; word-break: break-all; max-height: 320px; overflow: auto; }
</style>
