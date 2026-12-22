<template>
  <div class="cm-force">
    <div class="cm-force-card">
      <h1>首次登录：修改密码</h1>
      <el-alert
        type="warning"
        show-icon
        :closable="false"
        title="当前账号必须先修改密码，才能使用系统其他功能。"
        style="margin-bottom: 16px"
      />
      <el-alert
        type="info"
        show-icon
        :closable="false"
        title="改密成功后，服务端初始密码文件将自动删除，所有会话失效，需用新密码重新登录。"
        style="margin-bottom: 16px"
      />

      <el-form ref="formRef" :model="form" :rules="rules" label-width="110px">
        <el-form-item label="当前密码" prop="oldPassword">
          <el-input v-model="form.oldPassword" type="password" show-password autocomplete="off" placeholder="请输入当前密码" />
        </el-form-item>
        <el-form-item label="新密码" prop="newPassword">
          <el-input v-model="form.newPassword" type="password" show-password autocomplete="off" placeholder="请输入新密码" />
        </el-form-item>
        <el-form-item label="确认新密码" prop="confirmPassword">
          <el-input v-model="form.confirmPassword" type="password" show-password autocomplete="off" placeholder="请再次输入新密码" />
        </el-form-item>
      </el-form>

      <div class="cm-force-rules">
        <div :class="{ ok: ruleLen }">长度 10–64 位</div>
        <div :class="{ ok: ruleClasses }">至少包含大写字母、小写字母、数字、特殊符号中的 3 类</div>
        <div :class="{ ok: ruleNoAccount }">不得包含登录账号</div>
        <div :class="{ ok: ruleDiff }">不得与当前密码相同</div>
      </div>

      <div class="cm-toolbar" style="margin-top: 20px">
        <el-button type="primary" @click="submit">确认修改并重新登录</el-button>
        <el-button @click="logout">退出登录</el-button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useSessionStore } from '@/stores/session'
import { validatePassword } from '@/utils/password-rules'

const session = useSessionStore()
const router = useRouter()

const formRef = ref(null)
const form = ref({ oldPassword: '', newPassword: '', confirmPassword: '' })
const submitting = ref(false)

const account = computed(() => session.account)
const ruleLen = computed(() => form.value.newPassword.length >= 10 && form.value.newPassword.length <= 64)
const ruleClasses = computed(
  () => [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(form.value.newPassword)).length >= 3
)
const ruleNoAccount = computed(() => !!form.value.newPassword && !form.value.newPassword.toLowerCase().includes(account.value.toLowerCase()))
const ruleDiff = computed(() => !!form.value.newPassword && form.value.newPassword !== form.value.oldPassword)

const rules = {
  oldPassword: [{ required: true, message: '请输入当前密码', trigger: 'blur' }],
  newPassword: [
    { required: true, message: '请输入新密码', trigger: 'blur' },
    {
      validator: (_r, v, cb) => {
        if (!v) return cb()
        const err = validatePassword(v, account.value)
        cb(err ? new Error(err) : undefined)
      },
      trigger: 'blur'
    }
  ],
  confirmPassword: [
    { required: true, message: '请再次输入新密码', trigger: 'blur' },
    {
      validator: (_r, v, cb) => (v !== form.value.newPassword ? cb(new Error('两次输入的新密码不一致')) : cb()),
      trigger: 'blur'
    }
  ]
}

async function submit() {
  if (!formRef.value || submitting.value) return
  const ok = await formRef.value.validate().catch(() => false)
  if (!ok) return
  submitting.value = true
  try {
    await session.changePassword(form.value.oldPassword, form.value.newPassword, form.value.confirmPassword)
    ElMessage.success('密码已修改，请使用新密码重新登录')
    router.replace('/login')
  } catch (e) {
    ElMessage.error(e.message || '修改失败，请重试')
  } finally {
    submitting.value = false
  }
}

async function logout() {
  await session.logout()
  router.replace('/login')
}
</script>

<style scoped>
.cm-force {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--cm-page-bg);
  padding: 24px;
}

.cm-force-card {
  width: 560px;
  max-width: 100%;
  background: #fff;
  border: 1px solid var(--cm-border);
  border-radius: 10px;
  padding: 32px 36px;
}

.cm-force-card h1 {
  margin: 0 0 16px;
  font-size: 20px;
}

.cm-force-rules {
  background: #f5f7fa;
  border-radius: 6px;
  padding: 12px 16px;
  font-size: 13px;
  color: var(--cm-text-secondary);
  line-height: 1.9;
}

.cm-force-rules .ok {
  color: var(--cm-success);
}
</style>
