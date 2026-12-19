<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { SearchOutlined } from '@ant-design/icons-vue'

const props = defineProps<{ items: { key: string; label: string }[] }>()
const emit = defineEmits<{ select: [string] }>()
const open = ref(false)
const input = ref<{ focus: () => void }>()
watch(input, field => field?.focus(), { flush: 'post' })
const query = ref('')
const index = ref(0)
const results = computed(() => props.items.filter(m => m.label.includes(query.value.trim())))
const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'

function show() {
  query.value = ''
  index.value = 0
  open.value = true
}
function onKey(event: KeyboardEvent) {
  if ((!event.ctrlKey && !event.metaKey) || event.key.toLowerCase() !== 'k') return
  if (document.fullscreenElement || document.querySelector('[aria-modal=true]')) return
  event.preventDefault()
  show()
}
function move(delta: number) {
  const n = results.value.length
  if (!n) return
  index.value = (index.value + n + delta) % n
  document.getElementById('jump-' + index.value)?.scrollIntoView({ block: 'nearest' })
}
function select(i: number, event?: KeyboardEvent) {
  const item = results.value[i]
  if (!item || event?.isComposing) return
  open.value = false
  emit('select', item.key)
}
onMounted(() => document.addEventListener('keydown', onKey))
onBeforeUnmount(() => document.removeEventListener('keydown', onKey))
</script>
<template>
  <button type="button" class="pp-search" aria-label="快速跳转" @click="show">
    <SearchOutlined /><span>快速跳转</span><kbd>{{ shortcut }}</kbd>
  </button>
  <a-modal v-model:open="open" title="快速跳转" :width="420" :footer="null" destroy-on-close>
    <a-input v-if="open" v-model:value="query" placeholder="搜索当前模块页面" aria-label="搜索当前模块页面"
      role="combobox" aria-expanded="true" aria-controls="jump-results"
      :aria-activedescendant="results.length ? 'jump-' + index : undefined"
      ref="input" @input="index = 0"
      @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)" @keydown.enter="select(index, $event)" />
    <div id="jump-results" role="listbox" aria-label="模块页面" class="results">
      <button v-for="(item, i) in results" :id="'jump-' + i" :key="item.key" type="button" role="option"
        :aria-selected="index === i" tabindex="-1" @mousemove="index = i" @click="select(i)">
        {{ item.label }}
      </button>
      <span v-if="!results.length">无匹配页面</span>
    </div>
  </a-modal>
</template>
<style scoped>
.results { display: grid; gap: 2px; margin-top: 12px; max-height: 45vh; overflow: auto; color: var(--muted); }
.results button, .results span { text-align: left; padding: 9px 12px; border: 0; background: none; border-radius: 6px; }
.results button { color: var(--text); }
.results button[aria-selected=true] { color: var(--accent-text); background: var(--accent-soft); }
</style>
