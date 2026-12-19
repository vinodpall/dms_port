<script setup lang="ts">
/** 设备概览：按「设备仓库」组织——库里有什么（型号库存）、哪些要处理、最近入库了什么 */
import { computed, onMounted, ref } from 'vue'
import { RightOutlined } from '@ant-design/icons-vue'
import DeviceGlyph from '@/components/proto/DeviceGlyph.vue'
import { STATUSES, STATUS_META, TYPE_META, type Device, type DeviceStatus, type DeviceType } from '@/models/device'
import { deviceOverview, fleet, modelOf } from './store'

type Go = { type?: DeviceType; status?: DeviceStatus; model?: string; area?: string }
const emit = defineEmits<{ open: [Device]; list: [Go]; models: [] }>()

const all = computed(() => fleet.devices)
const ov = computed(() => deviceOverview.value)
const typeLabel = (t: DeviceType) => TYPE_META[t]?.label ?? t
const typeColor = (t: DeviceType) => TYPE_META[t]?.color ?? '#2ED3E6'

/* 总览条 */
const totalCount = computed(() => ov.value?.total ?? all.value.length)
const modelCount = computed(() => ov.value?.model_count ?? fleet.models.length)
const vendors = computed(() => new Set(fleet.models.map((m) => m.vendor).filter((x) => x && x !== '—')).size || fleet.models.length)
const typesN = computed(() => fleet.categories.length || new Set(fleet.models.map((m) => m.type)).size)
const SC: Record<DeviceStatus, string> = { online: 'var(--ok)', fault: 'var(--bad)', maintenance: 'var(--warn)', offline: 'var(--faint)' }
const status = computed(() =>
  STATUSES.map((s) => ({
    s,
    n: ov.value?.by_status?.[s] ?? all.value.filter((d) => d.status === s).length,
  })),
)

/* 型号库存：类型从数据动态汇总 */
const tf = ref<DeviceType | 'all'>('all')
const typeTabs = computed(() => {
  if (ov.value?.by_category?.length) {
    return ov.value.by_category.map((c) => ({ t: c.category, n: c.count }))
  }
  return [...new Set(fleet.models.map((m) => m.type))].map((t) => ({ t, n: all.value.filter((d) => d.type === t).length }))
})

/** 柱状图：优先取 overview.by_model */
const bars = computed(() => {
  if (ov.value?.by_model?.length) {
    return ov.value.by_model
      .filter((bm) => tf.value === 'all' || bm.category === tf.value)
      .map((bm) => {
        const mod = fleet.models.find((x) => x.numId === bm.id || x.id === String(bm.id))
        return { id: String(bm.id), name: bm.name, vendor: mod?.vendor ?? '—', n: bm.count }
      })
      .sort((a, b) => b.n - a.n)
  }
  return fleet.models
    .filter((m) => tf.value === 'all' || m.type === tf.value)
    .map((m) => ({ id: m.id, name: m.name, vendor: m.vendor, n: m.deviceCount ?? all.value.filter((d) => d.modelId === m.id).length }))
    .sort((a, b) => b.n - a.n)
})
const yMax = computed(() => { const mx = Math.max(1, ...bars.value.map((x) => x.n)); const st = mx <= 5 ? 1 : mx <= 10 ? 2 : 5; return Math.ceil((mx + 0.5) / st) * st })
const ticks = computed(() => { const st = yMax.value <= 6 ? 1 : yMax.value <= 12 ? 2 : 5; const r = []; for (let v = 0; v <= yMax.value; v += st) r.push(v); return r })
const grown = ref(false)
onMounted(() => requestAnimationFrame(() => requestAnimationFrame(() => (grown.value = true))))

