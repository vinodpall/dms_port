<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { RollbackOutlined, FullscreenOutlined, BellOutlined } from '@ant-design/icons-vue'
import DonutChart from '@/components/proto/DonutChart.vue'
import LineChart from '@/components/proto/LineChart.vue'
import ScenePlan from '@/components/proto/ScenePlan.vue'
import { SCENE_STATUS, SCENE_TYPES, TYPE_COLOR, type PlanItem, type SceneStatus } from '@/mock/scenes'
import { scenesApi, type BookingOut, type SceneEventOut, type SceneOut } from '@/api/scenes'
import { wsClient } from '@/api/ws'
import { pad } from '@/utils'

interface ScreenSummary {
  scene_total: number
  scene_bookable: number
  scene_in_use: number
  total_area: number
  total_capacity: number
  device_total: number
  device_online: number
  bookings_today: number
  usage_rate_today: number
  facility_abnormal: number
}

interface ScreenUsageItem {
  scene_id: number
  scene_name: string
  booked_minutes: number
  open_minutes: number
  rate: number
}

interface ScreenTrendItem {
  date: string
  bookings: number
  hours: number
}

interface ScreenSiteItem {
  id: number
  code: string
  name: string
  type: string
  status: string
  site?: number[] | null
  in_use: boolean
  device_total: number
  device_online: number
  bookings_today: number
}

interface SceneScreenPayload {
  summary?: ScreenSummary
  usage?: ScreenUsageItem[]
  today_bookings?: BookingOut[]
  events?: SceneEventOut[]
  trend?: ScreenTrendItem[]
  site_plan?: ScreenSiteItem[]
  videos?: unknown[]
}

document.title = '训练场实时态势 · 具身智能训练场'
const router = useRouter()
/** 1920×1080 设计稿等比缩放 */
const scale = ref(1)
const fit = () => { scale.value = Math.min(window.innerWidth / 1920, window.innerHeight / 1080) }
const now = ref(new Date())
let t1 = 0, t2 = 0, t3 = 0
let unsubEvents: (() => void) | null = null
const evOff = ref(0)

const scenes = ref<SceneOut[]>([])
const screenData = ref<SceneScreenPayload>({})
const rawEvents = ref<SceneEventOut[]>([])
const todayBookings = ref<BookingOut[]>([])

function fmtTime(v?: string | null) {
  return v ? v.slice(0, 5) : '--:--'
}

async function loadAll() {
  const [scrRes, listRes] = await Promise.allSettled([
    scenesApi.screen(7),
    scenesApi.list({ size: 100 }),
  ])
  if (scrRes.status === 'fulfilled' && scrRes.value) {
    const scr = scrRes.value as unknown as SceneScreenPayload
    screenData.value = scr
    rawEvents.value = scr.events ?? []
    todayBookings.value = scr.today_bookings ?? []
  }
  if (listRes.status === 'fulfilled') scenes.value = listRes.value.items ?? []
}

onMounted(() => {
  fit(); window.addEventListener('resize', fit)
  loadAll()
  unsubEvents = wsClient.subscribe('scene.events', () => {
    loadAll()
  })
  t1 = window.setInterval(() => (now.value = new Date()), 1000)
  t2 = window.setInterval(() => {
    if (rawEvents.value.length > 1) evOff.value = (evOff.value + 1) % rawEvents.value.length
  }, 2800)
  t3 = window.setInterval(loadAll, 30000)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', fit)
  clearInterval(t1); clearInterval(t2); clearInterval(t3)
  unsubEvents?.()
  unsubEvents = null
})

