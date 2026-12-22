<template>
  <div>
    <PageHeader title="用户管理" subtitle="账号由系统管理员创建与维护，忘记密码由系统管理员重置">
      <template #actions>
        <el-button type="primary" :disabled="!canManage" @click="openCreate"><el-icon><Plus /></el-icon><span>新建用户</span></el-button>
      </template>
    </PageHeader>

    <el-alert type="info" :closable="false" show-icon style="margin-bottom: 12px"
      title="系统保证至少保留一个启用状态的超级管理员，禁止删除或禁用最后一个">
      <div>账号只能禁用或标记离职，不做物理删除；禁用、离职、改角色、改部门、重置密码、超管标记均写审计日志。</div>
    </el-alert>

    <div class="cm-filter-card">
      <el-form :inline="true" :model="filters" label-width="76px">
        <el-form-item label="关键字"><el-input v-model="filters.keyword" placeholder="姓名 / 账号 / 工号" clearable style="width: 200px" /></el-form-item>
        <el-form-item label="角色">
          <el-select v-model="filters.roleId" clearable placeholder="全部角色" style="width: 150px">
            <el-option v-for="r in roles" :key="r.id" :value="r.id" :label="r.name" />
          </el-select>
        </el-form-item>
        <el-form-item label="所属部门">
          <el-select v-model="filters.deptId" clearable placeholder="全部部门" style="width: 180px">
            <el-option v-for="d in deptOptions" :key="d.id" :value="d.id" :label="d.label" />
          </el-select>
        </el-form-item>
        <el-form-item label="状态">
          <el-select v-model="filters.status" clearable placeholder="全部状态" style="width: 120px">
            <el-option label="启用" value="ENABLED" /><el-option label="禁用" value="DISABLED" />
          </el-select>
        </el-form-item>
        <el-form-item><el-button @click="resetFilters">重置</el-button></el-form-item>
      </el-form>
    </div>

    <div class="cm-card">
      <div class="cm-toolbar" style="margin-bottom: 8px">
        <span class="cm-muted cm-small">共 {{ rows.length }} 个用户：启用 {{ countBy('ENABLED') }} · 禁用 {{ countBy('DISABLED') }} · 离职 {{ rows.filter((u) => u.employmentStatus === 'LEFT').length }}</span>
        <div class="cm-toolbar-right"><span class="cm-muted cm-small">禁用/离职前须先改派未关闭的续期任务</span></div>
      </div>
      <el-table :data="rows" border v-loading="loading" empty-text="没有符合条件的用户">
        <el-table-column label="姓名" prop="name" min-width="100" fixed="left" />
        <el-table-column label="登录账号" min-width="110"><template #default="{ row }"><span class="cm-mono">{{ row.account }}</span></template></el-table-column>
        <el-table-column label="角色" min-width="110"><template #default="{ row }">{{ roleNameOf(row.roleId) }}</template></el-table-column>
        <el-table-column label="所属部门" min-width="120"><template #default="{ row }">{{ deptName(row.deptId) }}</template></el-table-column>
        <el-table-column label="工号" width="100"><template #default="{ row }">{{ row.employeeNo || '—' }}</template></el-table-column>
        <el-table-column label="状态" width="130">
          <template #default="{ row }"><StatusTag type="user" :value="row.status" /><el-tag v-if="isLocked(row)" size="small" type="warning" style="margin-left:4px">锁定中</el-tag></template>
        </el-table-column>
        <el-table-column label="在职" width="90"><template #default="{ row }"><StatusTag type="employment" :value="row.employmentStatus" /></template></el-table-column>
        <el-table-column label="超级管理员" width="110"><template #default="{ row }"><el-tag v-if="row.isSuperAdmin" size="small" type="warning" effect="plain">是</el-tag><span v-else class="cm-muted">—</span></template></el-table-column>
        <el-table-column label="最近登录" width="150"><template #default="{ row }"><span v-if="row.lastLoginAt">{{ formatDateTime(row.lastLoginAt) }}</span><span v-else class="cm-muted">从未登录</span></template></el-table-column>
        <el-table-column label="操作" width="230" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" :disabled="!canManage" @click="openEdit(row)">编辑</el-button>
            <el-button link type="primary" size="small" :disabled="!canManage" @click="confirmReset(row)">重置密码</el-button>
            <el-dropdown trigger="click" @command="(cmd) => onCommand(cmd, row)">
              <el-button link type="primary" size="small">更多<el-icon class="el-icon--right"><ArrowDown /></el-icon></el-button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item v-if="row.employmentStatus !== 'LEFT'" command="toggle" :disabled="!canManage">{{ row.status === 'ENABLED' ? '禁用' : '启用' }}</el-dropdown-item>
                  <el-dropdown-item v-else command="restore" :disabled="!canManage">恢复在职并启用</el-dropdown-item>
                  <el-dropdown-item command="left" :disabled="!canManage || row.employmentStatus === 'LEFT'">标记离职</el-dropdown-item>
                  <el-dropdown-item command="sync" :disabled="!canManage">同步名下凭证部门</el-dropdown-item>
                  <el-dropdown-item v-if="isSuperViewer" command="super" divided :disabled="!canManage">{{ row.isSuperAdmin ? '取消超级管理员' : '授予超级管理员' }}</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <el-dialog v-model="createVisible" title="新建用户" width="560px" destroy-on-close>
      <el-form ref="createFormRef" :model="createForm" :rules="createRules" label-width="110px">
        <el-form-item label="姓名" prop="name"><el-input v-model="createForm.name" maxlength="50" show-word-limit /></el-form-item>
        <el-form-item label="登录账号" prop="account"><el-input v-model="createForm.account" placeholder="4–32 位小写字母、数字、点或连字符" /></el-form-item>
        <el-form-item label="初始密码" prop="password">
          <div style="display:flex;gap:8px;width:100%">
            <el-input v-model="createForm.password" type="password" show-password autocomplete="off" />
            <el-button @click="fillRandomPassword">生成随机密码</el-button>
          </div>
        </el-form-item>
        <el-form-item label="角色" prop="roleId">
          <el-select v-model="createForm.roleId" style="width:100%"><el-option v-for="r in roles" :key="r.id" :value="r.id" :label="`${r.name}（${r.code}）`" /></el-select>
        </el-form-item>
        <el-form-item label="所属部门" prop="deptId">
          <el-select v-model="createForm.deptId" style="width:100%"><el-option v-for="d in deptOptions" :key="d.id" :value="d.id" :label="d.label" /></el-select>
        </el-form-item>
        <el-form-item label="工号"><el-input v-model="createForm.employeeNo" maxlength="32" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="createVisible = false">取消</el-button><el-button type="primary" @click="submitCreate">创建</el-button></template>
    </el-dialog>

    <el-dialog v-model="editVisible" title="编辑用户" width="520px" destroy-on-close>
      <el-form ref="editFormRef" :model="editForm" :rules="editRules" label-width="110px">
        <el-form-item label="登录账号"><span class="cm-mono">{{ editForm.account }}</span><span class="cm-muted cm-small" style="margin-left:8px">创建后不可修改</span></el-form-item>
        <el-form-item label="姓名" prop="name"><el-input v-model="editForm.name" maxlength="50" /></el-form-item>
        <el-form-item label="工号"><el-input v-model="editForm.employeeNo" maxlength="32" /></el-form-item>
        <el-form-item label="角色" prop="roleId"><el-select v-model="editForm.roleId" style="width:100%"><el-option v-for="r in roles" :key="r.id" :value="r.id" :label="`${r.name}（${r.code}）`" /></el-select></el-form-item>
        <el-form-item label="所属部门" prop="deptId"><el-select v-model="editForm.deptId" style="width:100%"><el-option v-for="d in deptOptions" :key="d.id" :value="d.id" :label="d.label" /></el-select></el-form-item>
      </el-form>
      <template #footer><el-button @click="editVisible = false">取消</el-button><el-button type="primary" @click="submitEdit">保存</el-button></template>
    </el-dialog>

    <el-dialog v-model="pwdResult.visible" title="临时密码已生成" width="520px">
      <el-alert type="warning" :closable="false" show-icon title="请线下转交；用户下次登录必须修改密码" />
      <div class="cm-kv" style="margin-top:16px"><div class="cm-k">用户</div><div class="cm-v">{{ pwdResult.name }}（{{ pwdResult.account }}）</div><div class="cm-k">临时密码</div><div class="cm-v cm-mono" style="font-size:16px;font-weight:600">{{ pwdResult.temp }}</div></div>
      <template #footer><el-button @click="copyTempPassword">复制</el-button><el-button type="primary" @click="pwdResult.visible = false">我已转交</el-button></template>
    </el-dialog>

    <el-dialog v-model="blocked.visible" title="操作被拒绝" width="620px">
      <el-alert type="error" :closable="false" show-icon :title="blocked.message" />
      <div class="cm-muted cm-small" style="margin:12px 0 8px">该用户当前有 {{ blockedTasks.length }} 个未关闭的续期任务，必须先改派：</div>
      <el-table :data="blockedTasks" border size="small">
        <el-table-column label="任务编号" prop="id" width="90" />
        <el-table-column label="关联凭证" min-width="200"><template #default="{ row }">{{ credentialNameOf(row.credentialId) }}</template></el-table-column>
        <el-table-column label="状态" width="100"><template #default="{ row }"><StatusTag type="task" :value="row.status" /></template></el-table-column>
        <el-table-column label="期望完成" width="130"><template #default="{ row }"><span :class="{ 'cm-danger-text': row.dueDate < todayLocal() }">{{ row.dueDate }}</span></template></el-table-column>
      </el-table>
      <template #footer><el-button @click="blocked.visible = false">暂不处理</el-button><el-button type="primary" @click="openReassign">改派未关闭任务</el-button></template>
    </el-dialog>

    <el-dialog v-model="reassign.visible" title="改派未关闭的续期任务" width="760px" destroy-on-close>
      <div class="cm-toolbar" style="margin-bottom:8px">
        <span class="cm-muted cm-small">统一指定新经办人</span>
        <el-select v-model="reassign.bulk" clearable placeholder="选择用户" size="small" style="width:220px"><el-option v-for="u in assigneeOptions" :key="u.id" :value="u.id" :label="u.label" /></el-select>
        <el-button size="small" :disabled="!reassign.bulk" @click="applyBulk">应用到全部任务</el-button>
      </div>
      <el-table :data="reassignTasks" border size="small" empty-text="该用户没有未关闭的续期任务">
        <el-table-column label="任务编号" prop="id" width="90" />
        <el-table-column label="关联凭证" min-width="180"><template #default="{ row }">{{ credentialNameOf(row.credentialId) }}</template></el-table-column>
        <el-table-column label="状态" width="100"><template #default="{ row }"><StatusTag type="task" :value="row.status" /></template></el-table-column>
        <el-table-column label="期望完成" width="130"><template #default="{ row }">{{ row.dueDate }}</template></el-table-column>
        <el-table-column label="新经办人" min-width="220"><template #default="{ row }"><el-select v-model="reassign.picks[row.id]" style="width:100%"><el-option v-for="u in assigneeOptions" :key="u.id" :value="u.id" :label="u.label" /></el-select></template></el-table-column>
      </el-table>
      <template #footer><el-button @click="reassign.visible = false">取消</el-button><el-button type="primary" :disabled="!reassignTasks.length" @click="submitReassign">确认改派</el-button></template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useSessionStore } from '@/stores/session'
