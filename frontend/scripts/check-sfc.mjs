// 临时工具：检查单个 Vue 单文件组件的语法与模板错误（不解析导入，不写 dist）
// 用法：node .check-sfc.mjs src/views/a.vue src/views/b.vue
import { readFileSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'

let bad = 0
for (const f of process.argv.slice(2)) {
  const src = readFileSync(f, 'utf-8')
  const { descriptor, errors } = parse(src, { filename: f })
  if (errors.length) {
    bad += 1
    console.log('PARSE ERROR', f, errors.map((e) => e.message).join(' | '))
    continue
  }
  try {
    if (descriptor.script || descriptor.scriptSetup) compileScript(descriptor, { id: f })
    if (descriptor.template) {
      const r = compileTemplate({ source: descriptor.template.content, filename: f, id: f })
      if (r.errors.length) {
        bad += 1
        console.log('TEMPLATE ERROR', f, r.errors.map((e) => e.message || String(e)).join(' | '))
        continue
      }
    }
    console.log('ok', f)
  } catch (e) {
    bad += 1
    console.log('COMPILE ERROR', f, e.message)
  }
}
process.exit(bad ? 1 : 0)
