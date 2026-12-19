<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from './AppIcon.vue'
import { useSession } from '@/stores/session'

const session = useSession()
const label = computed(() => session.dark ? '切换浅色主题' : '切换深色主题')
</script>

<template>
  <a-button type="text" :aria-label="label" :title="label" @click="session.toggleTheme">
    <AppIcon :name="session.dark ? 'sun' : 'moon'" />
  </a-button>
</template>
<style scoped>
button { width: 34px; padding: 0; color: var(--muted); }
</style>
