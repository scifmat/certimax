<!-- 统一部门树选择器：默认展开首个顶级（或已选部门所在顶级）、顶级手风琴、点击名称选本级、点击箭头展开下级 -->
<template>
  <div class="cm-dept-tree-select" :style="{ width }">
    <el-tree-select
      v-if="data && data.length"
      :model-value="modelValue"
      :data="data"
      node-key="id"
      :props="{ label: 'name', children: 'children' }"
      check-strictly
      accordion
      :expand-on-click-node="false"
      :render-after-expand="false"
      :default-expanded-keys="defaultExpandedKeys"
      :clearable="clearable"
      :disabled="disabled"
      :filterable="filterable"
      :placeholder="placeholder"
      :popper-class="popperClass"
      :fit-input-width="false"
      @update:model-value="emit('update:modelValue', $event)"
      @change="emit('change', $event)"
    />
  </div>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  modelValue: { type: [Number, String, null], default: null },
  data: { type: Array, default: () => [] },
  placeholder: { type: String, default: '请选择部门' },
  clearable: { type: Boolean, default: true },
  disabled: { type: Boolean, default: false },
  filterable: { type: Boolean, default: false },
  width: { type: String, default: '100%' },
  showTip: { type: Boolean, default: true },
  // 筛选场景可传「含下级」提示，避免「选本级」误导；表单场景保持默认选本级语义
  tip: { type: String, default: '点击部门名称选择本级，点击箭头展开下级' }
})
const emit = defineEmits(['update:modelValue', 'change'])

// popper 被 Teleport 到 body，不能继承组件实例的 CSS 变量；改用附加 class 区分筛选「含下级」提示
const popperClass = computed(() => {
  if (!props.showTip) return undefined
  return props.tip !== '点击部门名称选择本级，点击箭头展开下级'
    ? 'cm-dept-tree-popper cm-dept-tree-popper-inclusive'
    : 'cm-dept-tree-popper'
})

function findPath(nodes, targetId, trail = []) {
  for (const n of nodes || []) {
    const next = [...trail, n.id]
    if (n.id === targetId) return next
    const hit = findPath(n.children, targetId, next)
    if (hit) return hit
  }
  return null
}

// 默认展开已选部门所在顶级（并展开到已选节点），否则展开第一个顶级；
// accordion 保证切换展开另一个顶级时其余顶级自动折叠。
const defaultExpandedKeys = computed(() => {
  const nodes = props.data || []
  if (!nodes.length) return []
  const path = props.modelValue !== null && props.modelValue !== undefined && props.modelValue !== ''
    ? findPath(nodes, props.modelValue)
    : null
  return path && path.length ? path : [nodes[0].id]
})
</script>

<style>
/* 宽度由外层容器按 width prop 固定，避免行内表单中塌缩成清空按钮宽的方块 */
.cm-dept-tree-select {
  display: inline-block;
  flex: 0 0 auto;
  max-width: 100%;
}
.cm-dept-tree-select .el-select {
  width: 100% !important;
}
.cm-dept-tree-select .el-select__wrapper {
  width: 100%;
  min-width: 0;
  overflow: hidden;
}
.cm-dept-tree-select .el-select__selected-item {
  flex: 1 1 auto;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 下拉顶部提示：点击名称选本级，点击箭头展开下级 */
.cm-dept-tree-popper .el-select-dropdown__wrap::before {
  content: '点击部门名称选择本级，点击箭头展开下级';
  display: block;
  padding: 7px 12px;
  font-size: 12px;
  line-height: 1.4;
  color: #8b95a5;
  border-bottom: 1px solid #eef1f5;
  white-space: nowrap;
}
.cm-dept-tree-popper-inclusive .el-select-dropdown__wrap::before {
  content: '点击部门名称选择本级（筛选含下级），点击箭头展开下级';
}
/* popper-class 同时挂在外层 .el-popper 与内层 .el-select-dropdown 上，分别限制宽度 */
.el-popper.cm-dept-tree-popper {
  max-width: min(460px, 92vw) !important;
  overflow: hidden;
}
.el-select-dropdown.cm-dept-tree-popper {
  min-width: 240px !important;
  max-width: min(460px, 92vw) !important;
}
.cm-dept-tree-popper .el-tree-node__label {
  font-size: 13px;
}
</style>