const clock = computed(() => `${pad(now.value.getHours())}:${pad(now.value.getMinutes())}:${pad(now.value.getSeconds())}`)
const dateStr = computed(() => { const d = now.value; return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} 星期${'日一二三四五六'[d.getDay()]}` })
const goFull = () => document.documentElement.requestFullscreen?.().catch(() => {})
const back = () => (window.opener ? window.close() : router.push('/m/scene'))

const typeColor = (t?: string | null) => (t && TYPE_COLOR[t]) || '#2ED3E6'
const statusMeta = (s?: string | null) =>
  (s && SCENE_STATUS[s as SceneStatus]) || { t: s || '-', c: '#8EA6BE', b: 'default' as const }

const nowHHMM = computed(() => `${pad(now.value.getHours())}:${pad(now.value.getMinutes())}`)

const activeTodayBookings = computed(() =>
  todayBookings.value.filter((b) => b.status !== 'cancelled')
)

const siteItems = computed<ScreenSiteItem[]>(() => {
  if (screenData.value.site_plan?.length) return screenData.value.site_plan
  return scenes.value.map((s) => ({
    id: s.id,
    code: s.code,
    name: s.name,
    type: s.type,
    status: s.status,
    site: s.site ?? null,
    in_use: false,
    device_total: s.device_count,
    device_online: s.device_count,
    bookings_today: s.upcoming_bookings,
  }))
})

const inUseMap = computed<Record<number, string>>(() => {
  const m: Record<number, string> = {}
  const curT = nowHHMM.value
  for (const s of siteItems.value) {
    if (s.in_use) m[s.id] = '使用中'
  }
  for (const b of activeTodayBookings.value) {
    const ts = fmtTime(b.time_start)
    const te = fmtTime(b.time_end)
    if (b.status === 'confirmed' && ts <= curT && curT <= te) {
      m[b.scene_id] = `${b.team}${b.purpose ? ' · ' + b.purpose : ''}`
    }
  }
  return m
})

const KPIS = computed(() => {
  const sum = screenData.value.summary
  return [
    { l: '场景总数', v: sum?.scene_total ?? scenes.value.length, u: '个' },
    { l: '可预约', v: sum?.scene_bookable ?? scenes.value.filter((s) => s.status === 'active' || s.status === 'trial').length, u: '个' },
    { l: '使用中', v: sum?.scene_in_use ?? Object.keys(inUseMap.value).length, u: '个' },
    { l: '场地面积', v: Number(sum?.total_area ?? scenes.value.reduce((a, s) => a + Number(s.area || 0), 0)).toLocaleString('en-US'), u: 'm²' },
    { l: '今日预约', v: sum?.bookings_today ?? activeTodayBookings.value.length, u: '场' },
    { l: '在线/总设备', v: `${sum?.device_online ?? 0}/${sum?.device_total ?? scenes.value.reduce((a, s) => a + Number(s.device_count || 0), 0)}`, u: '台' },
  ]
})

const byType = computed(() => {
  const types = Array.from(new Set([...SCENE_TYPES, ...scenes.value.map((s) => s.type)]))
  return types
    .map((t) => ({
      label: t,
      color: typeColor(t),
      value: scenes.value.filter((s) => s.type === t).length,
      area: scenes.value.filter((s) => s.type === t).reduce((a, s) => a + Number(s.area || 0), 0),
    }))
    .filter((x) => x.value > 0)
})

const usage = computed(() => {
  const apiUsage = screenData.value.usage
  if (apiUsage?.length) {
    return apiUsage.slice(0, 7).map((u) => {
      const sc = scenes.value.find((s) => s.id === u.scene_id)
      const pct = Math.min(100, Math.round(Number(u.rate || 0) * 100))
      return { name: u.scene_name, v: pct, c: typeColor(sc?.type) }
    })
  }
  return []
})

const trendRows = computed(() => screenData.value.trend ?? [])
const trendLabels = computed(() =>
  trendRows.value.length ? trendRows.value.map((d) => d.date.slice(5)) : ['--'],
)
const trendBookings = computed(() =>
  trendRows.value.length ? trendRows.value.map((d) => d.bookings) : [0],
)
const trendHours = computed(() =>
  trendRows.value.length ? trendRows.value.map((d) => Number(d.hours || 0)) : [0],
)

const displayEvents = computed(() => {
  const list = rawEvents.value
  if (!list.length) return []
  const count = Math.min(6, list.length)
  return Array.from({ length: count }, (_, i) => {
    const ev = list[(evOff.value + i) % list.length]
    const lv = ev.level === 'error' || ev.level === 'bad' ? 'bad' : ev.level === 'warn' || ev.level === 'warning' ? 'warn' : 'info'
    const t = ev.created_at ? ev.created_at.slice(11, 19) : '--:--:--'
    return { id: ev.id, lv, t, s: ev.scene_name, m: ev.message }
  })
})

function siteOf(s: Pick<ScreenSiteItem, 'site'>, idx: number): [number, number, number, number] {
  if (Array.isArray(s.site) && s.site.length === 4) {
    return [Number(s.site[0]), Number(s.site[1]), Number(s.site[2]), Number(s.site[3])]
  }
  const col = idx % 4
  const row = Math.floor(idx / 4)
  return [4 + col * 30, 4 + row * 22, 26, 18]
}

function planOf(s: { id: number; name: string }): PlanItem[] {
  const full = scenes.value.find((x) => x.id === s.id) as (SceneOut & { plan?: PlanItem[] }) | undefined
  if (Array.isArray(full?.plan) && full.plan.length) return full.plan
  return [{ k: 'zone', x: 8, y: 8, w: 144, h: 84, t: s.name }]
}

const CAMS = computed(() =>
  scenes.value.slice(0, 4).map((s, i) => ({ s, n: `CAM-${pad(i + 1)}` }))
)

const BOOK = computed(() => {
  const curT = nowHHMM.value
  return activeTodayBookings.value.slice(0, 7).map((b) => {
    const ts = fmtTime(b.time_start)
    const te = fmtTime(b.time_end)
    const st: 'done' | 'run' | 'wait' = te < curT ? 'done' : ts <= curT ? 'run' : 'wait'
    const sName = b.scene_name || scenes.value.find((s) => s.id === b.scene_id)?.name || `#${b.scene_id}`
    return { id: b.id, t: `${ts}–${te}`, s: sName, team: b.team, st }
  })
})
const ST = { done: { t: '已结束', c: '#8EA6BE' }, run: { t: '进行中', c: '#45E3A8' }, wait: { t: '待开始', c: '#2ED3E6' } } as const
</script>

