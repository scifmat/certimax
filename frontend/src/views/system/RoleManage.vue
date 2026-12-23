<template>
  <div>
    <PageHeader title="角色权限配置" subtitle="角色决定权限码集合与数据范围；内置角色不可删除">
      <template #actions>
        <el-button type="primary" :disabled="!canManage" @click="openCreate">新建角色</el-button>
      </template>
    </PageHeader>

    <el-alert type="info" :closable="false" show-icon style="margin-bottom: 12px" title="权限变更即时生效">
      <div>MVP 阶段每个用户一个角色；前端控制只是体验，后端逐接口校验权限码与数据范围。</div>
    </el-alert>

    <div class="role-layout">
      <div class="cm-card role-list-card">
        <div class="cm-section-title">角色（{{ roles.length }}）</div>
        <div v-for="r in roles" :key="r.id" class="role-item" :class="{ 'is-active': !isCreating && selectedId === r.id }" @click="selectRole(r)">
          <div class="role-item-top">
            <span class="role-item-name">{{ r.name }}</span>
            <el-tag size="small" :type="r.is_builtin ? 'info' : 'success'" effect="plain">{{ r.is_builtin ? '内置' : '自定义' }}</el-tag>
            <el-tag v-if="r.is_locked" size="small" type="warning" effect="plain">锁定</el-tag>
          </div>
          <div class="cm-muted cm-small">用户 {{ r.userCount }} · {{ DATA_SCOPES[r.data_scope] }}</div>
        </div>
      </div>

      <div class="cm-card">
        <div class="cm-section-title">
          {{ isCreating ? '新建角色' : `配置角色：${currentRole ? currentRole.name : '—'}` }}
          <div class="cm-toolbar-right">
            <el-button size="small" type="danger" plain :disabled="!canManage || isCreating || !currentRole || locked" @click="removeRole">删除角色</el-button>
          </div>
        </div>
        <el-alert v-if="locked" type="warning" :closable="false" show-icon style="margin-bottom: 12px"
          title="系统管理员角色的权限与数据范围已锁定，不可编辑" />
        <el-form :model="form" label-width="110px" :disabled="formDisabled">
          <el-form-item label="角色名称" required><el-input v-model="form.name" maxlength="50" show-word-limit /></el-form-item>
          <el-form-item label="角色编码" required>
            <el-input v-model="form.code" :disabled="!isCreating" placeholder="3–32 位大写字母、数字或下划线" />
            <div class="cm-muted cm-small">编码创建后不可修改。</div>
          </el-form-item>
          <el-form-item label="描述"><el-input v-model="form.description" type="textarea" :rows="2" maxlength="200" show-word-limit /></el-form-item>
          <el-form-item label="数据范围" required>
            <el-radio-group v-model="form.data_scope">
              <el-radio v-for="(label, value) in DATA_SCOPES" :key="value" :value="value">{{ label }}</el-radio>
            </el-radio-group>
          </el-form-item>
        </el-form>

        <div class="cm-section-title">权限矩阵</div>
        <el-alert type="info" :closable="false" show-icon style="margin-bottom: 12px"
          title="系统管理权限仅系统管理员可用；开通敏感信息明文查看请前往「系统管理 → 敏感信息查看权限」页面。" />
        <div v-for="g in visibleGroups" :key="g.menu" class="perm-group">
          <div class="perm-group-title">{{ g.menu }}</div>
          <el-checkbox-group v-model="form.permissions" :disabled="formDisabled">
            <el-checkbox v-for="item in normalItems(g)" :key="item.code" :value="item.code">{{ PERMISSION_LABEL[item.code] }}</el-checkbox>
          </el-checkbox-group>
          <div v-if="specialItem(g)" class="perm-special">
            <el-checkbox :model-value="false" disabled>{{ PERMISSION_LABEL[specialItem(g).code] }}</el-checkbox>
            <div class="cm-muted cm-small">由「系统管理 → 敏感信息查看权限」页面单独授权（<code>secret:view</code>）；不在角色权限矩阵中修改。</div>
          </div>
        </div>

        <div class="cm-toolbar" style="margin-top: 16px">
          <el-button type="primary" :disabled="formDisabled" @click="save">保存</el-button>
          <el-button v-if="isCreating" @click="cancelCreate">取消</el-button>
          <div class="cm-toolbar-right">
            <span class="cm-muted cm-small">已选 {{ form.permissions.length }} 项权限 · 数据范围 {{ DATA_SCOPES[form.data_scope] || '—' }}</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useSessionStore } from '@/stores/session'
