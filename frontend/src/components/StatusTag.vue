<template>
  <el-tag :type="elType" :effect="effect" size="small" :class="['cm-status-tag', cls]">{{ text }}</el-tag>
</template>

<script setup>
import { computed } from 'vue'

// 统一的状态标签：type 指定枚举族，value 为枚举值
const props = defineProps({
  type: { type: String, required: true }, // credential | task | level | notifType | user | employment | trigger | backup | result
  value: { type: String, required: true },
  effect: { type: String, default: 'light' }
})

const MAP = {
  // 凭证显示状态（优先级：已归档 > 已过期 > 续期中 > 即将到期 > 正常）
  credential: {
    NORMAL: ['正常', 'success'],
    EXPIRING: ['即将到期', 'warning'],
    RENEWING: ['续期中', 'primary'],
    EXPIRED: ['已过期', 'danger'],
    ARCHIVED: ['已归档', 'info']
  },
  task: {
    PENDING: ['待处理', 'info'],
    IN_PROGRESS: ['进行中', 'primary'],
    PENDING_VERIFY: ['待验证', 'warning'],
    COMPLETED: ['已完成', 'success'],
    CANCELLED: ['已取消', 'info']
  },
  level: {
    REMIND: ['提醒', 'info'],
    ATTENTION: ['关注', 'primary'],
    WARNING: ['警告', 'warning'],
    URGENT: ['紧急', 'danger'],
    EXPIRED: ['已过期', 'danger'],
    INFO: ['信息', 'info']
  },
  notifType: {
    EXPIRY: ['到期预警', 'primary'],
    REVIEW: ['复核提醒', 'warning'],
    RENEWAL: ['续期任务', 'info'],
    SYSTEM: ['系统消息', 'info']
  },
  user: { ENABLED: ['启用', 'success'], DISABLED: ['禁用', 'danger'] },
  employment: { ACTIVE: ['在职', 'success'], LEFT: ['离职', 'danger'] },
  trigger: { MANUAL: ['手动发起', 'info'], ALERT: ['预警触发', 'warning'], REVIEW: ['定期复核触发', 'primary'] },
  backup: { SUCCESS: ['成功', 'success'], FAILED: ['失败', 'danger'], RUNNING: ['进行中', 'primary'] },
  result: { SUCCESS: ['成功', 'success'], FAIL: ['失败', 'danger'] }
}

const entry = computed(() => (MAP[props.type] || {})[props.value] || [props.value, 'info'])
const text = computed(() => entry.value[0])
const elType = computed(() => entry.value[1])
const cls = computed(() => `is-${props.type}-${props.value}`.toLowerCase())
</script>

<style scoped>
.cm-status-tag.is-level-urgent {
  --el-tag-bg-color: #fdeee6;
  --el-tag-text-color: #c2410c;
  --el-tag-border-color: #f7c9b0;
}
</style>