/* 待处理：优先后端 pending，补足故障/维护/离线 */
const todo = computed(() => {
  if (ov.value?.pending?.length) {
    return ov.value.pending.map((raw) => {
      const dev = all.value.find((d) => d.numId === raw.id) ?? {
        id: String(raw.id), numId: raw.id, code: raw.code, sn: raw.sn, name: raw.name,
        type: raw.category || 'generic', modelId: String(raw.model_id), status: raw.status as DeviceStatus,
        battery: Number(raw.battery ?? 0), ip: raw.ip || '—', area: raw.scene_name || raw.area || '—',
        firmware: raw.firmware || '—', commissioned: '', lastSeen: '', tm: { speed: 0, latency: 0, x: 0, y: 0, yaw: 0 },
      }
      const tag = raw.status === 'fault' ? '故障' : raw.status === 'maintenance' ? '维护' : '离线'
      const lv = raw.status === 'fault' ? 'bad' : raw.status === 'maintenance' ? 'warn' : 'off'
      return { d: dev, modelName: raw.model_name || modelOf(dev)?.name || '', lv, tag, why: raw.last_seen_at?.slice(5, 16).replace('T', ' ') || '待关注' }
    })
  }
  return [
    ...all.value.filter((d) => d.status === 'fault').map((d) => ({ d, modelName: modelOf(d)?.name || '', lv: 'bad', tag: '故障', why: '待维修' })),
    ...all.value.filter((d) => d.status === 'maintenance').map((d) => ({ d, modelName: modelOf(d)?.name || '', lv: 'warn', tag: '维护', why: '维护中' })),
    ...all.value.filter((d) => d.status === 'offline').map((d) => ({ d, modelName: modelOf(d)?.name || '', lv: 'off', tag: '离线', why: d.lastSeen })),
  ].slice(0, 12)
})

/* 最近入库 */
const recent = computed(() => {
  if (ov.value?.recent?.length) {
    return ov.value.recent.slice(0, 6).map((r) => {
      const dev = all.value.find((d) => d.numId === r.id) ?? {
        id: String(r.id), numId: r.id, code: r.code, sn: '', name: r.name, type: 'generic',
        modelId: '', status: r.status as DeviceStatus, battery: 0, ip: '—', area: '—',
        firmware: '—', commissioned: r.created_at?.slice(0, 10) || '—', lastSeen: '—', tm: { speed: 0, latency: 0, x: 0, y: 0, yaw: 0 },
      }
      return {
        d: dev,
        sub: [modelOf(dev)?.name, dev.area].filter(Boolean).join(' · ') || r.code,
        date: r.created_at?.slice(0, 10) || dev.commissioned || '—',
      }
    })
  }
  return [...all.value].slice(0, 6).map((d) => ({
    d,
    sub: `${modelOf(d)?.name ?? '—'} · ${d.area}`,
    date: d.commissioned,
  }))
})
</script>

<template>
  <div class="pp-head"><div><h2>设备概览</h2></div></div>

  <section class="pp-panel ds-hero">
    <div class="nums">
      <button type="button" @click="emit('list', {})"><b class="mono">{{ totalCount }}</b><span>设备</span></button>
      <button type="button" @click="emit('models')"><b class="mono">{{ modelCount }}</b><span>型号</span></button>
      <div><b class="mono">{{ typesN }}</b><span>类型</span></div>
      <div><b class="mono">{{ vendors }}</b><span>厂商</span></div>
    </div>
    <div class="mix">
      <div class="cap">设备状态 <span v-if="ov?.plugin_count != null && ov.plugin_online != null" class="muted" style="margin-left:10px;font-weight:400">插件在线 {{ ov.plugin_online }} / {{ ov.plugin_count }}</span></div>
      <div class="bar"><i v-for="x in status" v-show="x.n" :key="x.s" :style="{ flexGrow: x.n, background: SC[x.s] }" /></div>
      <div class="legend">
        <button v-for="x in status" :key="x.s" type="button" :class="{ bad: x.s === 'fault' && x.n }" @click="emit('list', { status: x.s })">
          <i :style="{ background: SC[x.s] }" />{{ STATUS_META[x.s].label }}<b class="mono">{{ x.n }}</b>
        </button>
      </div>
    </div>
  </section>

  <div class="ds-main">
    <section class="pp-panel ds-stock">
      <div class="pp-panel-h"><h3>型号库存</h3>
        <div class="r ds-seg">
          <button type="button" :class="{ on: tf === 'all' }" @click="tf = 'all'">全部</button>
          <button v-for="x in typeTabs" :key="x.t" type="button" :class="{ on: tf === x.t }" @click="tf = x.t">{{ typeLabel(x.t) }}</button>
        </div>
      </div>
      <div v-if="!bars.length" class="ds-empty">暂无型号库存</div>
      <div v-else class="ds-chart" :class="{ tight: bars.length > 10 }">
        <div class="y"><span v-for="v in ticks" :key="v" class="mono" :style="{ bottom: `calc(var(--xb) + (100% - var(--xb) - var(--pt)) * ${v / yMax})` }">{{ v }}</span></div>
        <div class="plot">
          <i v-for="v in ticks" :key="v" class="grid" :class="{ base: v === 0 }" :style="{ bottom: `calc(var(--xb) + (100% - var(--xb) - var(--pt)) * ${v / yMax})` }" />
          <div class="cols">
            <a-tooltip v-for="x in bars" :key="x.id" :title="`${x.name} · ${x.vendor}：${x.n} 台`" :mouse-enter-delay="0.15">
              <button type="button" class="col" @click="emit('list', { model: x.id })">
                <div class="track"><div class="bar" :style="{ height: grown ? `${(x.n / yMax) * 100}%` : '0%' }"><b class="mono">{{ x.n }}</b></div></div>
                <span class="lb"><em>{{ x.name }}</em></span>
              </button>
            </a-tooltip>
          </div>
        </div>
      </div>
    </section>

    <div class="ds-col">
      <section class="pp-panel ds-todo-p">
        <div class="pp-panel-h"><h3>待处理</h3><span v-if="todo.length" class="ds-cnt">{{ todo.length }}</span></div>
        <ul v-if="todo.length" class="ds-todo">
          <li v-for="x in todo" :key="x.d.id + x.tag" :class="x.lv" @click="emit('open', x.d)">
            <em class="tag">{{ x.tag }}</em><b :title="x.d.name">{{ x.d.name }}</b><span class="muted">{{ x.modelName }}</span><small class="mono">{{ x.why }}</small><RightOutlined class="go" />
          </li>
        </ul>
        <div v-else class="ds-empty">暂无待处理设备</div>
      </section>
      <section class="pp-panel ds-new">
        <div class="pp-panel-h"><h3>最近入库</h3></div>
        <ul v-if="recent.length" class="ds-todo">
          <li v-for="item in recent" :key="item.d.id" @click="emit('open', item.d)">
            <DeviceGlyph :type="item.d.type" :size="20" :color="typeColor(item.d.type)" /><b :title="item.d.name">{{ item.d.name }}</b><span class="muted" :title="item.sub">{{ item.sub }}</span><small class="mono muted">{{ item.date }}</small>
          </li>
        </ul>
        <div v-else class="ds-empty">暂无入库记录</div>
      </section>
    </div>
  </div>