import { usersApi } from '@/api/users'
import { rolesApi } from '@/api/roles'
import { departmentsApi } from '@/api/departments'
import { credentialsApi } from '@/api/credentials'
import { renewalsApi } from '@/api/renewals'
import { todayLocal, formatDateTime } from '@/utils/date'
import { validatePassword } from '@/utils/password-rules'
import PageHeader from '@/components/PageHeader.vue'
import StatusTag from '@/components/StatusTag.vue'

const session = useSessionStore()
const canManage = computed(() => session.hasPermission('user:manage'))
const isSuperViewer = computed(() => !!session.isSuperAdmin)
const loading = ref(false)
const roles = ref([])
const deptTree = ref([])
const users = ref([])
const credentials = ref([])

const mapUser = (u) => ({
  id: u.id, name: u.name, account: u.login_account, roleId: u.role_id, deptId: u.dept_id,
  employeeNo: u.employee_no, isSuperAdmin: !!u.is_super_admin, status: u.status,
  employmentStatus: u.employment_status, lockedUntil: u.locked_until,
  lastLoginAt: u.last_login_at
})
const filters = reactive({ keyword: '', roleId: '', deptId: '', status: '' })
function resetFilters() { Object.assign(filters, { keyword: '', roleId: '', deptId: '', status: '' }) }

