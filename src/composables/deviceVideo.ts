import { computed, ref, watch, type Ref } from 'vue'
import { isTestPattern, videoApi, type VideoChannel } from '@/api/video'
import { wsClient } from '@/api/ws'
import type { Descriptor } from '@/plugins/types'

export function useDeviceVideo(id: Ref<string>, desc: Ref<Descriptor>) {
  const rows = ref<VideoChannel[]>([])
  const loading = ref(false)
  const error = ref('')
  const cam = ref(0)
  const sub = ref(false)
  const cams = computed(() => rows.value.map((c, i) => {
    const field = desc.value.video?.find(v => v.key === c.video_key)
    return { ...c, testPattern: isTestPattern(c, desc.value.pluginId), label: field?.label || c.name || c.video_key || '相机 ' + (i + 1) }
  }))
  const selected = computed(() => cams.value[cam.value])
  watch(cam, () => { sub.value = false })
  watch(id, (key, _, cleanup) => {
    rows.value = []
    cam.value = 0
    sub.value = false
    if (!key) return
    let seq = 0
    async function load() {
      const request = ++seq
      loading.value = true
      try {
        const data = await videoApi.channels(Number(key))
        if (request !== seq) return
        const previous = selected.value?.id
        rows.value = data.items.filter(c => c.device_id == null || String(c.device_id) === key)
        cam.value = Math.max(0, rows.value.findIndex(c => c.id === previous))
        error.value = ''
      } catch (e) {
        if (request === seq) error.value = (e as Error).message
      } finally {
        if (request === seq) loading.value = false
      }
    }
    void load()
    const stop = wsClient.subscribe('video.status', msg => {
      const data = msg.data as { id: number }
      if (rows.value.some(c => c.id === data?.id) || !rows.value.length) void load()
    })
    cleanup(() => { seq++; stop() })
  }, { immediate: true })
  return { cams, selected, cam, sub, loading, error }
}
