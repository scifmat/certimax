import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import 'element-plus/dist/index.css'
import * as ElementPlusIconsVue from '@element-plus/icons-vue'
import App from './App.vue'
import router from './router'
import { setAuthHandlers } from './utils/request'
import { useSessionStore } from './stores/session'
import './styles/index.css'

const app = createApp(App)
const pinia = createPinia()
app.use(pinia)
app.use(router)
app.use(ElementPlus, { locale: zhCn })
// 图标全局注册，页面中直接使用 <el-icon><Search /></el-icon>
for (const [key, component] of Object.entries(ElementPlusIconsVue)) {
  app.component(key, component)
}

// 全局认证失效处理：401 跳登录，强制改密跳改密页
const session = useSessionStore(pinia)
setAuthHandlers({
  unauthorized: () => {
    session.clear()
    if (router.currentRoute.value.name !== 'login') router.replace({ path: '/login', query: { expired: 'expired' } })
  },
  passwordChangeRequired: () => {
    if (router.currentRoute.value.name !== 'change-password') router.replace({ name: 'change-password' })
  }
})

app.mount('#app')
