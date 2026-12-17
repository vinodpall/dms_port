<script setup lang="ts">
/** WebRTC 实时视频（WHEP），带连接状态、自动重连、HUD 与全屏 */
import { computed, ref, watch } from 'vue'
import TestPatternPreview from './TestPatternPreview.vue'
import { useWebRtc } from './webrtc'

const props = withDefaults(defineProps<{ url: string; label?: string; hud?: boolean; testPattern?: boolean; fit?: 'contain' | 'cover' }>(), { label: '', hud: true, fit: 'cover' })
const box = ref<HTMLDivElement>()
const video = ref<HTMLVideoElement>()
const { status, error, retries, play, stop, onFrame } = useWebRtc()
const requested = ref(false)
const preview = computed(() => props.testPattern && !requested.value)
watch([() => props.url, () => props.testPattern], () => { requested.value = false })

function start() {
  if (video.value) play(props.url, video.value)
  else stop()
}
watch([video, () => props.url], start, { flush: 'post' })
const full = () => { const el = box.value; if (!el) return; document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen?.() }
defineExpose({ full, reconnect: start, preview })
</script>

<template>
  <div ref="box" class="rtv">
    <TestPatternPreview v-if="preview" :label="label" @play="requested = true" />
    <video v-else ref="video" muted autoplay playsinline :style="{ objectFit: fit }" @playing="onFrame" />
    <button v-if="testPattern && !preview" type="button" class="rtv-stop" @click.stop="requested = false">停止测试</button>
    <div v-else-if="!preview && hud && status === 'playing'" class="rtv-hud"><i />{{ label }}</div>
    <div v-if="!preview && status !== 'playing'" class="rtv-st">
      <template v-if="status === 'failed'">
        <span>视频连接失败<small v-if="error">（{{ error }}）</small></span>
        <a-button size="small" @click="start">重新连接</a-button>
      </template>
      <template v-else><a-spin size="small" /><span>{{ status === 'retrying' ? `重连中（第 ${retries} 次）…` : '正在连接视频流…' }}</span></template>
    </div>
  </div>
</template>

<style scoped>
.rtv { position: relative; width: 100%; height: 100%; min-height: 90px; overflow: hidden; background: #0C1523; }
.rtv video { display: block; width: 100%; height: 100%; background: #0C1523; }
.rtv-hud, .rtv-stop { position: absolute; bottom: 10px; left: 10px; display: flex; align-items: center; gap: 6px; max-width: calc(100% - 120px); padding: 4px 8px; border-radius: 5px; font: inherit; font-size: 12px; background: rgba(5,18,31,.8); color: #ecfbff; }
.rtv-hud { pointer-events: none; }
.rtv-hud i { width: 6px; height: 6px; border-radius: 50%; background: #45e3a8; }
.rtv-stop { z-index: 1; cursor: pointer; max-width: none; border: 1px solid #abdfff66; }
.rtv-st { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; color: var(--muted, #B6CADC); font-size: 12.5px; text-align: center; padding: 10px; }
.rtv-st small { color: var(--faint, #8EA6BE); font-size: 11px; }
.rtv-st .url { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rtv:fullscreen video { object-fit: contain !important; }
</style>
