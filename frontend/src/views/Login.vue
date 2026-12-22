<template>
  <div class="cm-login">
    <div class="cm-login-brand">
      <div class="cm-login-glow"></div>
      <div class="cm-login-brand-inner">
        <div class="cm-login-logo">
          <img class="cm-login-mark" src="/logo.png" alt="CertiMax" />
          <div>
            <div class="cm-login-name">CertiMax</div>
            <div class="cm-login-sub">企业凭证台账管理系统</div>
          </div>
        </div>

        <div class="cm-login-pitch">
          <div class="cm-login-eyebrow">ENTERPRISE CREDENTIAL GOVERNANCE</div>
          <h2>凭证全生命周期<br />合规管控平台</h2>
          <p>统一登记、智能预警、闭环续期、全程可审计——让每一份凭证都在管控之中。</p>
          <div class="cm-login-features">
            <div class="cm-login-feature">
              <span class="cm-login-feature-icon">◈</span>
              <div><b>四类凭证统一台账</b><small>资质证照 · 个人证书 · CA 证书 · 平台账号</small></div>
            </div>
            <div class="cm-login-feature">
              <span class="cm-login-feature-icon">◷</span>
              <div><b>多级到期智能预警</b><small>五级预警直达责任人与经办人</small></div>
            </div>
            <div class="cm-login-feature">
              <span class="cm-login-feature-icon">↻</span>
              <div><b>续期流程闭环管理</b><small>任务 · 证据 · 到期日自动回写</small></div>
            </div>
            <div class="cm-login-feature">
              <span class="cm-login-feature-icon">◇</span>
              <div><b>敏感信息加密审计</b><small>AES-256-GCM 加密，查看全程留痕</small></div>
            </div>
          </div>
        </div>

        <div class="cm-login-foot">
          <span>© {{ currentYear }} CertiMax Contributors</span>
          <span class="cm-login-foot-sep">·</span>
          <span class="cm-login-version" :title="`版本 ${displayVersion()}`">
            <el-icon><InfoFilled /></el-icon>{{ displayVersion() }}
          </span>
        </div>
      </div>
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
import { InfoFilled } from '@element-plus/icons-vue'
import { useRoute, useRouter } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import { displayVersion } from '@/utils/version'

const session = useSessionStore()
const isDev = computed(() => import.meta.env.DEV)
// 动态年份：跨年自动更新，无需改代码
const currentYear = new Date().getFullYear()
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
  width: 46%;
  min-height: 100vh;
  background:
    radial-gradient(900px 460px at 8% 8%, rgba(62, 116, 245, 0.22), transparent 62%),
    radial-gradient(720px 420px at 92% 92%, rgba(28, 63, 140, 0.28), transparent 60%),
    linear-gradient(160deg, #0f1c33 0%, #13244a 55%, #0d1830 100%);
  color: #d6deea;
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 56px 64px;
}

/* 细网格纹理，提升质感但不喧宾夺主 */
.cm-login-glow {
  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0.35;
  background-image:
    linear-gradient(rgba(255, 255, 255, 0.035) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255, 255, 255, 0.035) 1px, transparent 1px);
  background-size: 48px 48px;
  mask-image: radial-gradient(circle at 30% 30%, #000 0%, transparent 78%);
}

.cm-login-brand-inner {
  position: relative;
  width: 100%;
  max-width: 520px;
  display: flex;
  flex-direction: column;
}

.cm-login-logo {
  display: flex;
  align-items: center;
  gap: 14px;
}

.cm-login-mark {
  width: 54px;
  height: 54px;
  border-radius: 14px;
  object-fit: cover;
  flex-shrink: 0;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.35);
}

.cm-login-name {
  font-size: 24px;
  font-weight: 700;
  letter-spacing: 0.6px;
  color: #fff;
}

.cm-login-sub {
  font-size: 13px;
  color: #9fb0c9;
  margin-top: 4px;
  letter-spacing: 1.5px;
}

.cm-login-pitch {
  margin-top: 72px;
}

.cm-login-eyebrow {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 2.4px;
  color: #5f8bf0;
  margin-bottom: 18px;
}

.cm-login-pitch h2 {
  color: #fff;
  font-size: 40px;
  font-weight: 700;
  line-height: 1.32;
  letter-spacing: 0.5px;
  margin: 0 0 20px;
}

.cm-login-pitch p {
  color: #9fb0c9;
  font-size: 14px;
  line-height: 1.9;
  margin: 0 0 36px;
  max-width: 440px;
}

.cm-login-features {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 18px 22px;
}

.cm-login-feature {
  display: flex;
  align-items: flex-start;
  gap: 11px;
}

.cm-login-feature-icon {
  flex-shrink: 0;
  width: 34px;
  height: 34px;
  border-radius: 9px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
  color: #8fb0ff;
  background: rgba(90, 135, 240, 0.14);
  border: 1px solid rgba(120, 160, 255, 0.2);
}

.cm-login-feature b {
  display: block;
  color: #e7edf8;
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 4px;
}

.cm-login-feature small {
  display: block;
  color: #7f92b0;
  font-size: 11px;
  line-height: 1.6;
}

.cm-login-foot {
  margin-top: 64px;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: #6f819c;
}

.cm-login-foot-sep { opacity: 0.6; }

.cm-login-version {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 10px;
  line-height: 1;
  padding: 3px 6px;
  border-radius: 4px;
  color: #c2cde0;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.1);
}

.cm-login-version .el-icon { font-size: 11px; }

@media (max-width: 980px) {
  .cm-login-brand { display: none; }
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
