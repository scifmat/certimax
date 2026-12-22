<template>
  <div class="cm-stat" :class="[`is-${tone}`, { 'is-clickable': clickable }]" @click="clickable && $emit('click')">
    <div class="cm-stat-label">{{ label }}</div>
    <div class="cm-stat-value">{{ value }}</div>
    <div v-if="hint" class="cm-stat-hint">{{ hint }}</div>
  </div>
</template>

<script setup>
defineProps({
  label: { type: String, required: true },
  value: { type: [String, Number], required: true },
  hint: { type: String, default: '' },
  tone: { type: String, default: 'default' }, // default | primary | success | warning | danger
  clickable: { type: Boolean, default: false }
})
defineEmits(['click'])
</script>

<style scoped>
.cm-stat {
  background: #fff;
  border: 1px solid var(--cm-border);
  border-radius: 8px;
  padding: 14px 16px;
  min-width: 0;
}

.cm-stat.is-clickable {
  cursor: pointer;
  transition: box-shadow 0.15s, border-color 0.15s;
}

.cm-stat.is-clickable:hover {
  border-color: var(--cm-primary);
  box-shadow: 0 2px 8px rgba(36, 86, 214, 0.12);
}

.cm-stat-label {
  font-size: 13px;
  color: var(--cm-text-secondary);
}

.cm-stat-value {
  font-size: 26px;
  font-weight: 700;
  margin-top: 6px;
  line-height: 1.2;
}

.cm-stat-hint {
  font-size: 12px;
  color: #9aa4b2;
  margin-top: 4px;
}

.cm-stat.is-primary .cm-stat-value {
  color: var(--cm-primary);
}

.cm-stat.is-success .cm-stat-value {
  color: var(--cm-success);
}

.cm-stat.is-warning .cm-stat-value {
  color: var(--cm-warning);
}

.cm-stat.is-danger .cm-stat-value {
  color: var(--cm-danger);
}
</style>
