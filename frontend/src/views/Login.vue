<template>
  <div class="cm-login">
    <div class="cm-login-brand">
      <div class="cm-login-glow" aria-hidden="true"></div>
      <div class="cm-login-grid" aria-hidden="true"></div>
      <svg class="cm-login-rings" viewBox="0 0 620 620" fill="none" aria-hidden="true">
        <circle cx="330" cy="310" r="260" stroke="currentColor" stroke-width="1" />
        <circle cx="330" cy="310" r="196" stroke="currentColor" stroke-width="1" />
        <circle cx="330" cy="310" r="132" stroke="currentColor" stroke-width="1" />
        <path d="M-40 470 L470 -40 M60 640 L640 60" stroke="currentColor" stroke-width="1" />
      </svg>

      <!-- 顶部品牌区 -->
      <div class="cm-login-top">
        <div class="cm-login-logo">
          <img class="cm-login-mark" :src="brand.resolvedLogo" :alt="brand.nameZh" @error="onLogoError" />
          <div class="cm-login-brand-text">
            <div class="cm-login-name" :title="brand.nameEn">{{ brand.nameEn }}</div>
            <div class="cm-login-sub" :title="brand.nameZh">{{ brand.nameZh }}</div>
          </div>
        </div>
        <span class="cm-login-version" :title="`版本 ${displayVersion()}`">
          <el-icon><InfoFilled /></el-icon>{{ displayVersion() }}
        </span>
      </div>

      <!-- 中部主视觉区 -->
      <div class="cm-login-pitch">
        <div class="cm-login-eyebrow">
          <span class="cm-login-eyebrow-dot"></span>
          企业级凭证治理 · 全生命周期合规
        </div>
        <h2>凭证全生命周期管控<br /><span class="cm-login-accent">到期、续期、审计一站闭环</span></h2>
        <p>统一登记资质、个人证书、CA 证书、平台账号与知识产权，自动预警到期风险，续期任务与证据全程留痕。</p>

        <div class="cm-login-features">
          <div class="cm-login-feature">
            <span class="cm-login-feature-icon"><el-icon :size="18"><Document /></el-icon></span>
            <div class="cm-login-feature-text">
              <b>多类凭证统一台账</b>
              <small>资质证照 · 个人证书 · CA 证书 · 平台账号 · 知识产权</small>
            </div>
          </div>
          <div class="cm-login-feature">
            <span class="cm-login-feature-icon"><el-icon :size="18"><Bell /></el-icon></span>
            <div class="cm-login-feature-text">
              <b>多级到期智能预警</b>
              <small>五级预警直达责任人与经办人</small>
            </div>
          </div>
          <div class="cm-login-feature">
            <span class="cm-login-feature-icon"><el-icon :size="18"><RefreshRight /></el-icon></span>
            <div class="cm-login-feature-text">
              <b>续期流程闭环管理</b>
              <small>任务、证据、到期日自动回写</small>
            </div>
          </div>
          <div class="cm-login-feature">
            <span class="cm-login-feature-icon"><el-icon :size="18"><Lock /></el-icon></span>
            <div class="cm-login-feature-text">
              <b>敏感信息加密审计</b>
              <small>AES-256-GCM 加密，查看全程留痕</small>
            </div>
          </div>
        </div>
      </div>

      <!-- 底部版权区 -->
      <div class="cm-login-foot">
        <span>© {{ currentYear }} {{ brand.nameEn }} Contributors</span>
        <span class="cm-login-foot-sep">·</span>
        <span>MIT License</span>
        <span class="cm-login-foot-sep">·</span>
        <span>{{ displayVersion() }}</span>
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
          <el-button type="primary" size="large" style="width: 100%" :loading="loading" @click="submit">登录</el-button>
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
            · 其余账号由系统管理员在"系统用户管理"中创建。连续输错 5 次密码将锁定 15 分钟。
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { InfoFilled, Document, Bell, RefreshRight, Lock } from '@element-plus/icons-vue'
import { useRoute, useRouter } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import { displayVersion } from '@/utils/version'
import { useBrandStore } from '@/stores/brand'

