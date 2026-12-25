<template>
  <div>
    <PageHeader title="预警规则配置" subtitle="多级到期预警：越临近到期，通知范围越大、频率越高">
      <template #actions>
        <el-button :disabled="!canManage" @click="loadDraft">还原未保存的修改</el-button>
        <el-button type="primary" :disabled="!canManage" @click="saveRules">保存规则</el-button>
      </template>
    </PageHeader>

    <el-alert type="info" :closable="false" show-icon style="margin-bottom: 12px" title="通知渠道只有站内通知">
      <div>
        基础对象（归属人 / 保管人 / 账号责任人）停用时，每一级通知都追加部门负责人与证书管理员；存在未关闭且未逾期续期任务的凭证自动静默；紧急 / 已过期且无未关闭任务时追加通知证书管理员 / 系统管理员。
      </div>
    </el-alert>

    <!-- 级别规则 -->
    <div class="cm-card">
      <div class="cm-section-title">预警级别规则</div>
      <el-table :data="draft" border>
        <el-table-column label="级别" width="110">
          <template #default="{ row }">
            <StatusTag type="level" :value="row.level" />
          </template>
        </el-table-column>
        <el-table-column label="提前天数" width="180">
          <template #default="{ row }">
            <el-input-number
              v-if="row.level !== 'EXPIRED'"
              v-model="row.daysBefore"
              :min="1"
              :step="1"
              :precision="0"
              size="small"
              :disabled="!canManage"
            />
            <span v-else class="cm-muted cm-small">0（触发条件固定）</span>
          </template>
        </el-table-column>
        <el-table-column label="通知对象" min-width="380">
          <template #default="{ row }">
            <el-checkbox-group v-model="row.notifyRoles" :disabled="!canManage">
              <el-checkbox v-for="r in NOTIFY_ROLES" :key="r.value" :value="r.value">{{ r.label }}</el-checkbox>
            </el-checkbox-group>
          </template>
        </el-table-column>
        <el-table-column label="重复间隔" width="260">
          <template #default="{ row }">
            <div class="repeat-cell">
              <el-select
                v-model="row.repeatMode"
                size="small"
                style="width: 120px"
                :disabled="!canManage"
                @change="onRepeatModeChange(row)"
              >
                <el-option label="仅一次" value="ONCE" />
                <el-option label="每 N 天" value="EVERY" />
              </el-select>
              <template v-if="row.repeatMode === 'EVERY'">
                <el-input-number
                  v-model="row.repeatIntervalDays"
                  :min="1"
                  :step="1"
                  :precision="0"
                  size="small"
                  style="width: 110px"
                  :disabled="!canManage"
                />
                <span class="cm-muted cm-small">天</span>
              </template>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="启用" width="110">
          <template #default="{ row }">
            <el-switch v-if="row.level !== 'EXPIRED'" v-model="row.enabled" :disabled="!canManage" />
            <span v-else class="cm-muted cm-small">固定启用</span>
          </template>
        </el-table-column>
      </el-table>

      <el-alert
        v-if="validationError"
        type="error"
        :closable="false"
        show-icon
        style="margin-top: 12px"
        :title="`校验未通过：${validationError}`"
      />
      <div v-else class="cm-muted cm-small" style="margin-top: 12px">
        校验通过。规则要求：级别顺序与提前天数满足「提醒 &gt; 关注 &gt; 警告 &gt; 紧急」（如 60 &gt; 30 &gt; 14 &gt; 7）；至少保留一个启用级别；每个启用级别至少一个通知对象；「已过期」的触发条件固定不可改。
      </div>
    </div>

    <!-- 其他配置 -->
    <div class="cm-card">
      <div class="cm-section-title">其他配置</div>
      <el-form :inline="true" label-width="150px">
        <el-form-item label="复核提醒提前天数">
          <div class="cfg-cell">
            <el-input-number v-model="reviewDaysBefore" :min="1" :step="1" :precision="0" :disabled="!canManage" />
            <span :class="reviewDaysError ? 'cm-danger-text cm-small' : 'cm-muted cm-small'">
              取值区间 {{ CONFIG_RANGES.reviewDaysBefore.min }}–{{ CONFIG_RANGES.reviewDaysBefore.max }} 天
            </span>
            <span v-if="reviewDaysError" class="cm-danger-text cm-small">{{ reviewDaysError }}</span>
            <el-button size="small" :disabled="!canManage" @click="saveOther('reviewDaysBefore', reviewDaysBefore)">
              保存
            </el-button>
          </div>
          <div class="cm-muted cm-small">{{ configMeta('reviewDaysBefore') }}</div>
        </el-form-item>
        <el-form-item label="每日执行时间">
          <div class="cfg-cell">
            <el-time-picker
              v-model="alertJobTime"
              value-format="HH:mm"
              format="HH:mm"
              :clearable="false"
              :disabled="!canManage"
            />
            <span class="cm-muted cm-small">定时任务每日执行一次</span>
            <el-button size="small" :disabled="!canManage" @click="saveOther('alertJobTime', alertJobTime)">
              保存
            </el-button>
          </div>
          <div class="cm-muted cm-small">{{ configMeta('alertJobTime') }}</div>
        </el-form-item>
      </el-form>
    </div>

    <!-- 执行与记录 -->
    <div class="cm-card">
      <div class="cm-toolbar">
        <div class="cm-section-title" style="margin: 0">预警计算</div>
        <div class="cm-toolbar-right">
          <el-button type="primary" :disabled="!canManage" :loading="runningJob" @click="runJob">立即执行预警计算</el-button>
        </div>
      </div>
      <div class="cm-muted cm-small" style="margin: 8px 0">
        可手动触发一次计算，用于配置后的即时验证；执行结果会写入审计日志。
      </div>
      <el-table :data="jobRuns" border size="small" empty-text="暂无执行记录">
        <el-table-column label="任务名" prop="jobName" width="140" />
        <el-table-column label="开始时间" width="170">
          <template #default="{ row }">{{ formatDateTime(row.startedAt) }}</template>
        </el-table-column>
        <el-table-column label="结束时间" width="170">
          <template #default="{ row }">{{ formatDateTime(row.finishedAt) }}</template>
        </el-table-column>
        <el-table-column label="状态" width="100">
          <template #default="{ row }">
            <StatusTag type="backup" :value="row.status" />
          </template>
        </el-table-column>
        <el-table-column label="摘要" min-width="300">
          <template #default="{ row }">
            <span>{{ summaryText(row.summary) }}</span>
            <div v-if="row.errorMessage" class="cm-danger-text cm-small">{{ row.errorMessage }}</div>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <!-- 执行摘要 -->
    <el-dialog v-model="jobResult.visible" title="预警计算执行摘要" width="560px">
      <div v-if="jobResult.summary" class="cm-kv">
        <div class="cm-k">执行日期</div>
        <div class="cm-v">{{ jobResult.summary.runDate }}</div>
        <div class="cm-k">扫描数</div>
        <div class="cm-v">{{ jobResult.summary.scanned }}</div>
        <div class="cm-k">生成数</div>
        <div class="cm-v">{{ jobResult.summary.generated }}</div>
        <div class="cm-k">跳过数</div>
        <div class="cm-v">{{ jobResult.summary.skipped }}</div>
        <div class="cm-k">失败数</div>
        <div class="cm-v">{{ jobResult.summary.failed }}</div>
        <div class="cm-k">按级别</div>
        <div class="cm-v">{{ breakdown(jobResult.summary.byLevel, LEVELS) }}</div>
        <div class="cm-k">按类型</div>
        <div class="cm-v">{{ breakdown(jobResult.summary.byType, NOTIF_TYPES) }}</div>
      </div>
      <div class="cm-muted cm-small" style="margin-top: 12px">
        跳过数来自去重与重复间隔限制；通知已写入通知中心，只投递给本人。
      </div>
      <template #footer>
        <el-button @click="jobResult.visible = false">关闭</el-button>
        <el-button type="primary" @click="goNotifications">查看通知中心</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useSessionStore } from '@/stores/session'
