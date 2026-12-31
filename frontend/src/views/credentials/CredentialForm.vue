<template>
  <el-drawer
    :model-value="modelValue"
    :title="drawerTitle"
    size="780px"
    destroy-on-close
    append-to-body
    @update:model-value="emit('update:modelValue', $event)"
  >
    <el-alert
      v-if="metaError"
      type="error"
      :closable="false"
      show-icon
      style="margin-bottom: 14px"
      :title="metaError"
    />

    <el-alert
      v-if="form.category === 'CA'"
      type="warning"
      :closable="false"
      show-icon
      style="margin-bottom: 14px"
      title="系统不提供 CA 私钥文件上传入口：私钥 / Key 与 PIN 只记录存放位置，禁止填写或粘贴私钥、口令明文。"
    />

    <el-form label-width="170px" @submit.prevent>
      <template v-for="f in formFields" :key="f.key || f.label">
        <el-divider v-if="f.divider" content-position="left">{{ f.label }}</el-divider>
        <el-form-item v-else :label="f.label" :error="errors[f.key]" :required="isRequired(f)">
          <!-- 人员：归属人 / 保管人 / 账号责任人 -->
          <template v-if="f.type === 'user'">
            <el-select
              v-model="form[f.key]"
              filterable
              clearable
              placeholder="请选择"
              style="width: 100%"
              :disabled="f.key === 'accountOwnerUserId' && sameAsOwner"
              @change="onUserChange(f.key)"
            >
              <el-option v-for="u in userOptions(form[f.key])" :key="u.id" :value="u.id" :label="userLabel(u)" />
            </el-select>
            <div v-if="f.key === 'ownerUserId' && ownerInactive" class="cm-danger-text cm-small" style="margin-top: 4px">
              归属人已停用，建议转移归属
            </div>
            <div v-if="f.key === 'ownerUserId' && deptHint" class="cm-muted cm-small" style="margin-top: 4px">
              {{ deptHint }}
            </div>
            <el-checkbox
              v-if="f.key === 'accountOwnerUserId'"
              v-model="sameAsOwner"
              style="margin-top: 6px"
              @change="onSameAsOwner"
            >
              同归属人
            </el-checkbox>
          </template>

          <!-- 部门 -->
          <template v-else-if="f.type === 'dept'">
            <DeptTreeSelect
              v-model="form[f.key]"
              :data="deptOptions"
              placeholder="请选择归属部门"
              @change="onFieldChange(f.key)"
            />
          </template>

          <!-- 枚举 -->
          <el-select
            v-else-if="f.type === 'select'"
            v-model="form[f.key]"
            clearable
            placeholder="请选择"
            style="width: 100%"
            @change="onFieldChange(f.key)"
          >
            <el-option v-for="opt in selectOptions(f)" :key="opt.value" :value="opt.value" :label="opt.label" />
          </el-select>

          <!-- 开关 -->
          <el-switch v-else-if="f.type === 'switch'" v-model="form[f.key]" @change="onSwitchChange(f.key)" />

          <!-- 日期 -->
          <el-date-picker
            v-else-if="f.type === 'date'"
            v-model="form[f.key]"
            type="date"
            value-format="YYYY-MM-DD"
            placeholder="请选择日期"
            :disabled="f.key === 'expiryDate' && form.isLongTerm"
            :disabled-date="f.key === 'reviewDate' ? disableReviewDate : undefined"
            style="width: 220px"
            @change="onFieldChange(f.key)"
          />

          <!-- 数字 -->
          <el-input-number
            v-else-if="f.type === 'number'"
            v-model="form[f.key]"
            :min="0"
            :precision="2"
            controls-position="right"
            style="width: 220px"
            @change="onFieldChange(f.key)"
          />

          <!-- 多行文本 -->
          <el-input
            v-else-if="f.type === 'textarea'"
            v-model="form[f.key]"
            type="textarea"
            :rows="3"
            :maxlength="f.key === 'notes' ? 2000 : undefined"
            :show-word-limit="f.key === 'notes'"
            @change="onFieldChange(f.key)"
          />

          <!-- 标签 -->
          <el-select
            v-else-if="f.type === 'tags'"
            :model-value="form[f.key]"
            multiple
            filterable
            allow-create
            default-first-option
            no-data-text="输入内容后按回车创建新标签"
            placeholder="输入后回车添加，最多 10 个，每个不超过 20 字符"
            style="width: 100%"
            @keydown.enter.capture="onTagsKeydownEnter"
            @update:model-value="onTagsUpdate"
          >
            <el-option v-for="t in tagSuggestions" :key="t" :value="t" :label="t" />
          </el-select>

          <!-- 单行文本 -->
          <el-input
            v-else
            v-model="form[f.key]"
            clearable
            :placeholder="`请输入${f.label}`"
            @change="onFieldChange(f.key)"
          />

          <div v-if="f.tip" class="cm-muted cm-small" style="margin-top: 4px">{{ f.tip }}</div>
          <div v-else-if="FIELD_HINTS[f.key]" class="cm-muted cm-small" style="margin-top: 4px">
            {{ FIELD_HINTS[f.key] }}
          </div>
        </el-form-item>
      </template>
    </el-form>

    <template #footer>
      <el-button @click="close">取消</el-button>
      <el-button type="primary" @click="submit">保存</el-button>
    </template>
  </el-drawer>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { useSessionStore } from '@/stores/session'
