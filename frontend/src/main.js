import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus, { ElMessage } from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import 'element-plus/dist/index.css'
import * as ElementPlusIconsVue from '@element-plus/icons-vue'
import App from './App.vue'
import router from './router'
import { setAuthHandlers } from './utils/request'
import { useSessionStore } from './stores/session'
import { useBrandStore } from './stores/brand'
import { showMessageOnce } from './utils/feedback'
import './styles/index.css'

// 全局错误提示去重：拦截器与页面 catch 同时报同一 403 时只显示一次
const rawError = ElMessage.error.bind(ElMessage)
ElMessage.error = (message, ...rest) => (typeof message === 'string' ? showMessageOnce('error', message, ...rest) : rawError(message, ...rest))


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

// 登录前拉取公开品牌信息（失败回退默认），不阻塞挂载；
// 等待路由首次解析完成后再按当前页标题应用，避免品牌接口慢于路由初始化时覆盖「登录 · ...」等页面标题
app.mount('#app')
router.isReady().then(() => {
  useBrandStore(pinia).loadBrand(router.currentRoute.value?.meta?.title)
})
