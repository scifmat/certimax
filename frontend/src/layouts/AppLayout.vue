<template>
  <div class="cm-layout">
    <!-- 左侧导航 -->
    <aside class="cm-sidebar">
      <div class="cm-logo">
        <img class="cm-logo-mark" :src="brand.resolvedLogo" :alt="brand.nameZh" @error="onLogoError" />
        <div class="cm-logo-text">
          <div class="cm-logo-brand">
            <span class="cm-logo-name" :title="brand.nameEn">{{ brand.nameEn }}</span>
          </div>
          <div class="cm-logo-sub" :title="brand.nameZh">{{ brand.nameZh }}</div>
        </div>
      </div>

      <el-scrollbar class="cm-menu-wrap">
        <el-menu
          :default-active="activeMenu"
          :default-openeds="systemOpen ? ['system'] : []"
          background-color="transparent"
          text-color="#b8c2d3"
          active-text-color="#ffffff"
          @select="onSelect"
        >
          <el-menu-item v-for="m in menus" :key="m.path" :index="m.path">
            <el-icon><component :is="m.icon" /></el-icon>
            <span>{{ m.label }}</span>
          </el-menu-item>
          <el-sub-menu v-if="systemMenus.length" index="system">
            <template #title>
              <el-icon><Setting /></el-icon>
              <span>系统管理</span>
            </template>
            <el-menu-item v-for="m in systemMenus" :key="m.path" :index="m.path">
              <el-icon><component :is="m.icon" /></el-icon>
              <span>{{ m.label }}</span>
            </el-menu-item>
          </el-sub-menu>
        </el-menu>
      </el-scrollbar>

      <div v-if="user" class="cm-sidebar-user">
        <div class="cm-sidebar-user-name" :title="sidebarUserName">{{ sidebarUserName }}</div>
        <div class="cm-sidebar-user-meta" :title="sidebarUserMeta">{{ sidebarUserMeta }}</div>
      </div>
    </aside>

    <!-- 右侧主区 -->
    <div class="cm-main">
      <header class="cm-topbar">
        <div class="cm-search">
          <el-input
            v-model="keyword"
            placeholder="搜索凭证名称 / 编号 / 归属人 / 平台名称"
            clearable
            @input="onSearchInput"
            @keyup.enter="doSearch"
            @clear="doSearch"
          >
            <template #prefix>
              <el-icon class="cm-search-icon" title="搜索凭证" @click="doSearch"><Search /></el-icon>
            </template>
          </el-input>
        </div>

        <div class="cm-topbar-right">
          <el-badge :value="unreadCount" :max="99" :hidden="!unreadCount">
            <el-button circle text title="站内通知" @click="openBell">
              <el-icon :size="18"><Bell /></el-icon>
            </el-button>
          </el-badge>

          <el-dropdown v-if="user" trigger="click" popper-class="cm-user-menu-popper" @command="onUserCommand">
            <button type="button" class="cm-user-chip" aria-label="用户菜单">
              <span class="cm-avatar">{{ avatarInitial(sidebarUserName, user?.account) }}</span>
              <span class="cm-user-name">{{ sidebarUserName }}</span>
              <el-tag size="small" effect="plain">{{ roleName }}</el-tag>
              <el-icon><ArrowDown /></el-icon>
            </button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="profile">个人中心</el-dropdown-item>
                <el-dropdown-item command="password">修改密码</el-dropdown-item>
                <el-dropdown-item command="logout" divided>退出登录</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>
      </header>

      <main class="cm-content">
        <router-view :key="$route.path" />
      </main>
    </div>

    <!-- 未读通知抽屉 -->
    <el-drawer v-model="bellVisible" title="未读通知" size="440px">
      <div v-if="!unreadList.length" class="cm-empty-tip">暂无未读通知</div>
      <div v-else class="cm-notif-list">
        <div v-for="n in unreadList" :key="n.id" class="cm-notif-item" @click="openNotification(n)">
          <div class="cm-notif-title">
            <StatusTag type="level" :value="n.level" />
            <span>{{ n.title }}</span>
          </div>
          <div class="cm-notif-body">{{ n.body }}</div>
          <div class="cm-notif-time">{{ formatDateTime(n.createdAt) }}</div>
        </div>
      </div>
      <template #footer>
        <el-button type="primary" plain @click="goNotifications">查看全部</el-button>
        <el-button :disabled="!unreadList.length" @click="markAll">全部已读</el-button>
      </template>
    </el-drawer>

    <!-- 个人中心 -->
    <el-dialog v-model="profileVisible" title="个人中心" width="480px">
      <div v-if="user" class="cm-kv">
        <div class="cm-k">姓名</div>
        <div class="cm-v">{{ user.name }}</div>
        <div class="cm-k">登录账号</div>
        <div class="cm-v cm-mono">{{ user.account }}</div>
        <div class="cm-k">所属部门</div>
        <div class="cm-v">{{ user.dept ? user.dept.name : '—' }}</div>
        <div class="cm-k">角色</div>
        <div class="cm-v">{{ roleName }}</div>
        <div class="cm-k">数据范围</div>
        <div class="cm-v">{{ scopeName }}</div>
        <div class="cm-k">最近登录</div>
        <div class="cm-v">{{ user.lastLoginAt ? formatDateTime(user.lastLoginAt) : '—' }}</div>
      </div>
      <el-alert
        type="info"
        :closable="false"
        show-icon
        style="margin-top: 16px"
        title="账号由系统管理员创建与维护，系统不提供用户注册与自助找回密码。"
      />
    </el-dialog>

    <!-- 修改本人密码 -->
    <el-dialog v-model="pwdVisible" title="修改本人密码" width="460px" destroy-on-close>
      <el-form ref="pwdFormRef" :model="pwdForm" :rules="pwdRules" label-width="110px">
        <el-form-item label="当前密码" prop="oldPassword">
          <el-input v-model="pwdForm.oldPassword" type="password" show-password autocomplete="off" />
        </el-form-item>
        <el-form-item label="新密码" prop="newPassword">
          <el-input v-model="pwdForm.newPassword" type="password" show-password autocomplete="off" />
        </el-form-item>
        <el-form-item label="确认新密码" prop="confirmPassword">
          <el-input v-model="pwdForm.confirmPassword" type="password" show-password autocomplete="off" />
        </el-form-item>
      </el-form>
      <div class="cm-muted cm-small">修改成功后所有会话立即失效，需要重新登录。</div>
      <template #footer>
        <el-button @click="pwdVisible = false">取消</el-button>
        <el-button type="primary" @click="submitPassword">确认修改</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import {
  HomeFilled, Document, RefreshRight, Bell, Switch, Setting, Search, ArrowDown,
  User, OfficeBuilding, Key, AlarmClock, Unlock, Tickets, FolderOpened
} from '@element-plus/icons-vue'
import { useSessionStore } from '@/stores/session'
import { useBrandStore } from '@/stores/brand'
import { notificationsApi } from '@/api/notifications'
import { formatDateTime } from '@/utils/date'
import { avatarInitial } from '@/utils/user-format'
import { validatePassword } from '@/utils/password-rules'
import StatusTag from '@/components/StatusTag.vue'

