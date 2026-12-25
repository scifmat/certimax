<template>
  <div>
    <PageHeader title="敏感信息查看权限" subtitle="平台账号密码、CA PIN 等敏感信息默认脱敏，查看明文按授权策略控制并全程审计">
      <template #actions>
        <el-button type="primary" @click="openUserGrant">新增补充授权</el-button>
      </template>
    </PageHeader>

    <el-alert type="info" :closable="false" show-icon style="margin-bottom: 12px"
      title="生效规则 = 用户所属角色已授权 或 用户被单独授权">
      <div>超级管理员默认允许查看明文（仍需二次确认本人密码、写审计、受查看限流与 30 秒自动遮罩）；其他角色需角色授权或用户补充授权，本页授权仅影响敏感信息查看，不扩大系统管理权限；授权与取消授权写审计日志（记录操作人、对象、原因）。</div>
    </el-alert>

    <div class="cm-card" style="margin-bottom: 12px">
      <div class="cm-section-title">角色授权</div>
      <el-table :data="roles" border v-loading="loading">
        <el-table-column label="角色" min-width="180"><template #default="{ row }"><span>{{ row.name }}</span><el-tag v-if="row.is_locked" size="small" type="warning" effect="plain" style="margin-left:6px">锁定</el-tag></template></el-table-column>
        <el-table-column label="是否已授权" width="130"><template #default="{ row }"><el-tag size="small" :type="(row.is_locked || isRoleGranted(row)) ? 'success' : 'info'" effect="plain">{{ row.is_locked ? '超管默认允许' : (isRoleGranted(row) ? '已授权' : '未授权') }}</el-tag></template></el-table-column>
        <el-table-column label="操作" width="180" fixed="right">
          <template #default="{ row }">
            <el-button v-if="!isRoleGranted(row)" link type="primary" size="small" :disabled="!!row.is_locked" @click="openRoleGrant(row)">授权</el-button>
            <el-button v-else link type="danger" size="small" :disabled="!!row.is_locked" @click="revokeRole(row)">取消授权</el-button>
          </template>
        </el-table-column>
      </el-table>
      <div class="cm-muted cm-small" style="margin-top:8px">系统管理员角色已锁定，不可通过本页修改（避免绕过锁定）。</div>
    </div>

    <div class="cm-card" style="margin-bottom: 12px">
      <div class="cm-section-title">用户补充授权</div>
      <el-table :data="userGrants" border empty-text="暂无用户级补充授权">
        <el-table-column label="用户" width="140"><template #default="{ row }">{{ row.name }}</template></el-table-column>
        <el-table-column label="账号" width="140"><template #default="{ row }"><span class="cm-mono">{{ row.login_account }}</span></template></el-table-column>
        <el-table-column label="授权原因" min-width="240"><template #default="{ row }">{{ row.reason }}</template></el-table-column>
        <el-table-column label="时间" width="170"><template #default="{ row }">{{ formatDateTime(row.created_at) }}</template></el-table-column>
        <el-table-column label="操作" width="140" fixed="right"><template #default="{ row }"><el-button link type="danger" size="small" @click="revokeUser(row)">取消补充授权</el-button></template></el-table-column>
      </el-table>
    </div>

    <div class="cm-card">
      <div class="cm-section-title">最近 30 天敏感信息查看记录</div>
      <el-table :data="recentViews" border size="small" empty-text="最近 30 天没有敏感信息查看记录">
        <el-table-column label="时间" width="170"><template #default="{ row }">{{ formatDateTime(row.created_at) }}</template></el-table-column>
        <el-table-column label="操作人" width="180"><template #default="{ row }">{{ row.actor_account || 'system' }}</template></el-table-column>
        <el-table-column label="凭证" min-width="200" show-overflow-tooltip><template #default="{ row }">{{ row.credentialLabel || `凭证 #${row.credential_id}` }}</template></el-table-column>
        <el-table-column label="敏感信息类型" width="150"><template #default="{ row }">{{ row.secretTypeLabel || SECRET_TYPES[row.secretType] || row.secretType || '—' }}</template></el-table-column>
        <el-table-column label="结果" width="100"><template #default="{ row }">{{ row.resultLabel || row.result }}</template></el-table-column>
      </el-table>
    </div>

    <el-dialog v-model="roleGrant.visible" title="角色授权" width="480px" destroy-on-close>
      <div class="cm-muted cm-small" style="margin-bottom: 12px">目标角色：{{ roleGrant.role ? roleGrant.role.name : '—' }}。授权后该角色下所有用户均可查看明文（查看仍需二次确认并写审计）。</div>
      <el-form label-width="90px">
        <el-form-item label="授权原因" required><el-input v-model="roleGrant.reason" type="textarea" :rows="3" maxlength="200" show-word-limit placeholder="请填写授权原因" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="roleGrant.visible = false">取消</el-button><el-button type="primary" @click="submitRoleGrant">确认授权</el-button></template>
    </el-dialog>

    <el-dialog v-model="userGrant.visible" title="新增补充授权" width="520px" destroy-on-close>
      <el-form label-width="110px">
        <el-form-item label="选择用户" required>
          <el-select v-model="userGrant.userId" filterable placeholder="请选择用户" style="width: 100%">
            <el-option v-for="u in candidateUsers" :key="u.id" :value="u.id" :label="formatUserName(u)" />
          </el-select>
        </el-form-item>
        <el-form-item label="授权原因" required><el-input v-model="userGrant.reason" type="textarea" :rows="3" maxlength="200" show-word-limit placeholder="请填写授权原因" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="userGrant.visible = false">取消</el-button><el-button type="primary" @click="submitUserGrant">确认授权</el-button></template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, h } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useSessionStore } from '@/stores/session'
