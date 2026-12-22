<template>
  <div>
    <PageHeader title="部门树管理" subtitle="公司 → 部门 → 子部门的多级结构，部门的新增、修改、删除均写审计日志">
      <template #actions>
        <el-button :disabled="!canManage" @click="openCreate(null)">新增顶级部门</el-button>
        <el-button type="primary" :disabled="!canManage || !selectedId" @click="openCreate(selectedId)">新增子部门</el-button>
      </template>
    </PageHeader>

    <el-alert type="info" :closable="false" show-icon style="margin-bottom: 12px" title="部门树是「本部门及下级部门」数据范围的计算基础">
      <div>部门级通知按"本部门负责人 → 上级部门负责人 → 证书管理员"的顺序查找；只能删除无子部门、无用户、无凭证的部门。</div>
    </el-alert>

    <div class="dept-layout">
      <div class="cm-card dept-tree-card">
        <div class="cm-section-title">部门树</div>
        <el-tree ref="treeRef" :data="tree" node-key="id" default-expand-all highlight-current
          :expand-on-click-node="false" @node-click="onNodeClick" v-loading="loading">
          <template #default="{ data }">
            <div class="dept-node">
              <div class="dept-node-main">
                <span class="dept-node-name">{{ data.name }}</span>
                <span class="cm-muted cm-small">负责人：{{ data.manager_name || '未设置' }}</span>
              </div>
              <div class="cm-muted cm-small">用户 {{ userCount(data.id) }} · 凭证 {{ credentialCount(data.id) }}</div>
            </div>
          </template>
        </el-tree>
      </div>

      <div class="cm-card dept-form-card">
        <div class="cm-section-title">
          {{ mode === 'create' ? '新增部门' : `编辑部门：${currentDept ? currentDept.name : '—'}` }}
          <el-tag v-if="mode === 'create'" size="small" type="primary" effect="plain">未保存</el-tag>
        </div>
        <el-form :model="form" label-width="110px">
          <el-form-item label="部门名称" required>
            <el-input v-model="form.name" maxlength="50" show-word-limit placeholder="同级下唯一，不超过 50 字符" />
          </el-form-item>
          <el-form-item label="上级部门">
            <el-tree-select v-model="form.parent_id" :data="parentTree" node-key="id"
              :props="{ label: 'name', children: 'children' }" check-strictly clearable default-expand-all
              placeholder="无（顶级部门）" style="width: 100%" />
            <div class="cm-muted cm-small">根部门可留空；上级部门不能是自己或自己的下级部门。</div>
          </el-form-item>
          <el-form-item label="部门负责人">
            <el-select v-model="form.manager_user_id" clearable filterable placeholder="未设置" style="width: 100%">
              <el-option v-for="u in managerOptions" :key="u.id" :value="u.id" :label="`${u.name}（${u.login_account}）`" />
            </el-select>
          </el-form-item>
          <el-form-item label="排序">
            <el-input-number v-model="form.sort_order" :min="0" :step="1" :precision="0" />
          </el-form-item>
        </el-form>
        <div class="cm-toolbar">
          <el-button type="primary" :disabled="!canManage" @click="save">保存</el-button>
          <el-button :disabled="!canManage || mode === 'create' || !selectedId" @click="removeDept">删除</el-button>
          <el-button v-if="mode === 'create'" @click="cancelCreate">取消</el-button>
          <div class="cm-toolbar-right">
            <span v-if="mode === 'edit' && currentDept" class="cm-muted cm-small">
              子部门 {{ childCount }} · 用户 {{ userCount(currentDept.id) }} · 凭证 {{ credentialCount(currentDept.id) }}
            </span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, nextTick, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useSessionStore } from '@/stores/session'
import { departmentsApi } from '@/api/departments'
import { usersApi } from '@/api/users'
import { credentialsApi } from '@/api/credentials'
import PageHeader from '@/components/PageHeader.vue'

const session = useSessionStore()
const canManage = computed(() => session.hasPermission('dept:manage'))
const tree = ref([])
const departments = ref([])
const users = ref([])
const credentials = ref([])
const loading = ref(false)

const treeRef = ref(null)
const selectedId = ref(null)
const mode = ref('edit')
const form = ref({ name: '', parent_id: null, manager_user_id: null, sort_order: 1 })