const session = useSessionStore() // 真实会话：用户、权限、退出；401 由全局拦截器处理
const brand = useBrandStore()
function onLogoError(e) {
  const img = e?.target
  if (img && img.src !== brand.defaultLogoUrl) img.src = brand.defaultLogoUrl
}
const route = useRoute()
const router = useRouter()

const user = computed(() => session.user)
const roleName = computed(() => session.roleName)
const scopeName = computed(() => session.scopeName)
// 姓名与角色名称相同或姓名为空时，第一行回退显示登录账号，避免两行重复或空洞
const sidebarUserName = computed(() => {
  const name = String(user.value?.name || '').trim()
  const account = String(user.value?.account || '').trim()
  if (name && name !== roleName.value) return name
  return account || name || '—'
})
const sidebarUserMeta = computed(() => `${roleName.value || '—'} · ${scopeName.value || '—'}`)

const allow = (perm) => [].concat(perm).some((p) => session.hasPermission(p))

// 菜单按权限显示：不同角色看到的菜单不同
const menus = computed(() =>
  [
    { path: '/dashboard', label: '工作台', icon: HomeFilled, perm: 'dashboard:view' },
    { path: '/credentials', label: '凭证台账', icon: Document, perm: 'credential:view' },
    { path: '/renewals', label: '续期任务', icon: RefreshRight, perm: 'renewal:view' },
    { path: '/notifications', label: '通知中心', icon: Bell, perm: 'notification:view' },
    { path: '/import-export', label: '导入导出', icon: Switch, perm: ['credential:import', 'credential:export'] }
  ].filter((m) => allow(m.perm))
)