const session = useSessionStore()
const isDev = computed(() => import.meta.env.DEV)
// 动态年份：跨年自动更新，无需改代码
const currentYear = new Date().getFullYear()
const route = useRoute()
const router = useRouter()

const brand = useBrandStore()
const form = ref({ account: '', password: '' })
function onLogoError(e) {
  const img = e?.target
  if (img && img.src !== brand.defaultLogoUrl) img.src = brand.defaultLogoUrl
}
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
    // 429 提示由后端携带等待秒数；无秒数时保留原兜底文案，账号锁定提示不受影响
    error.value = e.message || (e.retryAfterSeconds ? `登录请求过于频繁，请 ${e.retryAfterSeconds} 秒后再试` : '登录失败，请稍后重试')
  } finally {
    loading.value = false
  }
}
</script>

<style scoped>
.cm-login,
.cm-login * {
  box-sizing: border-box;
}

.cm-login {
  display: flex;
  min-height: 100vh;
  width: 100%;
  overflow-x: hidden;
}

/* ---------- 左侧品牌主视觉 ---------- */
.cm-login-brand {
  position: relative;
  width: 51%;
  min-height: 100vh;
  flex-shrink: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 24px;
  padding: 34px clamp(28px, 3.6vw, 52px) 26px;
  color: #d6deea;
  background: linear-gradient(155deg, #0B1220 0%, #0F1D36 52%, #0A1428 100%);
}

.cm-login-glow,
.cm-login-grid,
.cm-login-rings {
  position: absolute;
  pointer-events: none;
  inset: 0;
}

.cm-login-glow {
  background:
    radial-gradient(620px 380px at 6% 4%, rgba(56, 116, 245, 0.20), transparent 64%),
    radial-gradient(560px 420px at 96% 92%, rgba(28, 88, 190, 0.22), transparent 62%);
}

.cm-login-grid {
  opacity: 0.32;
  background-image:
    linear-gradient(rgba(255, 255, 255, 0.035) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255, 255, 255, 0.035) 1px, transparent 1px);
  background-size: 44px 44px;
  mask-image: radial-gradient(circle at 28% 42%, #000 0%, transparent 78%);
}

.cm-login-rings {
  width: 620px;
  height: 620px;
  top: -70px;
  right: -190px;
  color: rgba(126, 170, 255, 0.12);
}

.cm-login-top,
.cm-login-pitch,
.cm-login-foot {
  position: relative;
  z-index: 1;
}

.cm-login-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}

.cm-login-logo {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.cm-login-mark {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  object-fit: cover;
  flex-shrink: 0;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
}

.cm-login-brand-text {
  min-width: 0;
  overflow: hidden;
}

.cm-login-name {
  font-size: 18px;
  overflow: hidden;
  text-overflow: ellipsis;
  font-weight: 700;
  letter-spacing: 0.4px;
  line-height: 1.25;
  color: #fff;
}

.cm-login-sub {
  font-size: 12px;
  color: #9fb0c9;
  margin-top: 3px;
  letter-spacing: 0.8px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cm-login-version {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  font-size: 11px;
  line-height: 1;
  padding: 5px 8px;
  border-radius: 6px;
  color: #c2cde0;
  background: rgba(255, 255, 255, 0.07);
  border: 1px solid rgba(255, 255, 255, 0.1);
}

.cm-login-version .el-icon {
  font-size: 11px;
}

.cm-login-pitch {
  max-width: 580px;
}

.cm-login-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0.6px;
  color: #bcd0f5;
  padding: 6px 13px;
  border-radius: 999px;
  background: rgba(90, 135, 240, 0.12);
  border: 1px solid rgba(120, 160, 255, 0.22);
  margin-bottom: 22px;
}

.cm-login-eyebrow-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #59a5ff;
  box-shadow: 0 0 8px rgba(89, 165, 255, 0.8);
}

