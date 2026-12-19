<script setup lang="ts">
// 所有已选通道同屏展示，最多 32 路。布局切换不重建播放器。
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { SearchOutlined, ExpandOutlined, CompressOutlined, CloseOutlined, StarOutlined, StarFilled } from '@ant-design/icons-vue'
import WebRtcVideo from '@/components/viz/WebRtcVideo.vue'
import { videoApi, channelMessage } from '@/api/video'
import { wsClient } from '@/api/ws'
import { fleet } from './store'
import { CAPTION, GAP, wallLayout, type Split } from './wallLayout'
import { TYPE_META } from '@/models/device'

function cameraName(device: string, name: string) {
  if (!device || !name.startsWith(device)) return name
  const suffix = name.slice(device.length)
  return /^[\s·|/—-]/.test(suffix) ? suffix.replace(/^[\s·|/—-]+/, '') : name
}

const MAX = 32
const groups = ref<Awaited<ReturnType<typeof videoApi.wall>>>([])
const channels = computed(() => groups.value.flatMap(g => g.channels.filter(c => c.device_id != null).map(c => ({
  key: String(c.id), dev: String(c.device_id), name: c.device_name || g.name, cam: cameraName(c.device_name || g.name, c.name || c.label || c.video_key || ''),
  status: c.status, url: c.whep_url, sub: c.whep_sub_url, reason: channelMessage(c),
}))))
let revision = 0
async function refreshWall() {
  const current = ++revision
  try {
    const result = await videoApi.wall()
    if (current === revision) groups.value = result
  } catch (e) { message.error((e as Error).message) }
}
onMounted(refreshWall)
const stopWall = wsClient.subscribe('video.status', refreshWall)
onBeforeUnmount(stopWall)

/* ---------- 通道树 ---------- */
const kw = ref('')
const onlyOn = ref(false)
const open = ref<Record<string, boolean>>({})
const devs = computed(() => fleet.devices.filter((d) => chOf(d.id).length && (!onlyOn.value || d.status === 'online') && (!kw.value || `${d.name}${d.code || ''}${d.id}${d.area}`.toLowerCase().includes(kw.value.trim().toLowerCase()))))
const chOf = (id: string) => channels.value.filter((c) => c.dev === id)
const sel = ref<string[]>([])
const userTouched = ref(false)

watch(channels, list => {
  sel.value = sel.value.filter(k => list.some(c => c.key === k))
  if (maxKey.value && !sel.value.includes(maxKey.value)) maxKey.value = ''
  if (!userTouched.value && !sel.value.length) {
    sel.value = list.filter(c => c.url && !c.reason).slice(0, 9).map(c => c.key)
  }
})

const toggle = (k: string) => {
  userTouched.value = true
  const i = sel.value.indexOf(k)
  if (i >= 0) sel.value.splice(i, 1)
  else { if (sel.value.length >= MAX) return message.warning(`最多同时显示 ${MAX} 路画面`); sel.value.push(k) }
}
const devState = (id: string) => { const n = chOf(id).filter((c) => sel.value.includes(c.key)).length; return n === 0 ? 0 : n === chOf(id).length ? 2 : 1 }
const toggleDev = (id: string) => {
  userTouched.value = true
  const cs = chOf(id).map((c) => c.key)
  if (devState(id) === 2) sel.value = sel.value.filter((k) => !cs.includes(k))
  else { const add = cs.filter((k) => !sel.value.includes(k)); if (sel.value.length + add.length > MAX) return message.warning(`最多同时显示 ${MAX} 路画面`); sel.value.push(...add) }
}
const STATUS: Record<string, { t: string; c: string }> = {
  online: { t: '在线', c: '#45E3A8' },
  offline: { t: '离线', c: '#8EA6BE' },
  fault: { t: '故障', c: '#FF7A7A' },
  maintenance: { t: '维护中', c: '#FFA940' },
}