const systemMenus = computed(() =>
  [
    { path: '/system/users', label: '系统用户管理', perm: 'user:manage', icon: User },
    { path: '/system/departments', label: '部门信息配置', perm: 'dept:manage', icon: OfficeBuilding },
    { path: '/system/roles', label: '角色权限配置', perm: 'role:manage', icon: Key },
    { path: '/system/alert-rules', label: '预警规则配置', perm: 'alert:manage', icon: AlarmClock },
    { path: '/system/secret-grants', label: '敏感信息授权', perm: 'secret:grant', icon: Unlock },
    { path: '/system/audit-logs', label: '审计日志查看', perm: 'audit:view', icon: Tickets },
    { path: '/system/backups', label: '数据备份管理', perm: 'backup:manage', icon: FolderOpened },
    { path: '/system/configs', label: '系统基础配置', perm: 'config:manage', icon: Setting }
  ].filter((m) => session.isSysAdmin && allow(m.perm))
)

const activeMenu = computed(() =>
  route.path.startsWith('/credentials') ? '/credentials'
    : route.path.startsWith('/import-export') ? '/import-export' : route.path)
const systemOpen = computed(() => route.path.startsWith('/system'))

function onSelect(index) {
  if (index !== route.path) router.push(index)
}

// ---------- 全局搜索 ----------
const keyword = ref('')
// 路由关键字变化时同步顶栏回显（含台账页清空筛选）
watch(() => route.query.keyword, (kw) => {
  const next = typeof kw === 'string' ? kw : ''
  if (next !== keyword.value) keyword.value = next
})
function onSearchInput() {
  if (!String(keyword.value || '').trim() && route.path === '/credentials' && route.query.keyword) {
    router.replace({ path: '/credentials', query: {} })
  }
}
function doSearch() {
  const kw = String(keyword.value || '').trim()
  if (!kw) {
    if (route.path === '/credentials' && route.query.keyword) {
      router.replace({ path: '/credentials', query: {} })
    }
    return
  }
  if (!session.hasPermission('credential:view')) {
    ElMessage.warning('当前角色没有查看凭证的权限')
    return
  }
  const target = { path: '/credentials', query: { keyword: kw } }
  if (route.path === '/credentials' && route.query.keyword === kw) {
    // 已在台账页且关键字未变时仍通知列表重新查询
    window.dispatchEvent(new CustomEvent('cm-global-search', { detail: kw }))
  } else if (route.path === '/credentials') {
    router.replace(target)
  } else {
    router.push(target)
  }
}

// ---------- 通知铃铛（真实接口 + 60 秒轮询）----------
const bellVisible = ref(false)
const unreadCount = ref(0)
const unreadList = ref([])