function flattenDepts(nodes, depth = 0, out = []) {
  for (const n of nodes) {
    out.push({ id: n.id, label: `${'　'.repeat(depth)}${depth ? '└ ' : ''}${n.name}` })
    if (n.children?.length) flattenDepts(n.children, depth + 1, out)
  }
  return out
}
const deptOptions = computed(() => flattenDepts(deptTree.value))
const deptName = (id) => deptTree.value.find((d) => d.id === id)?.name || '—'
const rows = computed(() => {
  const kw = filters.keyword.trim().toLowerCase()
  return users.value.filter((u) => {
    if (kw && ![u.name, u.account, u.employeeNo].some((v) => String(v || '').toLowerCase().includes(kw))) return false
    if (filters.roleId && u.roleId !== filters.roleId) return false
    if (filters.deptId && u.deptId !== filters.deptId) return false
    if (filters.status && u.status !== filters.status) return false
    return true
  })
})
const countBy = (status) => rows.value.filter((u) => u.status === status).length
const roleNameOf = (id) => roles.value.find((r) => r.id === id)?.name || '—'
const credentialNameOf = (id) => credentials.value.find((c) => c.id === id)?.name || `凭证 #${id}`
const isLocked = (u) => !!u.lockedUntil && new Date(u.lockedUntil).getTime() > Date.now()
const ownedCredentials = (userId) => credentials.value.filter((c) => c.owner_user_id === userId)