import { credentialsApi } from '@/api/credentials'
import { refApi } from '@/api/ref'
import { COMMON_FIELDS, EXTENSION_FIELDS, EXTENSION_GROUPS, CATEGORIES, SUBCATEGORIES, CATEGORY_LABEL, IP_RIGHT_TYPES, LICENSE_TYPES } from '@/utils/constants'
import { validateCredential } from '@/utils/rules'
import { showFirstError } from '@/utils/feedback'
import { formatUserName } from '@/utils/user-format'
import DeptTreeSelect from '@/components/DeptTreeSelect.vue'

// 新建 / 编辑凭证表单：字段来自 constants.js，前端校验即时反馈，保存走真实接口，后端校验为最终防线
const props = defineProps({
  modelValue: { type: Boolean, default: false },
  credentialId: { type: Number, default: null }
})
const emit = defineEmits(['update:modelValue', 'saved'])

const session = useSessionStore()
const userList = ref([])
const deptList = ref([])
const loading = ref(false)
const metaError = ref('')

const ALL_FIELDS = [...COMMON_FIELDS, ...Object.values(EXTENSION_FIELDS).flat()]
const FIELD_HINTS = {
  accountIdentifier: '此处只填写账号登录名；密码不在表单中填写，由授权人员在凭证详情的"敏感信息（保险库）"中录入。',
  tags: '最多 10 个标签，单个不超过 20 字符。'
}

const form = ref({})
const errors = ref({})
const submitted = ref(false)
const sameAsOwner = ref(false)
const deptHint = ref('')

const isEdit = computed(() => !!props.credentialId)
const drawerTitle = computed(() => (isEdit.value ? '编辑凭证' : '新建凭证'))
// 按分类扩展字段分组渲染；when.subcategory 收窄二级相关分组，已停用字段不在表单展示
const extensionGroups = computed(() => {
  const cat = form.value.category
  const defs = EXTENSION_FIELDS[cat] || []
  const byKey = new Map(defs.map((f) => [f.key, f]))
  const used = new Set()
  const groups = []
  for (const g of EXTENSION_GROUPS[cat] || []) {
    if (g.when?.subcategory && form.value.subcategory !== g.when.subcategory) continue
    const fields = g.keys.map((k) => byKey.get(k)).filter((f) => f && !f.deprecated)
    for (const f of fields) used.add(f.key)
    if (fields.length) groups.push({ title: g.title, fields })
  }
  const rest = defs.filter((f) => !used.has(f.key) && !f.deprecated)
  if (rest.length) groups.push({ title: '其他扩展字段', fields: rest })
  return groups
})
const formFields = computed(() => [
  ...COMMON_FIELDS,
  ...extensionGroups.value.flatMap((g) => [
    { divider: true, label: `${g.title} · 分类扩展字段（${CATEGORY_LABEL[form.value.category] || '未选择分类'}）` },
    ...g.fields
  ])
])