async function refreshUnread() {
  if (!session.isLoggedIn || session.mustChangePassword) return
  try {
    const [cnt, recent] = await Promise.all([notificationsApi.unreadCount(), notificationsApi.recent()])
    unreadCount.value = cnt.count || 0
    unreadList.value = recent || []
  } catch { /* 静默失败，下次轮询重试 */ }
}

function openBell() {
  bellVisible.value = true
  refreshUnread()
}
function goNotifications() {
  bellVisible.value = false
  router.push('/notifications')
}
async function markAll() {
  try { await notificationsApi.readAll(); ElMessage.success('已全部标记为已读'); refreshUnread() }
  catch (e) { ElMessage.error(e.message || '操作失败') }
}
async function openNotification(n) {
  try { await notificationsApi.read(n.id) } catch {}
  bellVisible.value = false
  if (n.link_type === 'CREDENTIAL' && n.credential_id) router.push(`/credentials/${n.credential_id}`)
  else if (n.link_type === 'TASK' && n.task_id) router.push({ path: '/renewals', query: { taskId: String(n.task_id) } })
  else if (n.link_type === 'TASK') router.push('/renewals')
  else router.push('/notifications')
  refreshUnread()
}

// ---------- 用户菜单 ----------
const profileVisible = ref(false)
const pwdVisible = ref(false)
const pwdFormRef = ref(null)
const pwdForm = ref({ oldPassword: '', newPassword: '', confirmPassword: '' })
const pwdRules = {
  oldPassword: [{ required: true, message: '请输入当前密码', trigger: 'blur' }],
  newPassword: [
    { required: true, message: '请输入新密码', trigger: 'blur' },
    {
      validator: (_r, v, cb) => {
        if (!v) return cb()
        const err = validatePassword(v, session.account)
        cb(err ? new Error(err) : undefined)
      },
      trigger: 'blur'
    }
  ],
  confirmPassword: [
    { required: true, message: '请再次输入新密码', trigger: 'blur' },
    {
      validator: (_r, v, cb) => {
        if (v !== pwdForm.value.newPassword) cb(new Error('两次输入的新密码不一致'))
        else cb()
      },
      trigger: 'blur'
    }
  ]
}

function onUserCommand(cmd) {
  if (cmd === 'profile') profileVisible.value = true
  else if (cmd === 'password') {
    pwdForm.value = { oldPassword: '', newPassword: '', confirmPassword: '' }
    pwdVisible.value = true
  } else if (cmd === 'logout') {
    session.logout().finally(() => router.replace('/login'))
  }
}

async function submitPassword() {
  if (!pwdFormRef.value) return
  const ok = await pwdFormRef.value.validate().catch(() => false)
  if (!ok) return
  try {
    await session.changePassword(pwdForm.value.oldPassword, pwdForm.value.newPassword, pwdForm.value.confirmPassword)
    pwdVisible.value = false
    ElMessage.success('密码已修改，所有会话已失效，请重新登录')
    router.replace('/login')
  } catch (e) {
    ElMessage.error(e.message || '修改失败，请重试')
  }
}

// ---------- 会话活动与过期检查 ----------
// 会话由后端 Cookie 维护，每次请求自动续期；401 由全局请求拦截器统一跳转登录。
// 未读数轮询同时充当轻量会话探活：会话失效时 401 会触发全局跳转。
let pollTimer = null
onMounted(() => {
  refreshUnread()
  pollTimer = setInterval(() => {
    if (!document.hidden) refreshUnread()
  }, 60000)
  document.addEventListener('visibilitychange', onVisibilityChange)
})

function onVisibilityChange() {
  if (!document.hidden) refreshUnread() // 恢复可见立即刷新一次
}

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisibilityChange)
  clearInterval(pollTimer)
})
</script>

<style scoped>
.cm-layout {
  display: flex;
  height: 100vh;
  overflow: hidden;
}

.cm-sidebar {
  width: 234px;
  flex-shrink: 0;
  background: var(--cm-sidebar-bg);
  color: #d6deea;
  display: flex;
  flex-direction: column;
}