async function loadData() {
  loading.value = true
  try {
    const [us, rs, ds, cs] = await Promise.all([usersApi.list(), rolesApi.list(), departmentsApi.tree(), credentialsApi.list({ pageSize: 100 })])
    users.value = (us || []).map(mapUser)
    roles.value = rs || []
    deptTree.value = ds || []
    credentials.value = cs?.items || []
  } catch (e) { ElMessage.error(e.message || '加载失败') } finally { loading.value = false }
}
onMounted(loadData)

// ---------- 新建 ----------
const createVisible = ref(false)
const createFormRef = ref(null)
const createForm = ref({ name: '', account: '', password: '', roleId: '', deptId: '', employeeNo: '' })
const createRules = {
  name: [{ required: true, message: '请输入姓名', trigger: 'blur' }],
  account: [{ required: true, message: '请输入登录账号', trigger: 'blur' }, {
    validator: (_r, v, cb) => {
      if (!v) return cb()
      if (!/^[a-z0-9_.-]{4,32}$/.test(String(v).trim())) return cb(new Error('登录账号需为 4–32 位小写字母、数字、点或连字符'))
      if (users.value.some((u) => u.account === String(v).trim().toLowerCase())) return cb(new Error('登录账号已存在'))
      cb()
    }, trigger: 'blur'
  }],
  password: [{ required: true, message: '请输入初始密码', trigger: 'blur' }, {
    validator: (_r, v, cb) => { const err = v ? validatePassword(v, createForm.value.account) : null; cb(err ? new Error(err) : undefined) }, trigger: 'blur'
  }],
  roleId: [{ required: true, message: '请选择角色', trigger: 'change' }],
  deptId: [{ required: true, message: '请选择所属部门', trigger: 'change' }]
}
function genPassword() {
  const pick = (s, n) => Array.from({ length: n }, () => s[Math.floor(Math.random() * s.length)]).join('')
  for (let i = 0; i < 8; i++) {
    const chars = [pick('ABCDEFGHJKLMNPQRSTUVWXYZ', 2), pick('abcdefghijkmnpqrstuvwxyz', 3), pick('23456789', 3), pick('!@#$%&*', 2)].join('').split('')
    for (let j = chars.length - 1; j > 0; j--) { const k = Math.floor(Math.random() * (j + 1)); [chars[j], chars[k]] = [chars[k], chars[j]] }
    const pwd = chars.join('')
    if (!validatePassword(pwd, createForm.value.account)) return pwd
  }
  return 'Tmp@Pass2026!'
}
function fillRandomPassword() { createForm.value.password = genPassword(); createFormRef.value?.validateField('password').catch(() => {}) }
function openCreate() { createForm.value = { name: '', account: '', password: '', roleId: '', deptId: '', employeeNo: '' }; createVisible.value = true }
async function submitCreate() {
  if (!createFormRef.value) return
  if (!(await createFormRef.value.validate().catch(() => false))) return
  const f = createForm.value
  try {
    await usersApi.create({ login_account: f.account, name: f.name, password: f.password, role_id: f.roleId, dept_id: f.deptId, employee_no: f.employeeNo })
    createVisible.value = false
    ElMessage.success('用户已创建，首次登录必须修改密码')
    await loadData()
  } catch (e) { ElMessage.error(e.message || '创建失败') }
}

