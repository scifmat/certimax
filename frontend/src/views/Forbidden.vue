<template>
  <div class="cm-card" style="max-width: 520px; margin: 48px auto; text-align: center">
    <el-icon :size="48" class="cm-warning-text"><Lock /></el-icon>
    <h2 style="margin: 12px 0 8px">无权限访问该页面</h2>
    <p class="cm-muted">当前角色缺少访问该页面所需的权限码，或该页面不在您的数据范围内。</p>
    <p v-if="session.user" class="cm-muted cm-small">
      当前账号：{{ session.name }}（{{ session.roleName }}）
    </p>
    <el-button type="primary" @click="$router.push('/dashboard')">返回工作台</el-button>
  </div>
</template>

<script setup>
import { Lock } from '@element-plus/icons-vue'
import { useSessionStore } from '@/stores/session'

const session = useSessionStore()
</script>