/* ---------- 布局 ---------- */
const layout = ref<Split>('auto')
const LAYOUTS = [{ v: 'auto', t: '自适应' }, { v: 1, t: '1' }, { v: 4, t: '4' }, { v: 9, t: '9' }, { v: 16, t: '16' }, { v: 25, t: '25' }, { v: 32, t: '32' }] as const
const featured = ref(false)
const mainKey = ref('')
const maxKey = ref('') // 双击单路放大
const ratios = ref<Record<string, number>>({})
const collapsed = ref(false)
const root = ref<HTMLDivElement>()
const isFs = ref(false)
const fsChannels = ref(false)
const showChannels = computed(() => !sel.value.length || (isFs.value ? fsChannels.value : !collapsed.value))
function toggleChannels() {
  if (isFs.value) fsChannels.value = !fsChannels.value
  else collapsed.value = !collapsed.value
}

const cells = computed(() => {
  const keys = maxKey.value ? [maxKey.value] : sel.value
  return keys.map(k => channels.value.find(c => c.key === k)!).filter(Boolean)
})
const isFeat = computed(() => featured.value && cells.value.length > 1)
const primary = computed(() => isFeat.value ? mainKey.value : cells.value[0]?.key)
watch(sel, (v) => { if (!v.includes(mainKey.value)) mainKey.value = v[0] ?? ''; if (!v.includes(maxKey.value)) maxKey.value = '' }, { deep: true, immediate: true })

const wall = ref<HTMLDivElement>()
const size = ref({ w: 1200, h: 680 })
let ro: ResizeObserver | null = null
onMounted(() => { ro = new ResizeObserver(([e]) => { size.value = { w: e.contentRect.width, h: e.contentRect.height } }); if (wall.value) ro.observe(wall.value) })
onBeforeUnmount(() => ro?.disconnect())
const plan = computed(() => {
  // 仅调整计算顺序，模板保留原始通道顺序，避免移动播放中的 video。
  const ordered = cells.value.map(c => c.key)
  const index = ordered.indexOf(primary.value)
  if (index > 0) ordered.unshift(...ordered.splice(index, 1))
  return wallLayout({
    width: size.value.w, height: size.value.h,
    ratios: ordered.map(key => ratios.value[key] || 16 / 9),
    split: maxKey.value || !ordered.length ? 'auto' : layout.value,
    featured: isFeat.value, showChannels: showChannels.value,
  })
})
const gridStyle = computed(() => ({
  gridTemplateColumns: plan.value.columns, gridTemplateRows: plan.value.rows,
  gap: GAP + 'px', '--caption': CAPTION + 'px',
}))

const active = ref('')
const setMain = (k: string) => { mainKey.value = k; featured.value = true; maxKey.value = '' }
const close = (k: string) => { userTouched.value = true; sel.value = sel.value.filter((x) => x !== k) }
const dbl = (k: string) => { maxKey.value = maxKey.value === k ? '' : k }

/* 全屏 */
const fs = () => { document.fullscreenElement ? document.exitFullscreen() : root.value?.requestFullscreen?.() }
const onFs = () => {
  isFs.value = document.fullscreenElement === root.value
  fsChannels.value = false
}
document.addEventListener('fullscreenchange', onFs); onBeforeUnmount(() => document.removeEventListener('fullscreenchange', onFs))
</script>