// ---------- 编辑 ----------
const editVisible = ref(false)
const editFormRef = ref(null)
const editForm = ref({ id: null, account: '', name: '', employeeNo: '', roleId: '', deptId: '' })
const editRules = { name: [{ required: true, message: '请输入姓名', trigger: 'blur' }], roleId: [{ required: true, trigger: 'change' }], deptId: [{ required: true, trigger: 'change' }] }
function openEdit(row) { editForm.value = { id: row.id, account: row.account, name: row.name, employeeNo: row.employeeNo || '', roleId: row.roleId, deptId: row.deptId }; editVisible.value = true }
async function submitEdit() {
  if (!editFormRef.value) return
  if (!(await editFormRef.value.validate().catch(() => false))) return
  const f = editForm.value
  try {
    await usersApi.update(f.id, { name: f.name, employee_no: f.employeeNo, role_id: f.roleId, dept_id: f.deptId })
    editVisible.value = false
    ElMessage.success('用户信息已保存')
    await loadData()
  } catch (e) { ElMessage.error(e.message || '保存失败') }
}

// ---------- 重置密码 ----------
const pwdResult = ref({ visible: false, account: '', name: '', temp: '' })
async function confirmReset(row) {
  try { await ElMessageBox.confirm(`将为「${row.name}（${row.account}）」生成临时密码，全部会话立即失效。`, '重置密码', { type: 'warning' }) } catch { return }
  try {
    const data = await usersApi.resetPassword(row.id)
    pwdResult.value = { visible: true, account: row.account, name: row.name, temp: data.tempPassword }
  } catch (e) { ElMessage.error(e.message || '重置失败') }
}
async function copyTempPassword() {
  try { await navigator.clipboard.writeText(pwdResult.value.temp); ElMessage.success('已复制') }
  catch { ElMessage.warning('请手动选中复制') }
}

// ---------- 禁用 / 启用 / 离职 ----------
const blocked = ref({ visible: false, user: null, message: '' })
const realOpenTasks = ref([])
const openTasksOf = (userId) => realOpenTasks.value.filter((t) => t.assignee_user_id === userId)
const blockedTasks = computed(() => (blocked.value.user ? openTasksOf(blocked.value.user.id) : []))
const reassign = reactive({ visible: false, user: null, picks: {}, bulk: '' })
const reassignTasks = computed(() => (reassign.user ? openTasksOf(reassign.user.id) : []))
const assigneeOptions = computed(() => users.value.filter((u) => u.status === 'ENABLED' && u.employmentStatus !== 'LEFT' && (!reassign.user || u.id !== reassign.user.id))
  .map((u) => ({ id: u.id, label: `${u.name}（${u.account}）` })))