</template>

<style scoped>
/* 总览条 */
.ds-hero { display: flex; align-items: center; gap: 40px; padding: 20px 28px; margin-bottom: 16px; flex-wrap: wrap; }
.ds-hero .nums { display: flex; gap: 8px; padding-right: 40px; border-right: 1px solid var(--line); }
.ds-hero .nums > * { display: flex; flex-direction: column; gap: 2px; min-width: 72px; padding: 4px 10px; border: 0; border-radius: 6px; background: none; font: inherit; text-align: left; color: inherit; }
.ds-hero .nums button { cursor: pointer; } .ds-hero .nums button:hover { background: rgba(46,211,230,.06); }
.ds-hero .nums b { font-size: 30px; font-weight: 600; color: var(--title); line-height: 1.15; } .ds-hero .nums span { font-size: 12.5px; color: var(--muted); }
.ds-hero .mix { flex: 1 1 270px; min-width: 0; display: flex; flex-direction: column; gap: 10px; }
.ds-hero .cap { font-size: 12.5px; color: var(--muted); }
.ds-hero .mix .bar { display: flex; gap: 3px; height: 8px; border-radius: 4px; overflow: hidden; }
.ds-hero .mix .bar i { display: block; height: 8px; flex-basis: 0; }
.ds-hero .legend { display: flex; flex-wrap: wrap; gap: 6px 22px; }
.ds-hero .legend button { display: inline-flex; align-items: center; gap: 7px; padding: 2px 0; border: 0; background: none; font: inherit; font-size: 13px; color: var(--muted); cursor: pointer; }
.ds-hero .legend button:hover { color: var(--text); }
.ds-hero .legend i { width: 8px; height: 8px; border-radius: 2px; }
.ds-hero .legend b { font-size: 15px; font-weight: 600; color: var(--title); } .ds-hero .legend .bad b { color: var(--bad); }

/* 主区 */
.ds-main { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr); gap: 16px; height: max(440px, calc(var(--workspace-h) - 188px)); }
.ds-col { display: flex; flex-direction: column; gap: 16px; min-height: 0; }
.ds-stock, .ds-col > .pp-panel { display: flex; flex-direction: column; min-height: 0; }
.ds-todo-p { flex: 1; } .ds-new { min-height: 120px; flex: 0 1 auto; max-height: 70%; }
.ds-seg { display: flex; flex-wrap: wrap; padding: 2px; border-radius: 6px; background: rgba(46,211,230,.06); border: 1px solid var(--line); }
.ds-seg button { padding: 2px 12px; border: 0; border-radius: 4px; background: none; font: inherit; font-size: 12.5px; color: var(--muted); cursor: pointer; }
.ds-seg button.on { background: rgba(46,211,230,.18); color: var(--accent-text); }