<template>
  <div ref="root" class="pp-panel dw" :class="{ fs: isFs }">
    <div class="dw-bar">
      <span class="lb">分屏</span>
      <a-radio-group v-model:value="layout" size="small" @change="maxKey = ''"><a-radio-button v-for="l in LAYOUTS" :key="l.v" :value="l.v">{{ l.t }}</a-radio-button></a-radio-group>
      <label class="sw"><a-switch v-model:checked="featured" size="small" @change="maxKey = ''" />主次画面</label>
      <span class="sp" />
      <a-button class="dw-toggle" size="small" :disabled="!sel.length" :aria-expanded="showChannels" @click="toggleChannels">
        {{ showChannels ? '收起通道' : '展开通道' }}
      </a-button>
      <a-tooltip :title="isFs ? '退出全屏' : '全屏'"><button type="button" class="dw-fs" :aria-label="isFs ? '退出全屏' : '全屏'" @click="fs">
        <svg v-if="!isFs" viewBox="0 0 16 16"><path d="M1.5 5.5v-4h4M10.5 1.5h4v4M14.5 10.5v4h-4M5.5 14.5h-4v-4" /></svg>
        <svg v-else viewBox="0 0 16 16"><path d="M5.5 1.5v4h-4M14.5 5.5h-4v-4M10.5 14.5v-4h4M1.5 10.5h4v4" /></svg>
      </button></a-tooltip>
    </div>
    <div ref="wall" class="dw-wall" :class="['panel-' + plan.panel, { captions: plan.captions }]" :style="gridStyle">
      <aside v-show="showChannels" class="dw-side">
        <div class="dw-head">
          <div class="dw-title">
            <h3>视频通道</h3>
            <span class="dw-cnt"><b>{{ sel.length }}</b> / {{ MAX }}</span>
            <a-button size="small" type="text" :disabled="!sel.length" @click="userTouched = true; sel = []">清空画面</a-button>
          </div>
          <div class="dw-search">
            <a-input v-model:value="kw" size="small" placeholder="搜索设备 / 区域" allow-clear><template #prefix><SearchOutlined /></template></a-input>
            <label class="dw-on"><a-switch v-model:checked="onlyOn" size="small" />仅在线</label>
          </div>
        </div>
        <div class="dw-tree">
          <div v-if="!devs.length" class="dw-no-result">{{ kw || onlyOn ? '没有匹配的设备' : '暂无通道' }}</div>
          <div v-for="d in devs" :key="d.id" class="dw-dev">
            <div class="dw-dh" @click="open[d.id] = !open[d.id]">
              <span class="ar" :class="{ o: open[d.id] }">▸</span>
              <a-checkbox :checked="devState(d.id) === 2" :indeterminate="devState(d.id) === 1" @click.stop @change="toggleDev(d.id)" />
              <i class="st" :style="{ background: STATUS[d.status]?.c ?? '#8EA6BE' }" />
              <span class="nm"><b>{{ d.name }}</b><small>{{ TYPE_META[d.type]?.label ?? d.categoryName ?? '' }} · {{ d.area }}</small></span>
              <em>{{ chOf(d.id).length }}</em>
            </div>
            <div v-if="open[d.id]" class="dw-chs">
              <a-checkbox v-for="c in chOf(d.id)" :key="c.key" class="dw-ch" :class="{ on: sel.includes(c.key) }" :checked="sel.includes(c.key)" @change="toggle(c.key)">{{ c.cam }}</a-checkbox>
            </div>
          </div>
        </div>
      </aside>
      <div v-if="!cells.length" class="dw-none">{{ channels.some(c => !c.reason) ? '请勾选设备通道，最多同时显示 32 路画面' : '无视频流' }}</div>
      <div v-for="(c, i) in cells" :key="c.key" class="dw-cell"
        :class="{ act: active === c.key, main: isFeat && primary === c.key }"
        :style="primary === c.key ? { gridArea: plan.primary, order: -1 } : undefined"
        @click="active = c.key" @dblclick="dbl(c.key)">
        <WebRtcVideo v-if="c.url && !c.reason" :label="c.cam" :url="maxKey === c.key ? c.url : c.sub || c.url"
          :hud="false" fit="contain" @aspect="ratios[c.key] = $event" />
        <div v-else class="dw-off">{{ c.reason }}</div>
        <div class="dw-hud">
          <span :title="[c.name, c.cam].filter(Boolean).join(' · ')">
            <i :style="{ background: STATUS[c.status]?.c ?? '#8EA6BE' }" />{{ c.name }}{{ c.cam ? ' · ' + c.cam : '' }}
          </span>
          <em class="mono">{{ String(i + 1).padStart(2, '0') }}</em>
          <div class="dw-act" @click.stop @dblclick.stop>
            <button v-if="sel.length > 1" type="button" :title="isFeat && primary === c.key ? '当前主画面' : '设为主画面'" @click="setMain(c.key)">
              <StarFilled v-if="isFeat && primary === c.key" /><StarOutlined v-else />
            </button>
            <button type="button" :title="maxKey ? '还原' : '单路放大'" @click="dbl(c.key)"><CompressOutlined v-if="maxKey" /><ExpandOutlined v-else /></button>
            <button type="button" title="关闭画面" @click="close(c.key)"><CloseOutlined /></button>
          </div>
        </div>
      </div>
      <div v-for="n in plan.empty" :key="'e' + n" class="dw-cell empty">无信号</div>
    </div>
  </div>