<template>
  <div class="ss-wrap">
    <div class="ss" :style="{ transform: `translate(-50%, -50%) scale(${scale})` }">
      <header class="ss-top">
        <div class="ss-tl"><span class="ss-date">{{ dateStr }}</span><span class="ss-wea">实时数据 · 自动刷新</span></div>
        <div class="ss-title"><h1>具身智能训练场 · 实时态势</h1><small>EMBODIED AI TRAINING GROUND · REAL-TIME SITUATION</small></div>
        <div class="ss-tr"><span class="ss-clock">{{ clock }}</span><a-button size="small" ghost @click="goFull"><FullscreenOutlined /> 全屏</a-button><a-button size="small" ghost @click="back"><RollbackOutlined /> 返回</a-button></div>
      </header>

      <div class="ss-body">
        <section class="ss-col">
          <div class="ss-panel">
            <h3>训练场概况</h3>
            <div class="ss-kpis"><div v-for="k in KPIS" :key="k.l" class="ss-kpi"><b>{{ k.v }}<i>{{ k.u }}</i></b><span>{{ k.l }}</span></div></div>
          </div>
          <div class="ss-panel">
            <h3>场景类型分布</h3>
            <div class="ss-dev">
              <DonutChart :data="byType" :size="170" :title="`${screenData.summary?.scene_total ?? scenes.length}`" sub="场景总数" />
              <ul class="ss-legend"><li v-for="t in byType" :key="t.label"><i :style="{ background: t.color }" />{{ t.label }}<b>{{ t.value }}<em> 个 · {{ t.area }} m²</em></b></li></ul>
            </div>
          </div>
          <div class="ss-panel grow">
            <h3>场景使用率 <small>今日</small></h3>
            <div v-for="u in usage" :key="u.name" class="ss-bar"><span>{{ u.name }}</span><div><i :style="{ width: u.v + '%' }" /></div><b>{{ u.v }}%</b></div>
            <div v-if="!usage.length" style="color:#8EA6BE;text-align:center;padding:24px 0">暂无启用场景</div>
          </div>
        </section>

        <section class="ss-mid">
          <div class="ss-map">
            <svg class="ss-site" viewBox="0 0 160 90" preserveAspectRatio="none">
              <defs><pattern id="ss-g" width="4" height="4" patternUnits="userSpaceOnUse"><path d="M4 0H0V4" fill="none" stroke="#2ED3E6" stroke-opacity=".06" stroke-width=".2" /></pattern></defs>
              <rect width="160" height="90" fill="#0D1C30" /><rect width="160" height="90" fill="url(#ss-g)" />
              <path d="M2 50 H158 M64 2 V88 M128 2 V88 M94 2 V50" stroke="#244064" stroke-width="2.4" fill="none" />
              <path d="M2 50 H158 M64 2 V88 M128 2 V88 M94 2 V50" stroke="#2ED3E6" stroke-opacity=".35" stroke-width=".25" stroke-dasharray="1.6 1.4" fill="none" />
              <g transform="translate(132 54)"><rect width="22" height="18" rx=".6" fill="#2ED3E6" fill-opacity=".08" stroke="#2ED3E6" stroke-opacity=".4" stroke-width=".3" /><rect x="3" y="3" width="7" height="5" fill="#2ED3E6" fill-opacity=".18" /><rect x="12" y="3" width="7" height="5" fill="#2ED3E6" fill-opacity=".18" /><rect x="3" y="10" width="16" height="5" fill="#2ED3E6" fill-opacity=".12" /><text x="11" y="20.6" text-anchor="middle" fill="#B6CADC" font-size="1.8">综合楼 · 监控中心</text></g>
              <g v-for="(s, idx) in siteItems" :key="s.id">
                <ScenePlan nested :items="planOf(s)" :labels="false" :anim="!!inUseMap[s.id]" :dim="s.status !== 'active'" :x="siteOf(s, idx)[0]" :y="siteOf(s, idx)[1]" :width="siteOf(s, idx)[2]" :height="siteOf(s, idx)[3]" />
                <rect :x="siteOf(s, idx)[0]" :y="siteOf(s, idx)[1]" :width="siteOf(s, idx)[2]" :height="siteOf(s, idx)[3]" fill="none" :stroke="inUseMap[s.id] ? '#45E3A8' : statusMeta(s.status).c" :stroke-width="inUseMap[s.id] ? .5 : .3" :stroke-opacity="inUseMap[s.id] ? 1 : .6">
                  <animate v-if="inUseMap[s.id]" attributeName="stroke-opacity" values="1;.35;1" dur="2.4s" repeatCount="indefinite" />
                </rect>
              </g>
            </svg>
            <div v-for="(s, idx) in siteItems" :key="s.id" class="ss-tag" :class="{ on: inUseMap[s.id], [s.status]: true }" :style="{ left: (siteOf(s, idx)[0] / 1.6) + '%', top: (siteOf(s, idx)[1] / 0.9) + '%', '--c': typeColor(s.type) }">
              <b>{{ s.name }}</b><span>{{ inUseMap[s.id] ?? `${statusMeta(s.status).t} · ${s.device_online}/${s.device_total}台` }}</span>
            </div>
            <div class="ss-map-hd"><span>训练场总平面图</span><em>LIVE</em></div>
            <div class="ss-map-lg"><span><i style="background:#45E3A8" />使用中</span><span><i style="background:#2ED3E6" />空闲</span><span><i style="background:#FFC15C" />维护中</span><span><i style="background:#8EA6BE" />规划中</span></div>
            <i class="ss-c tl" /><i class="ss-c tr" /><i class="ss-c bl" /><i class="ss-c br" />
          </div>
          <div class="ss-panel ss-trend">
            <h3>近 7 日场地预约与使用趋势 <span class="ss-lg"><i style="background:#2ED3E6" />预约场次<i style="background:#45E3A8" />使用时长(h)</span></h3>
            <LineChart :series="[{ name: '预约场次', color: '#2ED3E6', data: trendBookings }, { name: '使用时长', color: '#45E3A8', data: trendHours }]" :labels="trendLabels" :height="170" :min="0" :max="Math.max(8, ...trendBookings, ...trendHours)" />
          </div>
        </section>

        <section class="ss-col">
          <div class="ss-panel">
            <h3><BellOutlined /> 场地事件 <small>共 {{ rawEvents.length }} 条</small></h3>
            <TransitionGroup v-if="displayEvents.length" name="ss-al" tag="ul" class="ss-alerts">
              <li v-for="a in displayEvents" :key="a.id" :class="a.lv"><i />{{ a.t }}<b>{{ a.s }}</b><span>{{ a.m }}</span></li>
            </TransitionGroup>
            <div v-else style="color:#8EA6BE;text-align:center;padding:40px 0">暂无场地事件</div>
          </div>
          <div class="ss-panel">
            <h3>视频监控 <small>{{ CAMS.length }} 路</small></h3>
            <div class="ss-cams">
              <div v-for="c in CAMS" :key="c.n" class="ss-cam">
                <div class="view"><ScenePlan :items="planOf(c.s)" :labels="false" /></div>
                <span class="rec">● REC</span><span class="cn">{{ c.n }} · {{ c.s.name }}</span>
              </div>
            </div>
          </div>
          <div class="ss-panel grow">
            <h3>今日预约排程 <small>{{ activeTodayBookings.length }} 场</small></h3>
            <div v-for="b in BOOK" :key="b.id" class="ss-book" :class="b.st"><span class="mono">{{ b.t }}</span><b>{{ b.s }}</b><span>{{ b.team }}</span><em :style="{ color: ST[b.st].c, borderColor: ST[b.st].c }">{{ ST[b.st].t }}</em></div>
            <div v-if="!BOOK.length" style="color:#8EA6BE;text-align:center;padding:24px 0">今日暂无预约</div>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ss-wrap { position: fixed; inset: 0; overflow: hidden; background: #0B1525; }
.ss { --c1: #2ED3E6; --mono: 'JetBrains Mono', Consolas, monospace; position: absolute; left: 50%; top: 50%; width: 1920px; height: 1080px; display: flex; flex-direction: column; color: #F3F8FC;
  background: linear-gradient(rgba(46,211,230,.04) 1px, transparent 1px) 0 0 / 48px 48px, linear-gradient(90deg, rgba(46,211,230,.04) 1px, transparent 1px) 0 0 / 48px 48px, radial-gradient(ellipse 70% 60% at 50% 45%, #173558, #0C182B 75%); }
.mono { font-family: var(--mono); }
.ss-top { position: relative; height: 92px; flex: none; display: flex; align-items: center; justify-content: space-between; padding: 0 28px; background: linear-gradient(180deg, rgba(23,53,88,.9), transparent); }
.ss-top::after { content: ''; position: absolute; left: 0; right: 0; bottom: 8px; height: 2px; background: linear-gradient(90deg, transparent, var(--c1) 30%, transparent 38%, transparent 62%, var(--c1) 70%, transparent); opacity: .6; }
.ss-title { position: absolute; left: 50%; top: 0; transform: translateX(-50%); width: 760px; height: 82px; text-align: center; padding-top: 8px; background: linear-gradient(180deg, rgba(38,198,218,.22), rgba(38,198,218,.03)); clip-path: polygon(0 0, 100% 0, 92% 100%, 8% 100%); border-bottom: 2px solid var(--c1); }
.ss-title h1 { margin: 0; line-height: 1.3; font-size: 34px; font-weight: 700; letter-spacing: 6px; color: #fff; text-shadow: 0 0 18px rgba(46,211,230,.7); }
.ss-title small { display: block; margin-top: 2px; font: 10px var(--mono); letter-spacing: 3px; color: var(--c1); opacity: .75; }
.ss-tl, .ss-tr { display: flex; align-items: center; gap: 18px; font-size: 15px; color: #B6CADC; }
.ss-clock { font: 600 26px var(--mono); color: #fff; letter-spacing: 2px; margin-right: 8px; }
.ss-tr :deep(.ant-btn) { border-color: rgba(46,211,230,.45); color: var(--c1); }
.ss-body { flex: 1; min-height: 0; display: grid; grid-template-columns: 470px 1fr 470px; gap: 18px; padding: 8px 22px 22px; }
.ss-col, .ss-mid { display: flex; flex-direction: column; gap: 16px; min-height: 0; }
.ss-panel { position: relative; padding: 14px 18px 16px; background: linear-gradient(180deg, rgba(27,51,82,.82), rgba(19,38,63,.7)); border: 1px solid rgba(46,211,230,.2); }
.ss-panel::before { content: ''; position: absolute; left: -1px; top: -1px; width: 14px; height: 14px; border-left: 2px solid var(--c1); border-top: 2px solid var(--c1); }
.ss-panel::after { content: ''; position: absolute; right: -1px; bottom: -1px; width: 14px; height: 14px; border-right: 2px solid var(--c1); border-bottom: 2px solid var(--c1); }
.ss-panel.grow { flex: 1; min-height: 0; overflow: hidden; }
.ss-panel h3 { display: flex; align-items: center; gap: 8px; margin: 0 0 12px; padding: 4px 0 6px 14px; font-size: 18px; font-weight: 600; letter-spacing: 2px; color: #fff; background: linear-gradient(90deg, rgba(38,198,218,.28), transparent 70%); border-left: 3px solid var(--c1); }
.ss-panel h3 small { margin-left: auto; font-size: 12px; font-weight: 400; color: #B6CADC; letter-spacing: 0; }
.ss-kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.ss-kpi { padding: 10px 0; text-align: center; background: rgba(46,211,230,.06); border: 1px solid rgba(46,211,230,.14); }
.ss-kpi b { display: block; font: 700 28px var(--mono); color: #7FF3FF; text-shadow: 0 0 10px rgba(46,211,230,.5); }
.ss-kpi i { font-style: normal; font-size: 13px; color: #B6CADC; margin-left: 3px; font-weight: 400; }
.ss-kpi span { font-size: 13px; color: #B6CADC; }
.ss-dev { display: flex; align-items: center; gap: 18px; }
.ss-legend { flex: 1; list-style: none; margin: 0; padding: 0; }
.ss-legend li { display: flex; align-items: center; gap: 8px; padding: 6px 0; font-size: 14px; color: #B9D4E0; border-bottom: 1px dashed rgba(46,211,230,.12); }
.ss-legend li i { width: 9px; height: 9px; transform: rotate(45deg); }
.ss-legend b { margin-left: auto; font: 600 16px var(--mono); color: #fff; } .ss-legend em { font-style: normal; color: #8EA6BE; font-size: 12px; font-weight: 400; }
.ss-bar { display: grid; grid-template-columns: 116px 1fr 46px; align-items: center; gap: 10px; margin: 10px 0; font-size: 14px; color: #B9D4E0; }
.ss-bar > div { height: 10px; background: rgba(46,211,230,.08); }
.ss-bar i { display: block; height: 100%; background: linear-gradient(90deg, #12B5CB, #7FF3FF); box-shadow: 0 0 8px rgba(46,211,230,.5); }
.ss-bar b { font: 600 14px var(--mono); color: #7FF3FF; text-align: right; }
.ss-map { position: relative; flex: 1; min-height: 0; overflow: hidden; border: 1px solid rgba(46,211,230,.3); }
.ss-site { position: absolute; inset: 0; width: 100%; height: 100%; }
.ss-tag { position: absolute; transform: translate(6px, 6px); padding: 4px 10px; background: rgba(13,30,52,.82); border: 1px solid color-mix(in srgb, var(--c) 60%, transparent); border-left: 3px solid var(--c); display: flex; flex-direction: column; line-height: 1.35; pointer-events: none; }
.ss-tag b { font-size: 15px; color: #fff; } .ss-tag span { font-size: 12px; color: #B6CADC; }
.ss-tag.on { box-shadow: 0 0 16px rgba(77,232,176,.35); } .ss-tag.on span { color: #45E3A8; }
.ss-tag.maint span { color: #FFC15C; } .ss-tag.planning { opacity: .75; }
.ss-map-hd { position: absolute; right: 0; top: 0; display: flex; gap: 10px; align-items: center; padding: 8px 18px; font-size: 16px; letter-spacing: 2px; background: linear-gradient(270deg, rgba(13,30,52,.92), transparent); }
.ss-map-hd em { font: 600 11px var(--mono); font-style: normal; color: #FF7A7A; padding: 1px 6px; border: 1px solid #FF7A7A; animation: ss-blink 1.6s steps(2) infinite; }
.ss-map-lg { position: absolute; right: 16px; bottom: 12px; display: flex; gap: 16px; padding: 6px 12px; font-size: 13px; color: #B9D4E0; background: rgba(13,30,52,.82); border: 1px solid rgba(46,211,230,.2); }
.ss-map-lg i { display: inline-block; width: 10px; height: 10px; margin-right: 6px; border-radius: 4px; vertical-align: -1px; }
.ss-c { position: absolute; width: 26px; height: 26px; border: 3px solid var(--c1); pointer-events: none; }
.ss-c.tl { left: 6px; top: 6px; border-right: 0; border-bottom: 0; } .ss-c.tr { right: 6px; top: 6px; border-left: 0; border-bottom: 0; }
.ss-c.bl { left: 6px; bottom: 6px; border-right: 0; border-top: 0; } .ss-c.br { right: 6px; bottom: 6px; border-left: 0; border-top: 0; }
.ss-trend { flex: none; height: 240px; } .ss-trend :deep(svg) { width: 100%; }
.ss-lg { margin-left: auto; display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 400; color: #B6CADC; letter-spacing: 0; }
.ss-lg i { width: 14px; height: 3px; margin-left: 10px; }
.ss-alerts { list-style: none; margin: 0; padding: 0; height: 222px; overflow: hidden; }
.ss-alerts li { display: grid; grid-template-columns: 10px 70px 104px 1fr; align-items: center; gap: 8px; height: 37px; font: 13px var(--mono); color: #B6CADC; border-bottom: 1px dashed rgba(46,211,230,.12); }
.ss-alerts li i { width: 8px; height: 8px; border-radius: 50%; background: #2ED3E6; }
.ss-alerts li.warn i { background: #FFC15C; box-shadow: 0 0 6px #FFC15C; } .ss-alerts li.bad i { background: #FF7A7A; box-shadow: 0 0 8px #FF7A7A; }
.ss-alerts li b { color: #fff; font-weight: 500; font-family: system-ui, sans-serif; } .ss-alerts li span { font-family: system-ui, sans-serif; color: #B9D4E0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ss-alerts li.bad span { color: #FFB0B0; }
.ss-al-move, .ss-al-enter-active, .ss-al-leave-active { transition: all .5s ease; }
.ss-al-enter-from { opacity: 0; transform: translateY(-10px); } .ss-al-leave-to { opacity: 0; } .ss-al-leave-active { position: absolute; }
.ss-cams { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.ss-cam { position: relative; aspect-ratio: 16 / 10; overflow: hidden; background: #0C1728; border: 1px solid rgba(46,211,230,.25); perspective: 300px; }
.ss-cam .view { position: absolute; left: -12%; right: -12%; top: 4%; bottom: -30%; transform: rotateX(48deg) rotateZ(-8deg); transform-origin: 50% 40%; filter: brightness(1.1) contrast(1.1); }
.ss-cam::after { content: ''; position: absolute; inset: 0; background: repeating-linear-gradient(0deg, rgba(0,0,0,.18) 0 1px, transparent 1px 3px), radial-gradient(ellipse at center, transparent 50%, rgba(0,0,0,.55)); pointer-events: none; }
.ss-cam .rec { position: absolute; z-index: 1; right: 6px; top: 4px; font: 600 10px var(--mono); color: #FF7A7A; animation: ss-blink 1.6s steps(2) infinite; }
.ss-cam .cn { position: absolute; z-index: 1; left: 0; right: 0; bottom: 0; padding: 3px 8px; font-size: 12px; background: linear-gradient(0deg, rgba(11,21,37,.95), transparent); }
.ss-book { display: grid; grid-template-columns: 104px 1fr 70px 58px; align-items: center; gap: 8px; height: 33px; font-size: 13px; color: #B6CADC; border-bottom: 1px dashed rgba(46,211,230,.12); }
.ss-book b { color: #fff; font-weight: 500; } .ss-book.done { opacity: .55; }
.ss-book em { font-style: normal; font-size: 12px; text-align: center; border: 1px solid; border-radius: 4px; line-height: 20px; }
@keyframes ss-blink { 50% { opacity: .25; } }
</style>