import { alertsApi } from '@/api/alerts'
import { formatDateTime } from '@/utils/date'
import { NOTIFY_ROLES, LEVELS, NOTIF_TYPES } from '@/utils/constants'
import { CONFIG_RANGES } from '@/utils/rules'
import PageHeader from '@/components/PageHeader.vue'
import StatusTag from '@/components/StatusTag.vue'

const session = useSessionStore()
const router = useRouter()
const canManage = computed(() => session.hasPermission('alert:manage'))

const draft = ref([])
const reviewDaysBefore = ref(30)
const alertJobTime = ref('08:00')
const jobRuns = ref([])
const jobResult = ref({ visible: false, summary: null })
const runningJob = ref(false)

async function loadDraft() {
  try {
    const cfg = await alertsApi.config()
    draft.value = (cfg.rules || []).slice().sort((a, b) => a.sort_order - b.sort_order).map((r) => ({
      level: r.level,
      daysBefore: r.days_before,
      notifyRoles: r.notifyRoles || [],
      repeatMode: r.repeat_interval_days === 0 ? 'ONCE' : 'EVERY',
      repeatIntervalDays: r.repeat_interval_days || 1,
      enabled: !!r.enabled
    }))
    reviewDaysBefore.value = cfg.reviewDaysBefore || 30
    alertJobTime.value = cfg.alertJobTime || '08:00'
    jobRuns.value = (cfg.recentRuns || []).map((r) => ({ ...r, jobName: r.job_name, startedAt: r.started_at, finishedAt: r.finished_at, status: r.status, summary: safeParse(r.summary_json), errorMessage: r.error_message }))
  } catch { /* 加载失败保留原值 */ }
}
function safeParse(s) { try { return JSON.parse(s || '{}') } catch { return {} } }

function onRepeatModeChange(row) {
  if (row.repeatMode === 'ONCE') row.repeatIntervalDays = null
  else if (row.repeatIntervalDays === null || row.repeatIntervalDays === undefined) row.repeatIntervalDays = 1
}

