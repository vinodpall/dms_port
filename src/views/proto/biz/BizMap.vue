<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watchEffect } from 'vue'
import { PlusOutlined, MinusOutlined, CompressOutlined } from '@ant-design/icons-vue'
import PointCloudView from '@/components/viz/PointCloudView.vue'
import SatMap from '@/components/viz/SatMap.vue'
import { loadGridImage, RAW_GRID } from '@/components/viz/gridmap'
import { MAP_FILES } from '@/config/media'
import { isGpsMap, ZONE_COLORS } from './store'
import { ROUTE_SET, GRID_RECT, toReal, toLngLat, fromLngLat, yawToReal, SAT_CENTER, type P } from './geo'
/**
 * 巡检地图：栅格（真实 PGM）/ 点云（three.js 三维）/ 卫星（高德在线卫星图）底图 + 功能区 + 路线 + 任务点 + 机器人位姿。
 * 栅格模式支持滚轮缩放、拖拽平移；坐标系 160×100（见 geo.ts）
 */
export interface MapPt { mx: number; my: number; st?: 'done' | 'cur' | 'todo' | 'bad'; name?: string }
export interface MapCustomZone { name: string; type: string; shape?: string; pts?: P[] }

const props = withDefaults(
  defineProps<{
    seed?: number
    mode?: 'grid' | 'cloud' | 'sat' | 'blank'
    zones?: boolean
    shape?: number | null
    routePts?: P[] | null
    ghostRoutes?: P[][]
    customZones?: MapCustomZone[] | null
    draftPts?: P[]
    pts?: MapPt[]
    progress?: number
    draw?: number | null
    robot?: { x: number; y: number; yaw: number } | null
    robotLabel?: string
    edit?: boolean
    sel?: number
    labels?: boolean
    arrow?: { x: number; y: number; yaw: number } | null
    pick?: boolean
    ghost?: number[]
    live?: boolean
    controls?: boolean
    light?: boolean
    center?: [number, number]
    cloudBar?: boolean
  }>(),
  {
    seed: 11,
    mode: 'grid',
    zones: true,
    shape: null,
    routePts: null,
    ghostRoutes: () => [],
    customZones: null,
    draftPts: () => [],
    pts: () => [],
    progress: 0,
    draw: null,
    robot: null,
    robotLabel: '',
    edit: false,
    sel: -1,
    labels: true,
    arrow: null,
    pick: false,
    ghost: () => [],
    live: false,
    controls: true,
    light: false,
    center: undefined,
    cloudBar: true,
  },
)

/** 点云 / 卫星图首次使用后保活（单例地图在各页面间复用，不重复创建） */
const used = reactive({ cloud: false, sat: false })
watchEffect(() => {
  if (props.mode === 'cloud') used.cloud = true
  if (props.mode === 'sat') used.sat = true
})
const emit = defineEmits<{ pick: [x: number, y: number] }>()
const uid = Math.random().toString(36).slice(2, 7)
const AREAS = [
  { x: 82, y: 17, t: '中心庭院' },
  { x: 97, y: 52, t: '东楼' },
  { x: 70, y: 86, t: '南侧连廊' },
  { x: 116, y: 80, t: '东侧通道' },
]