</template>

<style scoped>
.dw { display: flex; flex-direction: column; height: var(--workspace-h); min-height: 560px; overflow: hidden; }
.dw.fs { height: 100vh; min-height: 0; border: 0; border-radius: 0; background: var(--surface); }
.dw-wall { display: grid; flex: 1; min-height: 0; margin: 10px; }
.dw-side { display: flex; flex-direction: column; min-height: 0; min-width: 0; background: var(--surface-2); border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
.panel-left .dw-side { grid-area: 1 / 1 / -1 / 2; }
.panel-right .dw-side { grid-area: 2 / 2; }
.panel-bottom .dw-side { grid-area: -2 / 1 / -1 / -1; }
.dw-head, .dw-title, .dw-search, .dw-on { display: flex; align-items: center; gap: 10px; }
.dw-head { padding: 10px 12px; flex-wrap: wrap; border-bottom: 1px solid var(--line); }
.dw-title { flex: 1 0 205px; }
.dw-title h3 { margin: 0; font-size: 14px; font-weight: 600; }
.dw-title button { margin-left: auto; font-size: 12px; }
.dw-cnt { font: 12px var(--mono); color: var(--muted); white-space: nowrap; }
.dw-cnt b { color: var(--cyan); }
.dw-search { flex: 1 1 205px; min-width: 0; }
.dw-search .ant-input-affix-wrapper { flex: 1; min-width: 0; }
.dw-on { gap: 6px; font-size: 12px; color: var(--muted); white-space: nowrap; }
.dw-tree { flex: 1; min-height: 0; overflow: auto; padding: 6px 8px; }
.dw-no-result { padding: 12px; color: var(--muted); text-align: center; }
.panel-bottom .dw-tree { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, max(260px, 30%)), 1fr)); align-content: start; column-gap: 12px; }
.panel-bottom .dw-search { max-width: 350px; }
.panel-bottom .dw-title { flex-grow: 0; }
.panel-bottom .dw-head { justify-content: space-between; }
.dw-dev { min-width: 0; }
.dw-dh .nm b { text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
.dw-dh { display: flex; align-items: center; gap: 8px; padding: 7px 8px; border-radius: 8px; cursor: pointer; } .dw-dh:hover { background: rgba(46,211,230,.06); }
.dw-dh .ar { width: 10px; font-size: 10px; color: var(--faint); transition: transform .15s; } .dw-dh .ar.o { transform: rotate(90deg); }
.dw-dh .st { width: 7px; height: 7px; flex: none; border-radius: 50%; }
.dw-dh .nm { flex: 1; min-width: 0; display: flex; flex-direction: column; } .dw-dh .nm b { font-size: 13px; font-weight: 500; } .dw-dh .nm small { font-size: 11px; color: var(--faint); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.dw-dh em { font-style: normal; font: 11px/18px var(--mono); min-width: 20px; text-align: center; color: var(--muted); padding: 0 6px; border-radius: 8px; background: rgba(46,211,230,.08); }
.dw-chs { display: flex; flex-direction: column; gap: 2px; padding: 2px 0 6px 44px; }
.dw-ch { margin: 0; overflow-wrap: anywhere; display: flex; align-items: center; gap: 8px; padding: 4px 8px; font-size: 12.5px; color: var(--muted); border-radius: 6px; cursor: pointer; } .dw-ch:hover { background: rgba(46,211,230,.06); } .dw-ch.on { color: var(--accent-text); }
.dw-bar { display: flex; flex-wrap: wrap; flex-shrink: 0; align-items: center; gap: 12px; min-height: 48px; padding: 8px 14px; border-bottom: 1px solid rgba(46,211,230,.1); }
.dw-bar .lb { font-size: 12.5px; color: var(--muted); } .dw-bar .sp { flex: 1; }
.dw-bar .sw { display: flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--muted); }
.dw-bar .ant-radio-group { display: flex; flex-wrap: wrap; }
.dw-none { display: grid; place-items: center; color: var(--faint); font-size: 13px; }
.dw-fs { width: 30px; height: 30px; display: grid; place-items: center; padding: 0; cursor: pointer; background: rgba(46,211,230,.06); border: 1px solid rgba(46,211,230,.35); border-radius: 6px; color: var(--accent-text); transition: all .2s; }
.dw-fs:hover { color: var(--title); border-color: #2ED3E6; background: rgba(46,211,230,.16); }
.dw-fs svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.dw-cell { --muted: #b6cadc; position: relative; display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; background: #0C1523; border: 1px solid var(--line); border-radius: 8px; cursor: pointer; }
.dw-cell :deep(.rtv), .dw-off { flex: 1; height: auto; min-height: 0; }
.dw-cell.act { border-color: #2ED3E6; box-shadow: 0 0 0 1px #2ED3E6; }
.dw-cell.main { border-color: rgba(255,193,92,.6); }
.dw-cell.empty { display: grid; place-items: center; font-size: 12px; color: rgba(142,166,190,.5); cursor: default; border-style: dashed; }
.dw-off { display: grid; place-items: center; color: var(--muted); font-size: 13px; }
.dw-hud { position: absolute; inset: 0 0 auto; display: flex; align-items: center; gap: 8px; padding: 0 8px; height: var(--caption); font-size: 12px; color: #E6F7FB; background: linear-gradient(rgba(0,0,0,.6), transparent); }
.dw-hud > span { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.dw-hud i { display: inline-block; vertical-align: middle; margin: -2px 6px 0 0; width: 6px; height: 6px; border-radius: 50%; }
.dw-hud em { font-style: normal; font-size: 11px; opacity: .7; }
.dw-act { display: flex; gap: 4px; }
.dw-wall:not(.captions) .dw-act { position: absolute; right: 6px; top: 6px; }
.dw-wall:not(.captions) .dw-cell:not(:hover):not(:focus-within) .dw-act { opacity: 0; pointer-events: none; }
.dw-wall:not(.captions) .dw-cell:is(:hover,:focus-within) .dw-hud { padding-right: 92px; }
.captions .dw-hud { position: static; flex: none; background: var(--surface-2); color: var(--text); }
.captions .dw-hud em { order: -1; }
.main .dw-act button:first-child { color: #ffc15c; }
.dw-act button { width: 24px; height: 24px; display: grid; place-items: center; padding: 0; font-size: 12px; color: #E6F7FB; cursor: pointer; background: rgba(8,18,32,.72); border: 1px solid rgba(46,211,230,.3); border-radius: 6px; }
.dw-act button:hover { color: #fff; border-color: #2ED3E6; }
@media (max-width: 1000px) {
  .dw-bar { gap: 8px; padding: 8px; }
  .dw-bar .lb { display: none; }
  .dw-wall { margin: 6px; }
  .dw-head { gap: 5px; padding: 6px 8px; }
}
</style>