.cm-logo {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 18px 16px 16px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}

.cm-logo-mark {
  width: 36px;
  height: 36px;
  border-radius: 8px;
  object-fit: cover;
  flex-shrink: 0;
}

.cm-logo-text {
  min-width: 0;
  flex: 1;
  overflow: hidden;
}

.cm-logo-brand {
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  min-width: 0;
}

.cm-logo-name {
  font-size: 15px;
  font-weight: 700;
  color: #fff;
  letter-spacing: 0.2px;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cm-logo-sub {
  font-size: 12px;
  color: #8fa0ba;
  margin-top: 5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cm-menu-wrap {
  flex: 1;
  padding-top: 8px;
}

:deep(.el-menu) {
  border-right: none;
}

:deep(.el-menu-item),
:deep(.el-sub-menu__title) {
  height: 44px;
  line-height: 44px;
  margin: 2px 8px;
  border-radius: 6px;
}

:deep(.el-menu-item.is-active) {
  background: var(--cm-sidebar-active) !important;
}

:deep(.el-menu-item:hover),
:deep(.el-sub-menu__title:hover) {
  background: var(--cm-sidebar-hover) !important;
}

:deep(.el-sub-menu .el-menu-item) {
  min-width: 0;
  padding-left: 32px !important;
  white-space: nowrap;
  display: flex;
  align-items: center;
}

:deep(.el-sub-menu .el-menu-item .el-icon) {
  font-size: 14px;
  margin-right: 6px;
  color: #8fa0ba;
  flex-shrink: 0;
}

:deep(.el-sub-menu .el-menu-item.is-active .el-icon) {
  color: #ffffff;
}

.cm-sidebar-user {
  padding: 12px 16px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.cm-sidebar-user-name {
  color: #fff;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cm-sidebar-user-meta {
  font-size: 12px;
  color: #8fa0ba;
  margin-top: 2px;
  line-height: 1.5;
  white-space: normal;
  overflow-wrap: anywhere;
}

.cm-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.cm-topbar {
  height: 56px;
  background: #fff;
  border-bottom: 1px solid var(--cm-border);
  display: flex;
  align-items: center;
  padding: 0 16px;
  gap: 16px;
  flex-shrink: 0;
}

.cm-search {
  width: 340px;
}

.cm-search-icon {
  cursor: pointer;
  color: #8a94a3;
}

.cm-search-icon:hover {
  color: var(--cm-primary);
}

.cm-topbar-right {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 12px;
}

.cm-user-chip {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  color: var(--cm-text);
  min-height: 36px;
  padding: 4px 8px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  font: inherit;
  line-height: 1;
  white-space: nowrap;
}

.cm-user-chip:hover,
.cm-user-chip:focus-visible {
  background: var(--cm-primary-soft);
  border-color: var(--cm-border);
  outline: none;
}

.cm-user-chip > * {
  pointer-events: none;
}

/* 低分辨率下用户菜单自适应滚动并翻转定位，不把选项挤出视口 */
:global(.cm-user-menu-popper) {
  max-height: calc(100vh - 72px);
  overflow-y: auto;
}

.cm-avatar {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--cm-primary);
  color: #fff;
  font-size: 13px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.cm-content {
  flex: 1;
  overflow: auto;
  padding: 16px;
}

.cm-notif-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.cm-notif-item {
  border: 1px solid var(--cm-border);
  border-radius: 6px;
  padding: 10px 12px;
  cursor: pointer;
  transition: background 0.15s;
}

.cm-notif-item:hover {
  background: #f6f8fb;
}

.cm-notif-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  margin-bottom: 6px;
}

.cm-notif-body {
  font-size: 12px;
  line-height: 1.6;
  color: var(--cm-text-secondary);
  white-space: pre-line;
}

.cm-notif-time {
  font-size: 12px;
  color: #9aa4b2;
  margin-top: 6px;
}
</style>
