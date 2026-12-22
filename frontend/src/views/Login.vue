<template>
  <div class="cm-login">
    <div class="cm-login-brand">
      <div class="cm-login-logo">
        <img class="cm-login-mark" src="/logo.png" alt="企业凭证台账管理系统" />
        <div>
          <div class="cm-login-name">企业凭证台账管理系统</div>
          <div class="cm-login-sub">CertiMax · 企业凭证台账管理系统</div>
        </div>
      </div>
      <div class="cm-login-pitch">
        <h2>把有效期、归属关系与续期动作绑在一起</h2>
        <p>到期之前有人知道、有人行动、有记录可查。</p>
        <ul>
          <li>资质证照、员工个人证书、CA 数字证书、平台账号凭据统一台账</li>
          <li>多级到期预警，站内通知直达责任人与经办人</li>
          <li>续期任务闭环：状态、证据、到期日回写</li>
          <li>敏感信息加密存储，默认脱敏，查看全程审计</li>
        </ul>
      </div>
      <div class="cm-login-foot">企业凭证台账管理系统 · {{ displayVersion() }} · 单机部署</div>
    </div>

    <div class="cm-login-main">
      <div class="cm-login-card">
        <h1>登录</h1>
        <el-alert
          v-if="expiredText"
          type="warning"
          show-icon
          :closable="false"
          :title="expiredText"
          style="margin-bottom: 16px"
        />
        <el-alert
          v-if="error"
          type="error"
          show-icon
          :closable="false"
          :title="error"
          style="margin-bottom: 16px"
        />

        <el-form :model="form" label-position="top" @keyup.enter="submit">
          <el-form-item label="登录账号">
            <el-input v-model="form.account" placeholder="请输入登录账号" autocomplete="off" />
          </el-form-item>
          <el-form-item label="密码">
            <el-input v-model="form.password" type="password" show-password placeholder="请输入密码" autocomplete="off" />
          </el-form-item>
          <el-button type="primary" style="width: 100%" :loading="loading" @click="submit">登录</el-button>
        </el-form>

        <div class="cm-login-note">
          本系统不提供用户注册与自助找回密码。账号由系统管理员创建，忘记密码请联系系统管理员重置。
        </div>

        <div v-if="isDev" class="cm-login-demo">
          <div class="cm-login-demo-title">首次使用（开发环境提示）</div>
          <div class="cm-muted cm-small" style="line-height: 1.8">
            系统首次启动时会自动创建超级管理员，初始账号与随机密码在服务端生成：<br />
            · 若未设置环境变量，初始密码写入 <code>backend/data/bootstrap/admin-initial-password.txt</code>，并在启动日志提示一次；<br />
            · 首次登录将被强制修改密码，改密成功后初始密码文件自动删除；<br />
            · 其余账号由系统管理员在"用户管理"中创建。连续输错 5 次密码将锁定 15 分钟。
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import { displayVersion } from '@/utils/version'

const session = useSessionStore()
const isDev = computed(() => import.meta.env.DEV)
const route = useRoute()
const router = useRouter()

const form = ref({ account: '', password: '' })
const error = ref('')
const loading = ref(false)

const expiredText = computed(() => {
  const r = route.query.expired
  if (!r) return ''
  return r === 'idle' ? '因超过 30 分钟无操作，会话已失效，请重新登录。' : '登录会话已过期，请重新登录。'
})

async function submit() {
  error.value = ''
  if (!form.value.account || !form.value.password) {
    error.value = '请输入登录账号与密码'
    return
  }
  loading.value = true
  try {
    const res = await session.login(form.value.account, form.value.password)
    if (res.mustChangePassword) {
      router.replace('/change-password')
      return
    }
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/dashboard'
    router.replace(redirect)
  } catch (e) {
    error.value = e.message || '登录失败，请稍后重试'
  } finally {
    loading.value = false
  }
}
</script>

<style scoped>
.cm-login {
  display: flex;
  min-height: 100vh;
}

.cm-login-brand {
  width: 44%;
  background: var(--cm-sidebar-bg);
  color: #d6deea;
  padding: 48px 56px;
  display: flex;
  flex-direction: column;
}

.cm-login-logo {
  display: flex;
  align-items: center;
  gap: 12px;
}

.cm-login-mark {
  width: 52px;
  height: 52px;
  border-radius: 12px;
  object-fit: cover;
  flex-shrink: 0;
}

.cm-login-name {
  font-size: 20px;
  font-weight: 700;
  color: #fff;
}

.cm-login-sub {
  font-size: 12px;
  color: #8fa0ba;
  margin-top: 2px;
}

.cm-login-pitch {
  margin-top: 72px;
}

.cm-login-pitch h2 {
  color: #fff;
  font-size: 24px;
  line-height: 1.5;
  margin: 0 0 12px;
}

.cm-login-pitch p {
  color: #9fb0c9;
  margin: 0 0 28px;
}

.cm-login-pitch ul {
  padding-left: 18px;
  margin: 0;
  line-height: 2;
  color: #c2cde0;
}

.cm-login-foot {
  margin-top: auto;
  font-size: 12px;
  color: #6f819c;
}

.cm-login-main {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32px;
}

.cm-login-card {
  width: 560px;
  max-width: 100%;
  background: #fff;
  border: 1px solid var(--cm-border);
  border-radius: 10px;
  padding: 32px 36px;
}

.cm-login-card h1 {
  margin: 0 0 20px;
  font-size: 22px;
}

.cm-login-note {
  margin-top: 16px;
  padding: 10px 12px;
  background: #f5f7fa;
  border-radius: 6px;
  font-size: 13px;
  color: var(--cm-text-secondary);
}

.cm-login-demo {
  margin-top: 20px;
  border-top: 1px dashed var(--cm-border);
  padding-top: 16px;
}

.cm-login-demo-title {
  font-weight: 600;
  margin-bottom: 8px;
}

.cm-login-demo table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.cm-login-demo th,
.cm-login-demo td {
  text-align: left;
  padding: 6px 8px;
  border-bottom: 1px solid #eef1f5;
}

.cm-login-demo th {
  color: var(--cm-text-secondary);
  font-weight: 500;
}

.cm-login-demo tbody tr {
  cursor: pointer;
}

.cm-login-demo tbody tr:hover {
  background: #f6f8fb;
}
</style>
