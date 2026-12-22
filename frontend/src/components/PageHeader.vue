<template>
  <div class="cm-page-header">
    <div class="cm-page-header-text">
      <h2 class="cm-page-title">{{ title }}</h2>
      <div v-if="subtitle" class="cm-page-sub">{{ subtitle }}</div>
    </div>
    <div class="cm-toolbar-right">
      <slot name="actions" />
    </div>
  </div>
</template>

<script setup>
defineProps({
  title: { type: String, required: true },
  subtitle: { type: String, default: '' }
})
</script>

<style scoped>
.cm-page-header {
  display: flex;
  align-items: flex-start;
  gap: 16px;
  margin-bottom: 12px;
}

.cm-page-title {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  line-height: 1.4;
}

.cm-page-sub {
  margin-top: 2px;
  font-size: 13px;
  color: var(--cm-text-secondary);
}
</style>