const pathStr = (r: P[]) => (r.length ? 'M' + r.map((p) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join(' L') : '')

function polyLen(r: P[]): number {
  let s = 0
  for (let k = 1; k < r.length; k++) s += Math.hypot(r[k][0] - r[k - 1][0], r[k][1] - r[k - 1][1])
  return s
}

function partialOf(r: P[], f: number): P[] {
  if (r.length < 2) return r
  const clamped = Math.max(0, Math.min(1, f))
  const total = polyLen(r)
  if (total <= 0) return [r[0]]
  let d = clamped * total
  const out: P[] = [r[0]]
  for (let k = 1; k < r.length; k++) {
    const l = Math.hypot(r[k][0] - r[k - 1][0], r[k][1] - r[k - 1][1])
    if (d >= l) {
      out.push(r[k])
      d -= l
    } else {
      const t = l ? d / l : 0
      out.push([r[k - 1][0] + (r[k][0] - r[k - 1][0]) * t, r[k - 1][1] + (r[k][1] - r[k - 1][1]) * t])
      break
    }
  }
  return out
}

const route = computed<P[] | null>(() => {
  if (props.routePts && props.routePts.length >= 2) return props.routePts
  if (props.shape !== null && props.shape !== undefined) {
    return ROUTE_SET[Math.abs(props.shape) % ROUTE_SET.length]
  }
  return null
})

const donePath = computed(() => (route.value && props.progress > 0 ? pathStr(partialOf(route.value, props.progress)) : ''))
const drawPath = computed(() =>
  route.value && props.draw !== null ? pathStr(partialOf(route.value, Math.max(0.001, props.draw))) : '',
)

const allGhosts = computed<P[][]>(() => {
  const list: P[][] = []
  for (const g of props.ghost) {
    const r = ROUTE_SET[Math.abs(g) % ROUTE_SET.length]
    if (r) list.push(r)
  }
  for (const gr of props.ghostRoutes) {
    if (gr && gr.length >= 2) list.push(gr)
  }
  return list
})

const ZONE_SHAPES = [
  { k: 'forbid', x: 44, y: 30, w: 10, h: 8, c: '#FF7A7A' },
  { k: 'forbid', x: 89, y: 51, w: 9, h: 6, c: '#FF7A7A' },
  { k: 'stair', x: 119, y: 44, w: 8, h: 7, c: '#FFC15C' },
  { k: 'slope', x: 103, y: 66, w: 8, h: 9, c: '#B48CFF' },
  { k: 'narrow', x: 109, y: 31, w: 6, h: 7, c: '#2ED3E6' },
  { k: 'grass', x: 76, y: 14, w: 11, h: 7, c: '#45E3A8' },
]

const zoneColor = (t: string) => ZONE_COLORS[t] ?? '#2ED3E6'
const zoneFill = (t: string) =>
  ['forbid', 'stair', 'slope', 'narrow', 'grass'].includes(t) ? `url(#z-${t}-${uid})` : `${zoneColor(t)}26`
const polyPoints = (pts?: P[]) => (pts ?? []).map((p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`).join(' ')
const ptColor = (st?: string) => (st === 'done' ? '#26C6DA' : st === 'bad' ? '#FF7A7A' : '#14253B')

/* ---------- 栅格底图 ---------- */
const gridUrl = ref('')
const gridErr = ref('')
/* 实时建图：栅格从机器人位置向外逐步显现 */
const liveR = ref(0)
let liveTm = 0
watchEffect(() => {
  clearInterval(liveTm)
  if (props.live && props.mode === 'grid') {
    liveR.value = 4
    liveTm = window.setInterval(() => {
      liveR.value = liveR.value > 110 ? 4 : liveR.value + 0.6
    }, 200)
  }
})
onBeforeUnmount(() => clearInterval(liveTm))
onMounted(() => {
  loadGridImage(MAP_FILES.pgm, true, RAW_GRID)
    .then((u) => {
      gridUrl.value = u
    })
    .catch((e) => {
      gridErr.value = (e as Error).message
    })
})

/* ---------- 缩放 / 平移 ---------- */
const vb = reactive({ x: 0, y: 0, w: 160, h: 100 })
const viewBox = computed(() => `${vb.x} ${vb.y} ${vb.w} ${vb.h}`)
const zoomed = computed(() => vb.w < 159.9)
const svgEl = ref<SVGSVGElement>()
const toSvg = (cx: number, cy: number) => {
  const s = svgEl.value!
  const pt = s.createSVGPoint()
  pt.x = cx
  pt.y = cy
  const m = s.getScreenCTM()
  return m ? pt.matrixTransform(m.inverse()) : { x: 80, y: 50 }
}
const clampVb = () => {
  vb.x = Math.min(160 - vb.w * 0.3, Math.max(-vb.w * 0.7, vb.x))
  vb.y = Math.min(100 - vb.h * 0.3, Math.max(-vb.h * 0.7, vb.y))
}
function zoomAt(f: number, cx = 80, cy = 50) {
  const w = Math.min(160, Math.max(12, vb.w * f))
  const k = w / vb.w
  vb.x = cx - (cx - vb.x) * k
  vb.y = cy - (cy - vb.y) * k
  vb.w = w
  vb.h = w / 1.6
  if (w >= 160) Object.assign(vb, { x: 0, y: 0, w: 160, h: 100 })
  else clampVb()
}
const onWheel = (e: WheelEvent) => {
  if (!props.controls) return
  e.preventDefault()
  const p = toSvg(e.clientX, e.clientY)
  zoomAt(e.deltaY > 0 ? 1.18 : 1 / 1.18, p.x, p.y)
}
const zoomBtn = (f: number) => zoomAt(f, vb.x + vb.w / 2, vb.y + vb.h / 2)
const reset = () => Object.assign(vb, { x: 0, y: 0, w: 160, h: 100 })
let drag: { x: number; y: number; vx: number; vy: number; moved: boolean } | null = null
const onDown = (e: PointerEvent) => {
  if (!props.controls || e.button !== 0) return
  drag = { x: e.clientX, y: e.clientY, vx: vb.x, vy: vb.y, moved: false }
}
const onMove = (e: PointerEvent) => {
  if (!drag) return
  const dx = e.clientX - drag.x
  const dy = e.clientY - drag.y
  if (!drag.moved && Math.hypot(dx, dy) < 4) return
  if (!drag.moved) {
    drag.moved = true
    ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
  }
  const m = svgEl.value?.getScreenCTM()
  const k = m ? 1 / m.a : 0.2
  vb.x = drag.vx - dx * k
  vb.y = drag.vy - dy * k
  clampVb()
}
let suppress = false
const onUp = () => {
  suppress = !!drag?.moved
  drag = null
}
const onClick = (e: MouseEvent) => {
  if (suppress) {
    suppress = false
    return
  }
  if (!props.pick) return
  const p = toSvg(e.clientX, e.clientY)
  emit('pick', +p.x.toFixed(1), +p.y.toFixed(1))
}

/* ---------- 点云 / 卫星叠加 ---------- */
const real = (p: P): [number, number] => {
  const r = toReal(p[0], p[1])
  return [r.x, r.y]
}
const cloudRoute = computed(() => {
  if (!route.value) return null
  if (props.draw !== null) return partialOf(route.value, Math.max(0.001, props.draw)).map(real)
  return route.value.map(real)
})
const cloudPts = computed(() =>
  props.pts.map((p) => {
    const r = toReal(p.mx, p.my)
    return { x: r.x, y: r.y, st: p.st, name: p.name }
  }),
)
const cloudRobot = computed(() =>
  props.robot ? { ...toReal(props.robot.x, props.robot.y), yaw: yawToReal(props.robot.yaw) } : null,
)
const ll = (p: P) => toLngLat(p[0], p[1], satC.value)
const satCenter = computed<[number, number]>(() => [satC.value.lng, satC.value.lat])
const satC = computed(() => (props.center ? { lng: props.center[0], lat: props.center[1] } : SAT_CENTER))
const satRoute = computed(() => (route.value && props.draw === null ? route.value.map(ll) : null))
const satDone = computed(() =>
  route.value && (props.draw !== null || props.progress > 0)
    ? partialOf(route.value, props.draw !== null ? Math.max(0.001, props.draw) : props.progress).map(ll)
    : null,
)
const satPts = computed(() => props.pts.map((p) => ({ lnglat: ll([p.mx, p.my]), st: p.st })))
const satRobot = computed(() => (props.robot ? { lnglat: ll([props.robot.x, props.robot.y]), yaw: props.robot.yaw } : null))
const satArrow = computed(() => (props.arrow ? { lnglat: ll([props.arrow.x, props.arrow.y]), yaw: props.arrow.yaw } : null))
const satGhost = computed(() => allGhosts.value.map((g) => g.map(ll)))
const onSatPick = (lng: number, lat: number) => {
  const p = fromLngLat(lng, lat, satC.value)
  emit('pick', +p.x.toFixed(1), +p.y.toFixed(1))
}
const cloudRobotLabel = computed(() => props.robotLabel || (isGpsMap.value ? '无人车' : '机器人'))
</script>

<template>
  <div class="bm-wrap">
  <PointCloudView v-if="used.cloud" v-show="mode === 'cloud'" :route="cloudRoute" :done="draw === null ? progress : 1" :pts="cloudPts" :robot="cloudRobot" :robot-label="cloudRobotLabel" :live="live" :toolbar="cloudBar" />
  <SatMap v-if="used.sat" v-show="mode === 'sat'" :center="satCenter" :route="satRoute" :done="satDone" :ghost="satGhost" :pts="satPts" :robot="satRobot" :arrow="satArrow" :pick="pick" @pick="onSatPick" />
  <template v-if="mode === 'grid' || mode === 'blank'">
  <svg ref="svgEl" class="bm" :class="{ pick, pan: controls && zoomed }" :viewBox="viewBox" preserveAspectRatio="xMidYMid meet" @click="onClick" @wheel="onWheel" @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onUp">
    <defs>
      <pattern :id="`g-${uid}`" width="4" height="4" patternUnits="userSpaceOnUse"><path d="M4 0H0V4" fill="none" stroke="rgba(46,211,230,.07)" stroke-width=".2" /></pattern>
      <pattern :id="`z-forbid-${uid}`" width="2" height="2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2" height="2" fill="rgba(255,107,107,.12)" /><line x1="0" y1="0" x2="0" y2="2" stroke="#FF7A7A" stroke-width=".5" /></pattern>
      <pattern :id="`z-stair-${uid}`" width="2" height="2" patternUnits="userSpaceOnUse"><rect width="2" height="2" fill="rgba(255,183,77,.12)" /><line x1="0" y1="1" x2="2" y2="1" stroke="#FFC15C" stroke-width=".4" /></pattern>
      <pattern :id="`z-slope-${uid}`" width="2" height="2" patternUnits="userSpaceOnUse"><rect width="2" height="2" fill="rgba(180,140,255,.12)" /><line x1="1" y1="0" x2="1" y2="2" stroke="#B48CFF" stroke-width=".4" /></pattern>
      <pattern :id="`z-narrow-${uid}`" width="2" height="2" patternUnits="userSpaceOnUse"><rect width="2" height="2" fill="rgba(46,211,230,.1)" /><path d="M2 0H0V2" fill="none" stroke="#2ED3E6" stroke-width=".3" /></pattern>
      <pattern :id="`z-grass-${uid}`" width="2" height="2" patternUnits="userSpaceOnUse"><rect width="2" height="2" fill="rgba(77,232,176,.1)" /><path d="M0 0L2 2M2 0L0 2" stroke="#45E3A8" stroke-width=".25" /></pattern>
      <radialGradient :id="`rb-${uid}`"><stop offset="0" stop-color="#7FF3FF" stop-opacity=".55" /><stop offset="1" stop-color="#7FF3FF" stop-opacity="0" /></radialGradient>
    </defs>

    <!-- 底图 -->
    <rect x="-200" y="-200" width="560" height="500" :fill="light && mode === 'grid' ? '#ffffff' : '#101f33'" />
    <rect v-if="!(light && mode === 'grid')" x="-200" y="-200" width="560" height="500" :fill="`url(#g-${uid})`" />
    <template v-if="mode === 'grid'">
      <clipPath v-if="live" :id="`lv-${uid}`"><circle :cx="robot?.x ?? 80" :cy="robot?.y ?? 50" :r="liveR" /></clipPath>
      <image v-if="gridUrl" :clip-path="live ? `url(#lv-${uid})` : undefined" :href="gridUrl" :x="GRID_RECT.x" :y="GRID_RECT.y" :width="GRID_RECT.w" :height="GRID_RECT.h" preserveAspectRatio="none" class="bm-img" />
      <text v-else x="80" y="50" class="bm-room">{{ gridErr ? '栅格地图加载失败' : '栅格地图加载中…' }}</text>
      <template v-if="labels && gridUrl"><text v-for="r in AREAS" :key="r.t" :x="r.x" :y="r.y" class="bm-room">{{ r.t }}</text></template>
    </template>

    <!-- 功能区 -->
    <g v-if="zones && mode === 'grid'">
      <template v-if="customZones !== null">
        <template v-for="(z, i) in customZones" :key="`cz${i}`">
          <polyline v-if="z.shape === 'line' && (z.pts?.length ?? 0) >= 2" :points="polyPoints(z.pts)" fill="none" :stroke="zoneColor(z.type)" stroke-width=".9" stroke-linecap="round" />
          <polygon v-else-if="(z.pts?.length ?? 0) >= 3" :points="polyPoints(z.pts)" :fill="zoneFill(z.type)" :stroke="zoneColor(z.type)" stroke-width=".45" :stroke-dasharray="edit ? '1 .8' : ''" />
        </template>
      </template>
      <template v-else>
        <rect v-for="(z, i) in ZONE_SHAPES" :key="i" :x="z.x" :y="z.y" :width="z.w" :height="z.h" :fill="`url(#z-${z.k}-${uid})`" :stroke="z.c" stroke-width=".35" :stroke-dasharray="edit ? '1 .8' : ''" />
      </template>
    </g>

    <!-- 正在绘制的功能区草稿 -->
    <g v-if="draftPts.length">
      <polyline v-if="draftPts.length >= 2" :points="polyPoints(draftPts)" fill="none" stroke="#26C6DA" stroke-width=".7" stroke-dasharray="1 .8" />
      <circle v-for="(p, i) in draftPts" :key="`dp${i}`" :cx="p[0]" :cy="p[1]" r="1.2" fill="#26C6DA" stroke="#0B1C2E" stroke-width=".3" />
    </g>

    <!-- 其他路线（淡显） -->
    <path v-for="(g, gi) in allGhosts" :key="`gh${gi}`" :d="pathStr(g)" fill="none" stroke="rgba(143,179,199,.28)" stroke-width=".5" stroke-dasharray="1 1" />
    <!-- 路线 -->
    <g v-if="route && draw === null">
      <path :d="pathStr(route)" fill="none" stroke="rgba(77,232,176,.25)" stroke-width="2.4" stroke-linejoin="round" />
      <path :d="pathStr(route)" fill="none" stroke="#45E3A8" stroke-width=".6" stroke-dasharray="1.6 1.2" stroke-linejoin="round" />
      <path v-if="donePath" :d="donePath" fill="none" stroke="#26C6DA" stroke-width="1.1" stroke-linejoin="round" />
      <template v-if="edit"><circle v-for="(p, i) in route" :key="`e${i}`" :cx="p[0]" :cy="p[1]" r=".9" fill="#14253B" stroke="#45E3A8" stroke-width=".35" /></template>
      <g :transform="`translate(${route[0][0]} ${route[0][1]})`"><circle r="1.8" fill="rgba(255,183,77,.2)" stroke="#FFC15C" stroke-width=".5" /><text y="-2.8" class="bm-tag">起点</text></g>
    </g>
    <!-- 录制中 -->
    <g v-if="drawPath"><path :d="drawPath" fill="none" stroke="#FF7A7A" stroke-width="1" stroke-linejoin="round" /><circle :cx="route![0][0]" :cy="route![0][1]" r="1.4" fill="#FF7A7A" /></g>
    <!-- 任务点 -->
    <g v-for="(p, i) in pts" :key="`p${i}`" :transform="`translate(${p.mx} ${p.my})`">
      <circle v-if="i === sel" r="3.6" fill="none" stroke="#FFC15C" stroke-width=".45" />
      <circle r="2" :fill="ptColor(p.st)" :stroke="p.st === 'done' ? '#7FF3FF' : p.st === 'bad' ? '#FFB0B0' : p.st === 'cur' ? '#FFFFFF' : '#FFC15C'" stroke-width=".4" />
      <text y=".9" class="bm-pt" :fill="p.st === 'done' ? '#0B1C2E' : p.st === 'bad' ? '#fff' : '#FFD08A'">{{ i + 1 }}</text>
    </g>
    <!-- 重定位箭头 -->
    <g v-if="arrow" :transform="`translate(${arrow.x} ${arrow.y}) rotate(${arrow.yaw})`"><line x1="0" y1="0" x2="9" y2="0" stroke="#FF7A7A" stroke-width=".8" /><path d="M9 -2 L12 0 L9 2 Z" fill="#FF7A7A" /><circle r="1.2" fill="#FF7A7A" /></g>
    <!-- 机器人 -->
    <g v-if="robot" :transform="`translate(${robot.x} ${robot.y})`">
      <circle r="7" :fill="`url(#rb-${uid})`" class="bm-pulse" />
      <g :transform="`rotate(${robot.yaw})`"><path d="M3.2 0 L-1.8 2.2 L-0.8 0 L-1.8 -2.2 Z" fill="#7FF3FF" stroke="#0B1C2E" stroke-width=".25" /></g>
    </g>
  </svg>
  <div v-if="controls" class="bm-ctl" @click.stop>
    <button type="button" title="放大" @click="zoomBtn(1 / 1.4)"><PlusOutlined /></button>
    <button type="button" title="缩小" :disabled="!zoomed" @click="zoomBtn(1.4)"><MinusOutlined /></button>
    <button type="button" title="还原" :disabled="!zoomed" @click="reset"><CompressOutlined /></button>
  </div>
  </template>
  </div>
</template>

<style scoped>
.bm-wrap { position: relative; width: 100%; height: 100%; }
.bm-wrap > :deep(.pcv), .bm-wrap > :deep(.sat) { position: absolute; inset: 0; }
.bm { display: block; width: 100%; height: 100%; touch-action: none; } .bm.pan { cursor: grab; } .bm.pick { cursor: crosshair; }
.bm-img { image-rendering: pixelated; }
.bm-ctl { position: absolute; right: 8px; bottom: 8px; display: flex; flex-direction: column; gap: 2px; padding: 3px; background: rgba(13,28,49,.78); border: 1px solid rgba(46,211,230,.2); border-radius: 8px; }
.bm-ctl button { width: 24px; height: 24px; display: grid; place-items: center; font-size: 12px; color: var(--muted, #B6CADC); background: none; border: 0; border-radius: 7px; cursor: pointer; }
.bm-ctl button:hover:not(:disabled) { color: #fff; background: rgba(46,211,230,.12); } .bm-ctl button:disabled { opacity: .35; cursor: default; }
.bm-tag { font-size: 2.4px; fill: #FFC15C; text-anchor: middle; }
.bm-room { font-size: 2.8px; fill: rgba(60,72,88,.55); text-anchor: middle; dominant-baseline: middle; letter-spacing: .2px; }
.bm-pt { font: 600 2.2px var(--mono, monospace); text-anchor: middle; }
.bm-pulse { transform-box: fill-box; transform-origin: center; animation: bm-pulse 2.8s ease-in-out infinite; }
@keyframes bm-pulse { 0%, 100% { opacity: .9; transform: scale(.85); } 50% { opacity: .35; transform: scale(1.15); } }
</style>