import { rolesApi } from '@/api/roles'
import { DATA_SCOPES, PERMISSION_GROUPS, PERMISSION_LABEL, SYSTEM_PERMISSION_CODES } from '@/utils/constants'
import PageHeader from '@/components/PageHeader.vue'

const session = useSessionStore()
const canManage = computed(() => session.hasPermission('role:manage'))
const roles = ref([])
const selectedId = ref(null)
const isCreating = ref(false)
const form = ref({ name: '', code: '', description: '', data_scope: 'SELF', permissions: [] })

const currentRole = computed(() => roles.value.find((r) => r.id === selectedId.value) || null)
const locked = computed(() => !!currentRole.value?.is_locked)
const formDisabled = computed(() => !canManage.value || locked.value)

const normalItems = (g) => g.items.filter((i) => i.code !== 'secret:view' && !SYSTEM_PERMISSION_CODES.includes(i.code))
const specialItem = (g) => g.items.find((i) => i.code === 'secret:view')
const visibleGroups = computed(() => PERMISSION_GROUPS.filter((g) => normalItems(g).length || specialItem(g)))

function selectRole(r) {
  isCreating.value = false
  selectedId.value = r.id
  loadForm(r)
}
function loadForm(r) {
  form.value = { name: r.name, code: r.code, description: r.description || '', data_scope: r.data_scope, permissions: [...(r.permissions || [])] }
}
function openCreate() {
  isCreating.value = true
  selectedId.value = null
  form.value = { name: '', code: '', description: '', data_scope: 'SELF', permissions: [] }
}
function cancelCreate() { isCreating.value = false; if (currentRole.value) loadForm(currentRole.value) }

async function loadData() {
  try {
    roles.value = await rolesApi.list()
    if (!selectedId.value && roles.value.length) { selectedId.value = roles.value[0].id; loadForm(roles.value[0]) }
  } catch (e) { ElMessage.error(e.message || '加载失败') }
}

async function save() {
  if (!form.value.name.trim()) { ElMessage.warning('请填写角色名称'); return }
  const payload = { name: form.value.name, description: form.value.description, data_scope: form.value.data_scope,
    permissions: form.value.permissions.filter((p) => !SYSTEM_PERMISSION_CODES.includes(p)) }
  try {
    if (isCreating.value) {
      if (!/^[A-Z0-9_]{3,32}$/.test(form.value.code)) { ElMessage.warning('角色编码须为 3–32 位大写字母、数字或下划线'); return }
      const created = await rolesApi.create({ ...payload, code: form.value.code })
      selectedId.value = created.id
      isCreating.value = false
      ElMessage.success('角色已创建')
    } else {
      if (!selectedId.value) return
      await rolesApi.update(selectedId.value, payload)
      ElMessage.success('角色已保存')
    }
    await loadData()
  } catch (e) { ElMessage.error(e.message || '保存失败') }
}

async function removeRole() {
  const role = currentRole.value
  if (!role) return
  try {
    await ElMessageBox.confirm(`将删除角色「${role.name}（${role.code}）」。内置角色与存在用户的角色不可删除。`, '删除角色', { type: 'warning' })
    await rolesApi.remove(role.id)
    ElMessage.success('角色已删除')
    selectedId.value = null
    await loadData()
  } catch (e) { if (e?.message) ElMessage.error(e.message) }
}

onMounted(loadData)
</script>

<style scoped>
.role-layout { display: grid; grid-template-columns: 320px 1fr; gap: 12px; align-items: start; }
.role-layout > .cm-card { margin-top: 0; }
.role-list-card { max-height: 720px; overflow: auto; }
.role-item { border: 1px solid var(--cm-border); border-radius: 6px; padding: 10px 12px; margin-bottom: 8px; cursor: pointer; }
.role-item:hover { background: #f6f8fb; }
.role-item.is-active { border-color: var(--cm-primary); background: var(--cm-primary-soft); }
.role-item-top { display: flex; align-items: center; gap: 6px; margin-bottom: 4px; }
.role-item-name { font-weight: 600; }
.perm-group { padding: 10px 0; border-top: 1px solid #eef1f5; }
.perm-group-title { font-size: 13px; font-weight: 600; color: var(--cm-text-secondary); margin-bottom: 6px; }
.perm-special { width: 100%; padding: 4px 0 4px 8px; }
.perm-special code { padding: 0 4px; border-radius: 3px; background: #f2f4f8; font-size: 12px; }
@media (max-width: 1100px) { .role-layout { grid-template-columns: 1fr; } }
</style>
