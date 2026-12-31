<template>
  <div class="cm-dashboard">
    <PageHeader title="工作台" subtitle="到期风险概览与待办事项" />
    <el-alert type="info" :closable="false" show-icon :title="scopeLine" class="cm-scope-alert" />

    <div v-if="error" class="cm-card" style="text-align:center;padding:40px">
      <el-alert type="warning" :closable="false" show-icon title="工作台数据加载失败" :description="error" />
      <el-button style="margin-top:16px" type="primary" @click="loadData">重试</el-button>
    </div>
    <template v-else-if="loaded">
      <div class="cm-stat-grid">
        <StatCard label="凭证总数" :value="stats.total" hint="未归档凭证" tone="primary" clickable @click="go('/credentials')" />
        <StatCard label="即将到期" :value="stats.expiring" hint="点击查看清单" tone="warning" clickable @click="go('/credentials', { status: 'EXPIRING' })" />
        <StatCard label="已过期" :value="stats.expired" hint="点击查看清单" tone="danger" clickable @click="go('/credentials', { status: 'EXPIRED' })" />
        <StatCard label="未关闭续期任务" :value="stats.openTasks" :hint="`其中逾期 ${stats.overdueTasks || 0} 条`" tone="default" clickable @click="go('/renewals')" />
        <StatCard label="未读通知" :value="stats.unread" hint="站内通知" :tone="stats.unread ? 'primary' : 'default'" clickable @click="go('/notifications')" />
      </div>

      <div class="cm-dash-grid cm-dash-grid-wide">
        <div class="cm-card">
          <div class="cm-section-title">到期分布<span class="cm-title-note cm-muted cm-small">长期有效与已归档不计入</span></div>
          <EChartPanel :option="expiryOption" :empty="!expiryTotal" empty-text="当前数据范围内没有带到期日的未归档凭证" height="280px" @chart-click="onExpiryClick" />
        </div>
        <div class="cm-card">
          <div class="cm-section-title">分类占比<span class="cm-title-note cm-muted cm-small">按一级分类统计未归档凭证</span></div>
          <EChartPanel :option="categoryOption" :empty="!stats.total" empty-text="当前数据范围内没有未归档凭证" height="280px" @chart-click="onCategoryClick" />
        </div>
      </div>

      <div class="cm-dash-grid">
        <div class="cm-card">
          <div class="cm-section-title">部门风险排行<span class="cm-title-note cm-muted cm-small">各部门"即将到期 + 已过期"数量</span></div>
          <EChartPanel :option="deptOption" :empty="!deptRisk.length" empty-text="当前数据范围内没有即将到期或已过期的凭证" :height="`${deptChartHeight}px`" @chart-click="onDeptClick" />
        </div>
        <div class="cm-card">
          <div class="cm-section-title">待办续期任务<span class="cm-title-note cm-muted cm-small">逾期优先，点击查看详情</span></div>
          <el-table :data="todoTasks" size="small" border max-height="300" empty-text="当前数据范围内没有未关闭的续期任务">
            <el-table-column label="任务" min-width="200">
              <template #default="{ row }"><span class="cm-link" @click="openTask(row)">#{{ row.id }} {{ row.credentialName }}</span></template>
            </el-table-column>
            <el-table-column label="状态" width="100"><template #default="{ row }"><StatusTag type="task" :value="row.status" /></template></el-table-column>
            <el-table-column label="经办人" width="110"><template #default="{ row }">{{ row.assigneeName || '—' }}</template></el-table-column>
            <el-table-column label="期望完成" width="120">
              <template #default="{ row }"><span :class="{ 'cm-cell-expired': row.overdue }">{{ row.dueDate || '—' }}</span></template>
            </el-table-column>
          </el-table>
        </div>
      </div>

      <div class="cm-card">
        <div class="cm-section-title">最近到期 Top 10<span class="cm-title-note cm-muted cm-small">按到期日升序</span></div>
        <el-table :data="top10" size="small" border empty-text="当前数据范围内没有带到期日的未归档凭证">
          <el-table-column label="凭证名称" min-width="240" show-overflow-tooltip>
            <template #default="{ row }"><span class="cm-link" @click="go(`/credentials/${row.id}`)">{{ row.name }}</span></template>
          </el-table-column>
          <el-table-column label="归属人" width="120"><template #default="{ row }">{{ row.ownerName || '—' }}</template></el-table-column>
          <el-table-column label="到期日" width="120"><template #default="{ row }"><span :class="{ 'cm-cell-expired': row.daysLeft < 0 }">{{ row.expiryDate }}</span></template></el-table-column>
          <el-table-column label="剩余天数" width="120"><template #default="{ row }"><span :class="daysClass(row)">{{ daysText(row.daysLeft) }}</span></template></el-table-column>
          <el-table-column label="预警级别" width="110" align="center"><template #default="{ row }"><StatusTag v-if="row.level" type="level" :value="row.level" /><span v-else class="cm-muted cm-small">—</span></template></el-table-column>
        </el-table>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useSessionStore } from '@/stores/session'