const deptOptions = computed(() => deptList.value || [])

const tagSuggestions = ref([])

// 回车前捕获：已选标签重复回车不触发 el-select 的 toggle-off，超上限/超长即时提示并保留已选标签
function onTagsKeydownEnter(e) {
  const raw = e.target?.value
  if (typeof raw !== 'string') return
  const val = raw.trim()
  if (!val) return
  const tags = Array.isArray(form.value.tags) ? form.value.tags : []
  let tip = ''
  if (tags.includes(val)) tip = '该标签已添加'
  else if (val.length > 20) tip = '单个标签不能超过 20 字符'
  else if (tags.length >= 10) tip = '标签最多 10 个'
  // 接管回车提交：单次回车即新增合法标签，已选标签重复回车不 toggle-off，超限/超长即时提示并保留原标签
  e.preventDefault()
  e.stopPropagation()
  if (tip) ElMessage.warning(tip)
  else onTagsUpdate([...tags, val])
  if (e.target) {
    e.target.value = ''
    e.target.dispatchEvent(new Event('input', { bubbles: true }))
  }
}

// 在 modelValue 更新阶段拦截非法标签：拒绝超长标签、保留原有合法标签，不整体覆盖清空已选数组
function onTagsUpdate(val) {
  const list = Array.isArray(val) ? val : []
  const clean = [...new Set(list.map((t) => String(t).trim()).filter(Boolean))]
  const tooLong = clean.some((t) => t.length > 20)
  const accepted = clean.filter((t) => t.length <= 20).slice(0, 10)
  if (tooLong) {
    ElMessage.warning('单个标签不能超过 20 字符')
    const prev = Array.isArray(form.value.tags) ? form.value.tags : []
    form.value.tags = [...new Set([...prev, ...accepted])].slice(0, 10)
  } else {
    form.value.tags = accepted
    if (clean.length > 10) ElMessage.warning('标签最多 10 个')
  }
  revalidate()
}

const ownerInactive = computed(() => {
  const u = userList.value.find((x) => x.id === form.value.ownerUserId)
  return !!u && (u.status !== 'ENABLED' || u.employment_status === 'LEFT')
})

async function loadMeta() {
  metaError.value = ''
  try {
    const [users, depts, credPage] = await Promise.all([
      refApi.users(), refApi.departmentsTree(), credentialsApi.list({ pageSize: 100 })
    ])
    userList.value = (Array.isArray(users) ? users : []).map((u) => ({ ...u, dept_id: u.dept_id ?? u.deptId, dept_name: u.deptName ?? u.dept_name, employment_status: u.employment_status ?? u.employmentStatus }))
    deptList.value = Array.isArray(depts) ? depts : []
    const tagSet = new Set()
    for (const c of credPage?.items || []) {
      for (const t of Array.isArray(c.tags) ? c.tags : []) if (typeof t === 'string' && t.trim()) tagSet.add(t.trim())
    }
    tagSuggestions.value = [...tagSet].slice(0, 100)
    if (!userList.value.length || !deptList.value.length) metaError.value = '引用数据加载失败，请重试'
  } catch {
    userList.value = []
    deptList.value = []
    tagSuggestions.value = []
    metaError.value = '引用数据加载失败，请重试'
  }
}
const deptName = (id) => {
  const find = (nodes) => { for (const n of nodes || []) { if (n.id === id) return n.name; const r = find(n.children); if (r) return r } return null }
  return find(deptList.value) || '—'
}

function defaultValue(f) {
  if (f.type === 'switch') return false
  if (f.type === 'tags') return []
  if (f.type === 'number' || f.type === 'user' || f.type === 'dept') return null
  return ''
}