const normalized = computed(() => draft.value.map((r) => ({
  level: r.level,
  days_before: r.level === 'EXPIRED' ? 0 : Number(r.daysBefore),
  notify_roles: [...r.notifyRoles],
  repeat_interval_days: r.repeatMode === 'EVERY' ? Number(r.repeatIntervalDays) : 0,
  enabled: r.level === 'EXPIRED' ? true : !!r.enabled
})))

const reviewDaysError = computed(() => {
  const v = Number(reviewDaysBefore.value)
  const { min, max } = CONFIG_RANGES.reviewDaysBefore
  if (!Number.isInteger(v) || v < min || v > max) return `复核提醒提前天数须为 ${min}–${max} 之间的整数，当前 ${reviewDaysBefore.value} 超出范围`
  return ''
})

const validationError = computed(() => {
  const enabled = normalized.value.filter((r) => r.enabled)
  if (!enabled.length) return '至少保留一个启用级别'
  for (const r of enabled) if (!r.notify_roles.length) return `${LEVELS[r.level] || r.level} 至少选择一个通知对象`
  // 按级别顺序校验（提醒 > 关注 > 警告 > 紧急），避免级别语义倒置
  const order = ['REMIND', 'ATTENTION', 'WARNING', 'URGENT']
  const normal = order.map((level) => normalized.value.find((r) => r.level === level))
  if (normal.some((r) => !r)) return '须完整配置提醒、关注、警告、紧急四个级别'
  for (let i = 1; i < normal.length; i++) {
    if (normal[i].days_before >= normal[i - 1].days_before) {
      return `级别顺序与提前天数须满足：提醒 > 关注 > 警告 > 紧急（如 60 > 30 > 14 > 7），当前 ${LEVELS[normal[i - 1].level]} ${normal[i - 1].days_before} 天不大于 ${LEVELS[normal[i].level]} ${normal[i].days_before} 天`
    }
  }
  if (reviewDaysError.value) return reviewDaysError.value
  return ''
})

async function saveRules() {
  if (validationError.value) { ElMessage.error('校验未通过：' + validationError.value); return }
  try {
    await alertsApi.saveRules({ rules: normalized.value, reviewDaysBefore: Number(reviewDaysBefore.value), alertJobTime: alertJobTime.value })
    ElMessage.success('预警规则已保存，变更已写入审计日志')
    await loadDraft()
  } catch (e) { ElMessage.error(e.message || '保存失败') }
}

function configMeta(key) {
  if (key === 'reviewDaysBefore') return `当前值：${reviewDaysBefore.value} 天`
  if (key === 'alertJobTime') return `当前值：${alertJobTime.value}`
  return ''
}
async function saveOther(key, value) {
  if (key === 'reviewDaysBefore' && reviewDaysError.value) { ElMessage.error(reviewDaysError.value); return }
  try {
    await alertsApi.saveRules({ rules: normalized.value, reviewDaysBefore: Number(reviewDaysBefore.value), alertJobTime: alertJobTime.value })
    ElMessage.success('配置已保存')
    await loadDraft()
  } catch (e) { ElMessage.error(e.message || '保存失败') }
}

async function runJob() {
  if (runningJob.value) return
  runningJob.value = true
  try {
    const result = await alertsApi.run()
    // 注意：成功结果中的 skipped 是“跳过的凭证数量”，只有锁重入时才返回布尔 true
    if (result.skipped === true) { ElMessage.warning(result.reason || '任务正在执行中'); return }
    if (result.error) {
      ElMessage.error('预警计算失败：' + result.error)
      await refreshRuns()
      return
    }
    const summary = `预警计算已完成：扫描 ${result.scanned ?? 0} · 生成 ${result.generated ?? 0} · 跳过 ${result.skipped ?? 0} · 失败 ${(result.failures || []).length}`
    ElMessage.success(summary)
    jobResult.value = { visible: true, summary: result }
    await refreshRuns()
  } catch (e) { ElMessage.error(e.message || '执行失败') } finally { runningJob.value = false }
}
async function refreshRuns() {
  try {
    const runs = await alertsApi.runs()
    jobRuns.value = (runs || []).map((r) => ({ ...r, jobName: r.job_name, startedAt: r.started_at, finishedAt: r.finished_at, status: r.status, summary: safeParse(r.summary_json), errorMessage: r.error_message }))
  } catch { /* 保留上次列表 */ }
}
function summaryText(s) {
  if (!s) return '—'
  return `扫描 ${s.scanned ?? '—'} · 生成 ${s.generated ?? '—'} · 跳过 ${s.skipped ?? '—'} · 失败 ${(s.failures || []).length}`
}
function breakdown(obj, labelMap) {
  const entries = Object.entries(obj || {})
  if (!entries.length) return '无'
  return entries.map(([k, v]) => `${labelMap[k] || k} ${v}`).join(' · ')
}
function goNotifications() { jobResult.value.visible = false; router.push('/notifications') }

onMounted(loadDraft)
</script>

<style scoped>
.repeat-cell,
.cfg-cell {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
</style>