import { dashboardApi } from '@/api/dashboard'
import { CATEGORIES, DATA_SCOPES } from '@/utils/constants'
import PageHeader from '@/components/PageHeader.vue'
import StatCard from '@/components/StatCard.vue'
import StatusTag from '@/components/StatusTag.vue'
import EChartPanel from './components/EChartPanel.vue'

const router = useRouter()
const session = useSessionStore()
const loaded = ref(false)
const error = ref('')
const data = ref(null)
const DEPT_RISK_TOP = 8
const CHART_COLORS = ['#2456d6', '#2f9e6b', '#c77a12', '#8a94a3', '#5b8def', '#cf4040']
const CATEGORY_NAME = Object.fromEntries(CATEGORIES.map((c) => [c.value, c.short]))
const BUCKETS = [
  { key: 'EXPIRED', label: '已过期', color: '#cf4040' }, { key: 'D7', label: '7 天内', color: '#d9531e' },
  { key: 'D30', label: '30 天内', color: '#c77a12' }, { key: 'D60', label: '60 天内', color: '#2456d6' },
  { key: 'D90', label: '90 天内', color: '#5b8def' }, { key: 'D90PLUS', label: '90 天以上', color: '#2f9e6b' }
]

const scopeLine = computed(() => `数据范围：${session.scopeName}（当前角色：${session.roleName}） · 统计口径：仅未归档凭证`)
const stats = computed(() => data.value?.overview || { total: 0, expiring: 0, expired: 0, openTasks: 0, overdueTasks: 0, unread: 0 })
const top10 = computed(() => data.value?.top10 || [])
const todoTasks = computed(() => data.value?.todoTasks || [])
const expiryTotal = computed(() => BUCKETS.reduce((s, b) => s + (data.value?.distribution?.[b.key] || 0), 0))
const category = computed(() => data.value?.category || [])
const deptRisk = computed(() => data.value?.deptRisk || [])
const deptRiskTop = computed(() => deptRisk.value.slice(0, DEPT_RISK_TOP))
const deptChartHeight = computed(() => Math.max(240, deptRiskTop.value.length * 34 + 60))

function daysText(d) { return d === null || d === undefined ? '—' : (d < 0 ? `已过期 ${Math.abs(d)} 天` : `${d} 天`) }
function daysClass(row) {
  const d = row.daysLeft
  if (d < 0) return 'cm-cell-expired'
  if (row.level === 'URGENT') return 'cm-cell-urgent'
  if (row.level === 'WARNING') return 'cm-cell-warning'
  return ''
}
function go(path, query) { router.push(query ? { path, query } : { path }) }
function openTask(row) { router.push({ path: '/renewals', query: { taskId: String(row.id) } }) }