const currentDept = computed(() => departments.value.find((d) => d.id === selectedId.value) || null)
const childCount = computed(() => currentDept.value ? departments.value.filter((d) => d.parent_id === currentDept.value.id).length : 0)
const userCount = (deptId) => users.value.filter((u) => u.dept_id === deptId).length
const credentialCount = (deptId) => credentials.value.filter((c) => c.owner_dept_id === deptId).length
const managerOptions = computed(() => users.value.filter((u) => u.status === 'ENABLED' && u.employment_status !== 'LEFT'))

function descendantIds(id) {
  const out = []
  const walk = (pid) => { for (const d of departments.value.filter((x) => x.parent_id === pid)) { out.push(d.id); walk(d.id) } }
  walk(id)
  return out
}
const parentTree = computed(() => {
  const exclude = new Set(mode.value === 'edit' && selectedId.value ? descendantIds(selectedId.value) : [])
  const map = (nodes) => nodes.filter((n) => !exclude.has(n.id))
    .map((n) => ({ id: n.id, name: n.name, children: map(n.children || []) }))
  return map(tree.value)
})

function loadForm(dept) {
  if (!dept) return
  form.value = { name: dept.name, parent_id: dept.parent_id || null, manager_user_id: dept.manager_user_id || null, sort_order: dept.sort_order ?? 0 }
}
function onNodeClick(data) { selectedId.value = data.id; mode.value = 'edit'; loadForm(currentDept.value) }
function openCreate(parentId) { mode.value = 'create'; form.value = { name: '', parent_id: parentId || null, manager_user_id: null, sort_order: 1 } }
function cancelCreate() { mode.value = 'edit'; loadForm(currentDept.value) }

async function loadData() {
  loading.value = true
  try {
    const [t, list, us, cs] = await Promise.all([
      departmentsApi.tree(), departmentsApi.list(), usersApi.list(), credentialsApi.list({ pageSize: 100 })
    ])
    tree.value = t || []
    departments.value = list || []
    users.value = us || []
    credentials.value = cs?.items || []
    if (!selectedId.value && departments.value.length) {
      selectedId.value = departments.value[0].id
      loadForm(currentDept.value)
    }
    nextTick(() => { if (treeRef.value && selectedId.value) treeRef.value.setCurrentKey(selectedId.value) })
  } catch (e) { ElMessage.error(e.message || '加载失败') } finally { loading.value = false }
}

async function save() {
  if (!String(form.value.name || '').trim()) { ElMessage.warning('请填写部门名称'); return }
  const payload = { name: form.value.name, parent_id: form.value.parent_id || null, manager_user_id: form.value.manager_user_id || null, sort_order: form.value.sort_order }
  try {
    if (mode.value === 'create') {
      const created = await departmentsApi.create(payload)
      selectedId.value = created.id
      mode.value = 'edit'
      ElMessage.success('部门已创建')
    } else {
      if (!selectedId.value) return
      await departmentsApi.update(selectedId.value, payload)
      ElMessage.success('部门已保存')
    }
    await loadData()
    loadForm(currentDept.value)
  } catch (e) { ElMessage.error(e.message || '保存失败') }
}

async function removeDept() {
  const dept = currentDept.value
  if (!dept) return
  try {
    await ElMessageBox.confirm(`将删除部门「${dept.name}」。只能删除无子部门、无用户、无凭证的部门。`, '删除部门', { type: 'warning' })
    await departmentsApi.remove(dept.id)
    ElMessage.success('部门已删除')
    selectedId.value = null
    await loadData()
  } catch (e) { if (e?.message) ElMessage.error(e.message) }
}

onMounted(loadData)
</script>

<style scoped>
.dept-layout { display: grid; grid-template-columns: 400px 1fr; gap: 12px; align-items: start; }
.dept-layout > .cm-card { margin-top: 0; }
.dept-tree-card { max-height: 620px; overflow: auto; }
.dept-tree-card :deep(.el-tree-node__content) { height: auto; min-height: 46px; padding: 6px 4px; align-items: center; }
.dept-tree-card :deep(.el-tree-node) { margin-bottom: 2px; }
.dept-node { flex: 1; min-width: 0; padding: 2px 0; line-height: 1.6; }
.dept-node-main { display: flex; align-items: baseline; gap: 8px; margin-bottom: 2px; }
.dept-node-name { font-weight: 600; }
@media (max-width: 1100px) { .dept-layout { grid-template-columns: 1fr; } }
</style>