/* 型号卡片 */

/* 列表 */
.ds-cnt { min-width: 22px; height: 20px; padding: 0 6px; margin-left: 8px; border-radius: 10px; background: rgba(255,122,122,.15); color: var(--bad); font-size: 12px; display: grid; place-items: center; }
.ds-todo { list-style: none; margin: 0; padding: 4px 0; flex: 1; min-height: 0; overflow-y: auto; }
.ds-todo li { display: flex; align-items: center; gap: 10px; height: 42px; padding: 0 18px; cursor: pointer; font-size: 13px; }
.ds-todo li + li { border-top: 1px dashed var(--line); }
.ds-todo li:hover { background: rgba(46,211,230,.05); }
.ds-todo .tag { flex: none; padding: 0 6px; line-height: 18px; border-radius: 3px; font-style: normal; font-size: 11.5px; background: rgba(106,132,160,.18); color: var(--muted); }
.ds-todo .bad .tag { background: rgba(255,122,122,.14); color: var(--bad); } .ds-todo .warn .tag { background: rgba(255,193,92,.14); color: var(--warn); }
.ds-todo b { font-weight: 500; flex: 0 0 26%; }
.ds-todo span { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; }
.ds-todo small { margin-left: auto; flex: none; font-size: 12px; color: var(--muted); }
.ds-todo .go { font-size: 10px; color: var(--faint, #5d7690); }
.ds-chart { --c: var(--chart-1); --xb: 40px; --pt: 26px; flex: 1; min-height: 0; display: flex; gap: 10px; padding: 12px 20px 14px 14px; }
.ds-chart .y { position: relative; width: 22px; flex: none; }
.ds-chart .y span { position: absolute; right: 0; transform: translateY(50%); font-size: 11px; color: var(--muted); line-height: 1; }
.ds-chart .plot { position: relative; flex: 1; min-width: 0; display: flex; gap: 18px; }
.ds-chart .grid { position: absolute; left: 0; right: 0; height: 0; border-top: 1px dashed rgba(120,160,210,.13); pointer-events: none; }
.ds-chart .grid.base { border-top: 1px solid rgba(120,160,210,.28); }
.ds-chart .cols { flex: 1; min-width: 0; display: flex; gap: 8px; }
.ds-chart .col { flex: 1; min-width: 0; display: flex; flex-direction: column; padding: 0; border: 0; background: none; font: inherit; color: inherit; cursor: pointer; }
.ds-chart .track { flex: 1; min-height: 0; display: flex; align-items: flex-end; justify-content: center; padding-top: var(--pt); }
.ds-chart .bar { position: relative; width: 100%; max-width: 34px; border-radius: 5px 5px 1px 1px; transition: height .7s cubic-bezier(.2,.8,.2,1), filter .15s, opacity .15s;
  background: var(--c); }
.ds-chart .bar b { position: absolute; left: 50%; bottom: 100%; transform: translate(-50%, -5px); font-size: 12.5px; font-weight: 600; color: var(--title); }
.ds-chart .lb { height: 40px; flex: none; padding: 8px 0 0; font-size: 11.5px; line-height: 1.3; color: var(--muted); text-align: center; overflow-wrap: anywhere;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.ds-chart .lb em { font-style: normal; }
.ds-chart.tight { --xb: 60px; }
.ds-chart.tight .lb { position: relative; height: 60px; display: block; overflow: visible; }
.ds-chart.tight .lb em { position: absolute; right: 50%; top: 6px; white-space: nowrap; transform-origin: right center; transform: rotate(-38deg); }
.ds-chart .plot:has(.col:hover) .col:not(:hover) .bar { opacity: .45; }
.ds-chart .col:hover .bar { filter: brightness(1.15); }
.ds-chart .col:hover .lb { color: var(--title); }
.ds-empty { margin: auto; padding: 20px; color: var(--muted); font-size: 13px; }
.ds-todo li b { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ds-todo li span.muted { max-width: 44%; }
@media (max-width: 1100px) {
  .ds-main { height: auto; grid-template-columns: minmax(0, 1fr); }
  .ds-stock { min-height: 300px; }
  .ds-new { max-height: 320px; }
  .ds-hero { gap: 18px; padding: 16px; }
  .ds-hero .nums { padding-right: 0; border: 0; }
}
</style>