.cm-login-pitch h2 {
  margin: 0 0 14px;
  font-size: clamp(30px, 2.9vw, 42px);
  font-weight: 700;
  line-height: 1.25;
  letter-spacing: 0.2px;
  color: #fff;
}

.cm-login-accent {
  background: linear-gradient(96deg, #7cb0ff 0%, #5ee0d8 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

.cm-login-pitch p {
  margin: 0 0 26px;
  max-width: 520px;
  font-size: 14px;
  line-height: 1.8;
  color: #9fb0c9;
}

.cm-login-features {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

.cm-login-feature {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  min-width: 0;
  min-height: 96px;
  height: 100%;
  padding: 15px 16px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.09);
  backdrop-filter: blur(4px);
}

.cm-login-feature-icon {
  width: 38px;
  height: 38px;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 10px;
  color: #8fb0ff;
  background: rgba(90, 135, 240, 0.14);
  border: 1px solid rgba(120, 160, 255, 0.2);
}

.cm-login-feature-text {
  min-width: 0;
  padding-top: 1px;
}

.cm-login-feature b {
  display: block;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.45;
  color: #e7edf8;
  margin-bottom: 4px;
}

.cm-login-feature small {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  font-size: 12px;
  line-height: 1.55;
  color: #8fa0ba;
}

.cm-login-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: #6f819c;
  white-space: nowrap;
}

.cm-login-foot-sep {
  opacity: 0.6;
}

/* ---------- 右侧登录卡 ---------- */
.cm-login-main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32px;
  background: linear-gradient(180deg, #f7f9fc 0%, #f1f4f9 100%);
}

.cm-login-card {
  width: 440px;
  max-width: 100%;
  background: #fff;
  border: 1px solid var(--cm-border);
  border-radius: 12px;
  padding: 36px 38px;
  box-shadow: 0 18px 48px rgba(15, 29, 54, 0.08);
}

.cm-login-card h1 {
  margin: 0 0 22px;
  font-size: 22px;
  font-weight: 600;
  color: var(--cm-text);
}

.cm-login-card :deep(.el-input__wrapper) {
  min-height: 40px;
}

.cm-login-card :deep(.el-button--large) {
  height: 42px;
  margin-top: 4px;
  font-weight: 600;
}

.cm-login-note {
  margin-top: 18px;
  padding: 10px 12px;
  background: #f5f7fa;
  border-radius: 6px;
  font-size: 13px;
  line-height: 1.7;
  color: var(--cm-text-secondary);
}

.cm-login-demo {
  margin-top: 20px;
  border-top: 1px dashed var(--cm-border);
  padding-top: 16px;
}

.cm-login-demo-title {
  font-weight: 600;
  margin-bottom: 6px;
}

/* ---------- 响应式 ---------- */
@media (max-height: 700px) and (min-width: 1025px) {
  .cm-login-brand {
    padding-top: 24px;
    padding-bottom: 18px;
    gap: 16px;
  }
  .cm-login-eyebrow {
    margin-bottom: 14px;
  }
  .cm-login-pitch p {
    margin-bottom: 16px;
  }
  .cm-login-features {
    gap: 10px;
  }
  .cm-login-feature {
    min-height: 76px;
    padding: 12px 14px;
  }
  .cm-login-card {
    padding: 26px 30px;
  }
}

@media (max-width: 1024px) {
  .cm-login {
    flex-direction: column;
  }
  .cm-login-brand {
    width: 100%;
    min-height: auto;
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    padding: 14px 24px;
  }
  .cm-login-pitch,
  .cm-login-rings,
  .cm-login-foot {
    display: none;
  }
  .cm-login-main {
    flex: 1;
    padding: 24px 20px;
  }
  .cm-login-card {
    padding: 28px 26px;
  }
}
</style>