// 表单驼峰字段 → 数据库下划线字段
const CAMEL_TO_SNAKE = {
  ownerUserId:'owner_user_id', ownerDeptId:'owner_dept_id', custodianUserId:'custodian_user_id',
  accountOwnerUserId:'account_owner_user_id', effectiveDate:'effective_date', isLongTerm:'is_long_term',
  expiryDate:'expiry_date', reviewDate:'review_date', issuingAuthority:'issuing_authority',
  certificateNumber:'certificate_number', originalLocation:'original_location', holderName:'holder_name',
  majorOrSpecialty:'major_or_specialty', educationLevel:'education_level',
  continuingEducationRequired:'continuing_education_required', continuingEducationStatus:'continuing_education_status',
  caBrand:'ca_brand', certificateSerial:'certificate_serial', fingerprintSha256:'fingerprint_sha256',
  coveredDomains:'covered_domains', purchasePlatform:'purchase_platform', cost:'cost_cents',
  costCurrency:'cost_currency', purchaseDate:'purchase_date', renewalDate:'renewal_date',
  autoRenewal:'auto_renewal', deploymentLocation:'deployment_location', privateKeyLocation:'private_key_location',
  pinPasswordHint:'pin_password_hint', platformName:'platform_name', accountIdentifier:'account_identifier',
  accountType:'account_type', loginUrl:'login_url', registrationInfo:'registration_info',
  associatedPhone:'associated_phone', associatedEmail:'associated_email', permissionLevel:'permission_level',
  mfaEnabled:'mfa_enabled', lastPasswordChange:'last_password_change',
  keyCustody:'key_custody', ipRegistrationNo:'ip_registration_no', ipType:'ip_type',
  rightHolder:'right_holder', jurisdiction:'jurisdiction', licensorName:'licensor_name',
  licenseScope:'license_scope', licenseRegion:'license_region'
}

async function initForm() {
  await loadMeta()
  let c = null
  if (props.credentialId) {
    try { c = await credentialsApi.get(props.credentialId) } catch { /* 已提示 */ }
  }
  const next = {}
  for (const f of ALL_FIELDS) next[f.key] = defaultValue(f)
  if (c) {
    for (const f of ALL_FIELDS) {
      const snake = CAMEL_TO_SNAKE[f.key] || f.key
      let v = c[snake]
      if (v === undefined || v === null || v === '') continue
      if (f.type === 'switch') next[f.key] = !!v
      else if (f.type === 'tags') next[f.key] = Array.isArray(v) ? [...v] : []
      else next[f.key] = v
    }
  }
  if (c) next.updated_at = c.updated_at // 并发检测用
  form.value = next
  errors.value = {}
  submitted.value = false
  deptHint.value = ''
  sameAsOwner.value = !!c && c.category === 'PLATFORM' && !!form.value.accountOwnerUserId && form.value.accountOwnerUserId === form.value.ownerUserId
}

watch(
  () => props.modelValue,
  (v) => {
    if (v) initForm()
  }
)
watch(
  () => props.credentialId,
  () => {
    if (props.modelValue) initForm()
  }
)

function isRequired(f) {
  if (f.divider) return false
  if (f.key === 'expiryDate') return !form.value.isLongTerm
  if (f.required) return true
  if (f.requiredWhen?.subcategory && form.value.subcategory !== f.requiredWhen.subcategory) return false
  if (f.requiredWhen?.field) return form.value[f.requiredWhen.field] === f.requiredWhen.value
  return !!f.requiredWhen?.subcategory
}

function selectOptions(f) {
  if (f.key === 'category') return CATEGORIES.map((c) => ({ value: c.value, label: c.label }))
  if (f.key === 'subcategory') return SUBCATEGORIES[form.value.category] || []
  if (f.optionsFn === 'ipTypeOptions') {
    return (form.value.subcategory === 'LICENSE_GRANT' ? LICENSE_TYPES : IP_RIGHT_TYPES).map((o) => ({ value: o, label: o }))
  }
  return (f.options || []).map((o) => ({ value: o, label: o }))
}

function userOptions(currentId) {
  return userList.value.filter((u) => u.status === 'ENABLED' || (!!currentId && u.id === currentId))
}

function userLabel(u) {
  return formatUserName(u, { withStatus: true })
}

function payload() {
  return { ...form.value, id: props.credentialId || undefined }
}