async function loadOpenTasks(userId) {
  try {
    const data = await usersApi.openTasks(userId)
    realOpenTasks.value = (data.tasks || []).map((t) => ({ ...t, credentialId: t.credential_id, credentialName: t.credential_name, dueDate: t.due_date }))
  } catch { realOpenTasks.value = [] }
  return realOpenTasks.value
}
function handleStopError(err, row) {
  if (!err) return
  if ((err.message || '').includes('未关闭的续期任务')) blocked.value = { visible: true, user: row, message: err.message }
  else ElMessage.error(err.message || '操作失败')
}
async function confirmDisable(row) {
  try { await ElMessageBox.confirm(`禁用后该用户全部会话立即失效；名下 ${ownedCredentials(row.id).length} 条凭证不会删除。`, `禁用用户 ${row.name}`, { type: 'warning' }) } catch { return }
  if ((await loadOpenTasks(row.id)).length) { blocked.value = { visible: true, user: row, message: `该用户有未关闭的续期任务，请先改派经办人` }; return }
  try { await usersApi.setStatus(row.id, { status: 'DISABLED' }); ElMessage.success(`已禁用 ${row.name}`); await loadData() } catch (e) { handleStopError(e, row) }
}
async function confirmLeft(row) {
  try { await ElMessageBox.confirm(`标记离职后账号自动禁用；名下 ${ownedCredentials(row.id).length} 条凭证不会删除。`, `标记离职 ${row.name}`, { type: 'warning' }) } catch { return }
  if ((await loadOpenTasks(row.id)).length) { blocked.value = { visible: true, user: row, message: `该用户有未关闭的续期任务，请先改派经办人` }; return }
  try { await usersApi.setStatus(row.id, { employmentStatus: 'LEFT' }); ElMessage.success(`已标记离职 ${row.name}`); await loadData() } catch (e) { handleStopError(e, row) }
}
async function enableUser(row) {
  try { await usersApi.setStatus(row.id, { status: 'ENABLED' }); ElMessage.success(`已启用 ${row.name}`); await loadData() } catch (e) { ElMessage.error(e.message || '操作失败') }
}
async function restoreEmployment(row) {
  try { await usersApi.setStatus(row.id, { status: 'ENABLED', employmentStatus: 'ACTIVE' }); ElMessage.success(`已恢复 ${row.name} 在职`); await loadData() } catch (e) { ElMessage.error(e.message || '操作失败') }
}
async function openReassign() {
  const user = blocked.value.user
  if (!user) return
  const tasks = await loadOpenTasks(user.id)
  reassign.user = user
  reassign.picks = Object.fromEntries(tasks.map((t) => [t.id, '']))
  reassign.bulk = ''
  blocked.value.visible = false
  reassign.visible = true
}
function applyBulk() { if (reassign.bulk) for (const t of reassignTasks.value) reassign.picks[t.id] = reassign.bulk }
async function submitReassign() {
  const list = reassignTasks.value
  if (!list.length) { reassign.visible = false; return }
  if (list.some((t) => !reassign.picks[t.id])) { ElMessage.warning('请为每条任务选择新的经办人'); return }
  try {
    for (const t of list) await renewalsApi.reassign(t.id, Number(reassign.picks[t.id]))
    reassign.visible = false
    ElMessage.success('已改派，可再次执行禁用/离职')
  } catch (e) { ElMessage.error(e.message || '改派失败') }
  if (reassign.user) await loadOpenTasks(reassign.user.id)
}

// ---------- 同步部门 / 超级管理员 ----------
async function confirmSync(row) {
  try { await ElMessageBox.confirm(`确认将「${row.name}」名下凭证的归属部门同步为其当前部门？每条写变更历史。`, '同步名下凭证部门', { type: 'warning' }) } catch { return }
  try {
    const data = await usersApi.syncDept(row.id)
    ElMessage.success(data.updated > 0 ? `已同步 ${data.updated} 条凭证` : '没有需要同步的凭证')
  } catch (e) { ElMessage.error(e.message || '同步失败') }
}
async function toggleSuper(row) {
  const flag = !row.isSuperAdmin
  try { await ElMessageBox.confirm(flag ? `授予「${row.name}」超级管理员标记？` : `取消「${row.name}」的超级管理员标记？`, '确认', { type: 'warning' }) } catch { return }
  try { await usersApi.setSuper(row.id, flag); ElMessage.success('已更新超级管理员标记'); await loadData() } catch (e) { ElMessage.error(e.message || '操作失败') }
}
function onCommand(cmd, row) {
  if (cmd === 'toggle') row.status === 'ENABLED' ? confirmDisable(row) : enableUser(row)
  else if (cmd === 'left') confirmLeft(row)
  else if (cmd === 'restore') restoreEmployment(row)
  else if (cmd === 'sync') confirmSync(row)
  else if (cmd === 'super') toggleSuper(row)
}
</script>

<style scoped>
.el-table .cm-mono { font-size: 13px; }
</style>