async function loadData() {
  error.value = ''
  try { data.value = await dashboardApi.overview(); loaded.value = true }
  catch (e) { error.value = e.message || '请稍后重试' }
}
onMounted(loadData)

const expiryOption = computed(() => ({
  tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: (p) => `${p[0].name}：${p[0].value} 条` },
  grid: { left: 8, right: 16, top: 28, bottom: 8, containLabel: true },
  xAxis: { type: 'category', data: BUCKETS.map((b) => b.label), axisLabel: { color: '#5b6676' } },
  yAxis: { type: 'value', minInterval: 1, axisLabel: { color: '#5b6676' }, splitLine: { lineStyle: { color: '#eef1f5' } } },
  series: [{ type: 'bar', barMaxWidth: 38, data: BUCKETS.map((b) => ({ value: data.value?.distribution?.[b.key] || 0, itemStyle: { color: b.color, borderRadius: [4, 4, 0, 0] } })), label: { show: true, position: 'top', color: '#5b6676' } }]
}))
function onExpiryClick(params) {
  const keyMap = { EXPIRED: 'overdue', D7: 'd7', D30: 'd30', D60: 'd60', D90: 'd90', D90PLUS: 'd90plus' }
  const b = BUCKETS[params.dataIndex]
  if (b) go('/credentials', { expiryWindow: keyMap[b.key] })
}

const categoryOption = computed(() => ({
  tooltip: { trigger: 'item', formatter: '{b}：{c} 条（{d}%）' },
  legend: { bottom: 0, type: 'plain', width: '94%', icon: 'circle', itemWidth: 8, itemHeight: 8, itemGap: 10, textStyle: { color: '#5b6676', fontSize: 12 }, tooltip: { show: true } },
  // 关闭外置标签，仅保留底部 plain 自动换行图例，避免 1366/125% 下分类名被裁切
  series: [{ type: 'pie', radius: ['46%', '70%'], center: ['50%', '40%'], avoidLabelOverlap: true,
    label: { show: false }, labelLayout: { hideOverlap: true },
    data: category.value.map((c, i) => ({ name: CATEGORY_NAME[c.name] || c.name, value: c.value, category: c.name, itemStyle: { color: CHART_COLORS[i % CHART_COLORS.length] } })) }]
}))
function onCategoryClick(params) { if (params.data?.category) go('/credentials', { category: params.data.category }) }

const deptOption = computed(() => ({
  tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: (p) => `${p[0].name}：${p[0].value} 条` },
  grid: { left: 8, right: 40, top: 8, bottom: 8, containLabel: true },
  xAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: '#eef1f5' } } },
  yAxis: { type: 'category', inverse: true, data: deptRiskTop.value.map((d) => d.name), axisLabel: { color: '#3b4656', width: 110, overflow: 'truncate' } },
  series: [{ type: 'bar', barMaxWidth: 20, data: deptRiskTop.value.map((d) => ({ value: d.value, deptId: d.id, itemStyle: { color: '#cf4040', borderRadius: [0, 4, 4, 0] } })), label: { show: true, position: 'right', color: '#5b6676' } }]
}))
function onDeptClick(params) { if (params.data?.deptId) go('/credentials', { deptId: params.data.deptId, risk: 1 }) }
</script>

<style scoped>
.cm-scope-alert { margin-bottom: 12px; }
.cm-stat-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin-bottom: 12px; }
.cm-dash-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-bottom: 12px; }
.cm-dash-grid-wide { grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); }
/* 125% 缩放下的 1366 物理屏约 1093 CSS：保持双列，断点下调至 1024 */
@media (max-width: 1024px) { .cm-dash-grid, .cm-dash-grid-wide { grid-template-columns: minmax(0, 1fr); } }
.cm-title-note { font-weight: 400; }
.cm-dash-grid > .cm-card + .cm-card { margin-top: 0; }
</style>
