<template>
  <div class="cm-chart-panel">
    <div v-if="empty" class="cm-empty-tip">{{ emptyText }}</div>
    <div v-else ref="elRef" class="cm-chart" :style="{ height }"></div>
  </div>
</template>

<script setup>
// ECharts 按需引入的轻量封装：负责初始化、随数据刷新、窗口 resize、卸载时 dispose。
// 数据为空时由父组件传入 empty，改为展示空状态而不是零值图表。
import { ref, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import * as echarts from 'echarts/core'
import { BarChart, PieChart } from 'echarts/charts'
import { GridComponent, TooltipComponent, LegendComponent, TitleComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'

echarts.use([BarChart, PieChart, GridComponent, TooltipComponent, LegendComponent, TitleComponent, CanvasRenderer])

const props = defineProps({
  option: { type: Object, required: true },
  height: { type: String, default: '280px' },
  empty: { type: Boolean, default: false },
  emptyText: { type: String, default: '暂无数据' }
})

const emit = defineEmits(['chart-click'])

const elRef = ref(null)
let chart = null

function dispose() {
  if (chart) {
    chart.dispose()
    chart = null
  }
}

function render() {
  if (props.empty) {
    dispose()
    return
  }
  if (!elRef.value) return
  if (!chart) {
    chart = echarts.init(elRef.value)
    chart.on('click', (params) => emit('chart-click', params))
  }
  chart.setOption(props.option, true)
  chart.resize()
}

function onResize() {
  if (chart) chart.resize()
}

watch(
  () => [props.option, props.empty],
  () => {
    nextTick(render)
  },
  { deep: true }
)

onMounted(() => {
  render()
  window.addEventListener('resize', onResize)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize)
  dispose()
})
</script>

<style scoped>
.cm-chart-panel {
  min-width: 0;
}

.cm-chart {
  width: 100%;
}
</style>