import { grantsApi } from '@/api/secret-grants'
import { rolesApi } from '@/api/roles'
import { usersApi } from '@/api/users'
import { SECRET_TYPES } from '@/utils/constants'
import { formatUserName } from '@/utils/user-format'
import { formatDateTime } from '@/utils/date'
import PageHeader from '@/components/PageHeader.vue'
import StatusTag from '@/components/StatusTag.vue'

const session = useSessionStore()
const roles = ref([])
const userGrants = ref([])
const recentViews = ref([])
const allUsers = ref([])
const loading = ref(false)

const roleGrant = ref({ visible: false, role: null, reason: '' })
const userGrant = ref({ visible: false, userId: null, reason: '' })

const isRoleGranted = (role) => (role.permissions || []).includes('secret:view')
const candidateUsers = computed(() => allUsers.value.filter((u) => !userGrants.value.some((g) => g.user_id === u.id)))

async function load() {
  loading.value = true
  try {
    const grants = await grantsApi.list()
    userGrants.value = grants.userGrants || []
    recentViews.value = grants.recentViews || []
    // 辅助列表仅在具备对应管理权限时加载，避免任一接口 403 拖垮整个授权页
    const [roleList, userList] = await Promise.all([
      session.hasPermission('role:manage') ? rolesApi.list() : Promise.resolve([]),
      session.hasPermission('user:manage') ? usersApi.list() : Promise.resolve([])
    ])
    roles.value = Array.isArray(roleList) ? roleList : []
    allUsers.value = Array.isArray(userList) ? userList : []
  } catch (e) { ElMessage.error(e.message || '加载失败') } finally { loading.value = false }
}
onMounted(load)

function openRoleGrant(role) { roleGrant.value = { visible: true, role, reason: '' } }
async function submitRoleGrant() {
  if (!roleGrant.value.reason.trim()) { ElMessage.warning('请填写授权原因'); return }
  try {
    await grantsApi.set({ type: 'ROLE', targetId: roleGrant.value.role.id, grant: true, reason: roleGrant.value.reason })
    ElMessage.success('角色授权成功'); roleGrant.value.visible = false; load()
  } catch (e) { ElMessage.error(e.message || '授权失败') }
}
async function revokeRole(role) {
  try {
    const { value } = await ElMessageBox.prompt(() => h('div', [
      h('div', `取消角色「${role.name}」的查看授权？取消后该角色所有用户将立即失去明文查看权限。`),
      h('div', { style: 'margin-top:8px;font-weight:600' }, '取消授权原因（必填）')
    ]), '取消角色授权', {
      type: 'warning', confirmButtonText: '取消授权', cancelButtonText: '返回',
      inputPlaceholder: '请输入取消授权原因', maxlength: 200,
      inputValidator: (v) => (v && v.trim() ? true : '请填写取消授权原因')
    })
    await grantsApi.set({ type: 'ROLE', targetId: role.id, grant: false, reason: value.trim() })
    ElMessage.success('已取消角色授权'); load()
  } catch (e) {
    if (e === 'cancel' || e === 'close') return
    ElMessage.error(e.message || '取消授权失败')
  }
}
function openUserGrant() { userGrant.value = { visible: true, userId: null, reason: '' } }
async function submitUserGrant() {
  if (!userGrant.value.userId) { ElMessage.warning('请选择用户'); return }
  if (!userGrant.value.reason.trim()) { ElMessage.warning('请填写授权原因'); return }
  try {
    await grantsApi.set({ type: 'USER', targetId: userGrant.value.userId, grant: true, reason: userGrant.value.reason })
    ElMessage.success('补充授权成功'); userGrant.value.visible = false; load()
  } catch (e) { ElMessage.error(e.message || '授权失败') }
}
async function revokeUser(grant) {
  try {
    const { value } = await ElMessageBox.prompt(() => h('div', [
      h('div', `取消「${grant.name}」的补充授权？`),
      h('div', { style: 'margin-top:8px;font-weight:600' }, '取消授权原因（必填）')
    ]), '取消补充授权', {
      type: 'warning', confirmButtonText: '取消授权', cancelButtonText: '返回',
      inputPlaceholder: '请输入取消授权原因', maxlength: 200,
      inputValidator: (v) => (v && v.trim() ? true : '请填写取消授权原因')
    })
    await grantsApi.set({ type: 'USER', targetId: grant.user_id, grant: false, reason: value.trim() })
    ElMessage.success('已取消补充授权'); load()
  } catch (e) {
    if (e === 'cancel' || e === 'close') return
    ElMessage.error(e.message || '取消授权失败')
  }
}
</script>
