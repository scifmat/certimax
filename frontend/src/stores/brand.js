// 全局品牌状态：登录前与登录后共用公开接口 GET /api/branding，失败回退默认品牌，不阻塞登录。
// document.title 统一规则：有页面标题时「页面名 · 英文名 中文名」，无页面标题时「英文名 中文名」。
// 示例：登录 · CertiMax 企业凭证管理平台 / 凭证台账 · CertiMax 企业凭证管理平台
import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

const DEFAULTS = {
  nameEn: 'CertiMax',
  nameZh: '企业凭证管理平台',
  logoUrl: '/api/branding/logo',
  logoVersion: 'default',
  logoMime: 'image/png',
  defaultLogoUrl: '/logo.png'
}

export const useBrandStore = defineStore('brand', () => {
  const nameEn = ref(DEFAULTS.nameEn)
  const nameZh = ref(DEFAULTS.nameZh)
  const logoUrl = ref(DEFAULTS.logoUrl)
  const logoVersion = ref(DEFAULTS.logoVersion)
  const logoMime = ref(DEFAULTS.logoMime)
  const defaultLogoUrl = ref(DEFAULTS.defaultLogoUrl)
  const loaded = ref(false)

  // 版本参数确保配置 Logo 后当前页与刷新后的 favicon/图片缓存即时失效
  const resolvedLogo = computed(() => `${logoUrl.value || defaultLogoUrl.value}?v=${encodeURIComponent(logoVersion.value)}`)
  const fullTitle = computed(() => `${nameEn.value} ${nameZh.value}`)

  function applyTitle(routeTitle = '') {
    document.title = routeTitle ? `${routeTitle} · ${fullTitle.value}` : fullTitle.value
  }

  function applyIcon() {
    let link = document.querySelector('link[rel~="icon"]')
    if (!link) {
      link = document.createElement('link')
      link.rel = 'icon'
      document.head.appendChild(link)
    }
    link.type = logoMime.value || 'image/png'
    link.href = resolvedLogo.value
  }

  function applyToDocument(routeTitle) {
    if (routeTitle !== undefined) applyTitle(routeTitle)
    else applyTitle('')
    applyIcon()
  }

  function assign(data) {
    nameEn.value = String(data?.nameEn || DEFAULTS.nameEn).trim() || DEFAULTS.nameEn
    nameZh.value = String(data?.nameZh || DEFAULTS.nameZh).trim() || DEFAULTS.nameZh
    logoUrl.value = String(data?.logoUrl || DEFAULTS.logoUrl)
    logoVersion.value = String(data?.logoVersion || 'default')
    logoMime.value = String(data?.logoMime || DEFAULTS.logoMime)
    defaultLogoUrl.value = String(data?.defaultLogoUrl || DEFAULTS.defaultLogoUrl)
    loaded.value = true
  }

  function reset() {
    assign(DEFAULTS)
    applyToDocument()
  }

  async function loadBrand(routeTitle) {
    try {
      const res = await fetch('/api/branding', { headers: { 'X-Requested-With': 'XMLHttpRequest' } })
      if (!res.ok) throw new Error('branding unavailable')
      const body = await res.json()
      if (body?.code !== 0 || !body.data) throw new Error('branding invalid')
      assign(body.data)
    } catch {
      assign(DEFAULTS)
    }
    applyToDocument(routeTitle)
    return { nameEn: nameEn.value, nameZh: nameZh.value }
  }

  function setBrand(data, routeTitle) {
    assign(data)
    applyToDocument(routeTitle)
  }

  return { nameEn, nameZh, logoUrl, logoVersion, logoMime, defaultLogoUrl, loaded,
    resolvedLogo, fullTitle, applyTitle, applyIcon, applyToDocument, loadBrand, setBrand, reset }
})