function localDate(d) {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
// 非长期有效且已选到期日时，禁用晚于到期日的复核/年检日期
function disableReviewDate(d) {
  if (form.value.isLongTerm || !form.value.expiryDate) return false
  return localDate(d) > form.value.expiryDate
}

function validateNow() {
  return validateCredential(payload(), {
    users: userList.value.map((u) => ({ ...u, status: u.status, employmentStatus: u.employment_status })),
    credentials: [],
    mode: isEdit.value ? 'edit' : 'create'
  })
}

function clearError(key) {
  if (!errors.value[key]) return
  const next = { ...errors.value }
  delete next[key]
  errors.value = next
}

function revalidate() {
  if (!submitted.value) return
  errors.value = validateNow()
}

function onFieldChange(key) {
  if (key === 'category') onCategoryChange()
  if (key === 'subcategory' && form.value.category === 'INTELLECTUAL_PROPERTY' && form.value.ipType) {
    form.value.ipType = ''
  }
  clearError(key)
  revalidate()
}

function onCategoryChange() {
  const cat = form.value.category
  const keep = new Set((EXTENSION_FIELDS[cat] || []).map((f) => f.key))
  const commonKeys = new Set(COMMON_FIELDS.map((f) => f.key))
  const cleared = []
  for (const f of ALL_FIELDS) {
    if (commonKeys.has(f.key) || keep.has(f.key)) continue
    const v = form.value[f.key]
    const has = Array.isArray(v) ? v.length > 0 : v !== null && v !== undefined && v !== '' && v !== false
    if (has) {
      cleared.push(f.label)
      form.value[f.key] = defaultValue(f)
    }
  }
  if (form.value.subcategory && !(SUBCATEGORIES[cat] || []).some((s) => s.value === form.value.subcategory)) {
    form.value.subcategory = ''
  }
  if (cleared.length) {
    ElMessage.warning(`已清空不适用于新分类的扩展字段：${Array.from(new Set(cleared)).join('、')}`)
  }
}

function onUserChange(key) {
  if (key === 'ownerUserId') {
    const u = userList.value.find((x) => x.id === form.value.ownerUserId)
    if (u) {
      if (isEdit.value && form.value.ownerDeptId && u.dept_id !== form.value.ownerDeptId) {
        deptHint.value = `新归属人所在部门为「${deptName(u.dept_id)}」，与当前归属部门「${deptName(form.value.ownerDeptId)}」不一致；归属部门不会自动跟随，如需调整请手工修改`
      } else {
        form.value.ownerDeptId = u.dept_id
        deptHint.value = `归属部门已跟随归属人调整为「${deptName(u.dept_id)}」，可手工修改`
      }
    }
    if (sameAsOwner.value) form.value.accountOwnerUserId = form.value.ownerUserId
  }
  clearError(key)
  revalidate()
}

function onSameAsOwner(v) {
  if (v) form.value.accountOwnerUserId = form.value.ownerUserId
  clearError('accountOwnerUserId')
  revalidate()
}

function onSwitchChange(key) {
  if (key === 'isLongTerm' && form.value.isLongTerm) form.value.expiryDate = ''
  clearError(key)
  revalidate()
}

function close() {
  emit('update:modelValue', false)
}

async function submit() {
  submitted.value = true
  const errs = validateNow()
  errors.value = errs
  if (Object.keys(errs).length) { showFirstError(errs); return }
  loading.value = true
  try {
    const payload = { ...form.value }
    if (isEdit.value) payload.updated_at = form.value.updated_at || undefined
    const saved = isEdit.value
      ? await credentialsApi.update(props.credentialId, payload)
      : await credentialsApi.create(payload)
    ElMessage.success(isEdit.value ? '凭证已保存' : '凭证已创建')
    emit('saved', saved)
    close()
  } catch (e) {
    // 字段级错误（422 details 是 [{path, message}]，path 为下划线列名）
    if (e.status === 422 && Array.isArray(e.details)) {
      const fieldErrors = {}
      for (const d of e.details) {
        const camel = Object.keys(CAMEL_TO_SNAKE).find((k) => CAMEL_TO_SNAKE[k] === d.path) || d.path
        fieldErrors[camel] = d.message
      }
      errors.value = fieldErrors
      ElMessage.error('请检查标红的字段')
    } else if (e.status === 409) {
      ElMessage.error(e.message || '数据已变更，请刷新后重试')
    }
    // 其他错误 request 拦截器已提示
  } finally {
    loading.value = false
  }
}
</script>
