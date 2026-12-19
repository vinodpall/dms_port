<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { HomeOutlined, EnvironmentOutlined, ScheduleOutlined, ProfileOutlined } from '@ant-design/icons-vue'
import ModuleShell from '@/components/proto/ModuleShell.vue'
import './biz/biz.css'
import BizHome from './biz/BizHome.vue'
import CmdList from '@/components/plugin/CmdList.vue'
import LogList from '@/components/plugin/LogList.vue'
import BizNav from './biz/BizNav.vue'
import BizRoutes from './biz/BizRoutes.vue'
import BizTasks from './biz/BizTasks.vue'
import BizRecords from './biz/BizRecords.vue'
import BizAlarms from './biz/BizAlarms.vue'
import BizLogs from './biz/BizLogs.vue'
import TaskLaunch from './biz/TaskLaunch.vue'
import BizMap from './biz/BizMap.vue'
import { activeSlot } from './biz/mapHost'
import type { BizDeviceSummary } from '@/api/biz'
import {
  bizCaps,
  bizLoading,
  bizReady,
  CAT_LABEL,
  contextError, home,
  curDevice,
  curId,
  curNumId,
  currentRun,
  desc,
  devices,
  hasCap,
  initBizStore,
  isGpsMap,
  isOnline,
  selectRobot,
  switching,
  taskTypes,
  teardownBizWs,
} from './biz/store'
import { useSession } from '@/stores/session'
import { busyOf, execute, ctrlState } from '@/plugins/runtime'

const session = useSession()
document.title = '机器人业务管理 · 具身智能训练场'

onMounted(() => {
  initBizStore()
})
onBeforeUnmount(() => {
  teardownBizWs()
})

const ALL_MENU = [
  { key: 'home', label: '首页', icon: HomeOutlined, group: '概览' },
  { key: 'nav', label: '导航管理', icon: EnvironmentOutlined, group: '巡检作业' },
  { key: 'task', label: '任务管理', icon: ScheduleOutlined, group: '巡检作业' },
  { key: 'log', label: '日志管理', icon: ProfileOutlined, group: '记录' },
]

/** 按设备 capabilities 动态决定菜单，不按机型写分支 */
const MENU = computed(() =>
  ALL_MENU.filter((m) => {
    if (m.key === 'nav') return bizCaps.value.map || bizCaps.value.navigation
    if (m.key === 'task') return bizCaps.value.task
    return true
  }),
)

const PAGES = computed<Record<string, { t: string; d: string; tabs: { k: string; t: string }[] }>>(() => {
  const cap = bizCaps.value
  const navTabs: { k: string; t: string }[] = []
  if (cap.map) navTabs.push({ k: 'build', t: '录包建图' })
  if (cap.navigation) navTabs.push({ k: 'loc', t: '导航定位' })
  if (cap.map && !isGpsMap.value) navTabs.push({ k: 'edit', t: '地图编辑' })
  if (cap.map || cap.navigation) navTabs.push({ k: 'file', t: '文件管理' })

  const taskTabs: { k: string; t: string }[] = []
  if (taskTypes.value.includes('track')) taskTabs.push({ k: 'route', t: '循迹路线' })
  if (taskTypes.value.includes('point')) taskTabs.push({ k: 'pub', t: '发布点任务' })
  if (cap.task) {
    taskTabs.push({ k: 'multi', t: '多任务组' })
    taskTabs.push({ k: 'sched', t: '定时任务' })
  }

  const logTabs: { k: string; t: string }[] = []
  if (cap.inspect || cap.task) logTabs.push({ k: 'rec', t: '巡检记录' })
  if (hasCap('alarm')) logTabs.push({ k: 'alarm', t: '警情记录' })
  if (session.hasPage('logs')) logTabs.push({ k: 'op', t: '操作日志' })
  logTabs.push({ k: 'cmd', t: '指令记录' })
  if (hasCap('log')) logTabs.push({ k: 'dlog', t: '设备日志' })

  return {
    nav: {
      t: '导航管理',
      d: isGpsMap.value
        ? '卫星定位设备使用 GPS 坐标，开启定位后即可录制路线'
        : '录包建图 → 开启导航定位 → 地图编辑与文件管理',
      tabs: navTabs,
    },
    task: {
      t: '任务管理',
      d: '录制循迹路线、配置任务组与任务点，并编排多任务组与定时任务',
      tabs: taskTabs,
    },
    log: {
      t: '日志管理',
      d: '巡检结果、告警处置、业务操作记录与设备指令/日志',
      tabs: logTabs,
    },
  }
})

const tab = ref('home')
const sub = ref('')
let next = ''
const go = (t: string, s?: string) => {
  if (t === tab.value) sub.value = s ?? ''
  else {
    next = s ?? ''
    tab.value = t
  }
}
watch(tab, () => {
  sub.value = next
  next = ''
})
const page = computed(() => PAGES.value[tab.value])
const cur = computed({
  get: () => (page.value?.tabs.some((x) => x.k === sub.value) ? sub.value : (page.value?.tabs[0]?.k ?? '')),
  set: (v) => {
    sub.value = v
  },
})

watch([curNumId, MENU], () => {
  if (!MENU.value.some((m) => m.key === tab.value)) tab.value = 'home'
  if (page.value && !page.value.tabs.some((x) => x.k === sub.value)) sub.value = ''
})

const stateOfDev = (d?: BizDeviceSummary | null) => {
  if (!d) return { t: '离线', c: '#8EA6BE' }
  if (d.status === 'maintenance') return { t: '维护中', c: '#FFC15C' }
  if (d.status === 'fault') return { t: '故障', c: '#FF7A7A' }
  if (d.status !== 'online') return { t: '离线', c: '#8EA6BE' }
  if (d.run || ['pending', 'running', 'paused'].includes(String(d.run_status ?? ''))) return { t: '任务中', c: '#26C6DA' }
  if (busyOf(String(d.id))) return { t: '执行中', c: '#26C6DA' }
  return { t: '在线', c: '#45E3A8' }
}

const estopCtl = computed(() => desc.value.controls.find((c) => c.key === 'estop'))
const tagOf = (d: BizDeviceSummary) => d.category_name || CAT_LABEL[d.category ?? ''] || '设备'

/** 设备切换：按设备类别分组 */
const robotOpts = computed(() => {
  const g = new Map<string, any[]>()
  for (const d of devices.value) {
    const c = tagOf(d)
    if (!g.has(c)) g.set(c, [])
    g.get(c)!.push({ value: d.id, label: `${d.code} · ${d.name}`, r: d })
  }
  return [...g.entries()].map(([label, options]) => ({ label, options }))
})

const estop = async () => {
  const c = estopCtl.value
  if (!c || !home.value || contextError.value) return
  try { await execute(curId.value, c) }
  catch (e) { message.error((e as Error).message) }
}
</script>

<template>
  <ModuleShell v-model:active="tab" title="机器人业务管理" en="Robot Business" :menu="MENU">
    <template #extra>
      <div v-if="curDevice && !isOnline" class="bv-offtip">
        <i />{{ curDevice.name }} {{ curDevice.status === 'maintenance' ? '维护中' : '离线' }} · 仅可查看数据，无法下发指令与任务
      </div>
      <div v-if="devices.length" class="bv-rb">
        <i :style="{ background: stateOfDev(curDevice).c }" />
        <a-select
          :value="curNumId || undefined"
          :bordered="false"
          :dropdown-match-select-width="320"
          :list-height="460"
          :virtual="false"
          :options="robotOpts"
          placeholder="选择设备"
          @change="(v: any) => selectRobot(Number(v))"
        >
          <template #option="{ r, label }">
            <span v-if="!r">{{ label }}</span>
            <div v-else class="bv-opt">
              <i :style="{ background: stateOfDev(r).c }" />
              <b class="mono">{{ r.code }}</b>
              <span>{{ r.name }}</span>
              <em>{{ tagOf(r) }}</em>
              <small>{{ stateOfDev(r).t }}</small>
            </div>
          </template>
        </a-select>
      </div>
      <a-button v-if="estopCtl && home && !contextError && !switching" type="primary" danger size="small" class="bv-stop" :disabled="!ctrlState(curId, estopCtl).enabled" @click="estop">急停</a-button>
    </template>

    <a-result v-if="contextError" status="warning" :title="contextError">
      <template #extra><a-button @click="selectRobot(curNumId)">重新加载设备</a-button></template>
    </a-result>
    <div v-else-if="bizReady && !devices.length"  class="pp-panel bv-empty">
      <a-empty description="暂无支持地图、导航或任务能力的业务设备，请先在「设备管理」中接入并配置设备" />
    </div>
    <div v-else>
      <a-spin :spinning="switching || bizLoading" tip="设备数据加载中...">
        <a-skeleton v-if="!home || switching || bizLoading" active />
        <template v-else-if="tab === 'home' && curDevice"><BizHome :key="curNumId" @go="go" /></template>
        <template v-else-if="page && curDevice">
          <a-tabs v-model:activeKey="cur" class="bv-tabs">
            <a-tab-pane v-for="x in page.tabs" :key="x.k" :tab="x.t" />
          </a-tabs>
          <BizNav v-if="tab === 'nav'" v-model:sub="cur" @go="go" />
          <BizRoutes v-else-if="tab === 'task' && (cur === 'route' || cur === 'pub')" v-model:sub="cur" @go="go" />
          <BizTasks v-else-if="tab === 'task'" :sub="cur" />
          <BizRecords v-else-if="cur === 'rec'" :key="curNumId" />
          <BizAlarms v-else-if="cur === 'alarm'" :key="curNumId" />
          <section v-else-if="cur === 'cmd'" class="pp-panel bv-pl"><CmdList :key="curId" :device-id="curId" /></section>
          <section v-else-if="cur === 'dlog'" class="pp-panel bv-pl"><LogList :key="curId" :device-id="curId" /></section>
          <BizLogs v-else :key="curNumId" />
        </template>
      </a-spin>
    </div>
    <TaskLaunch :key="curNumId" @go="go" />
    <!-- 模块内唯一地图实例：挂到当前激活的 MapSlot -->
    <div class="bv-park"><Teleport :to="activeSlot?.el ?? 'body'" :disabled="!activeSlot"><BizMap v-bind="activeSlot?.attrs ?? {}" /></Teleport></div>
  </ModuleShell>
</template>

<style scoped>
.bv-empty { padding: 80px 24px; text-align: center; }
.bv-offtip { display: flex; align-items: center; gap: 7px; height: 30px; padding: 0 12px; margin-right: 10px; font-size: 12.5px; color: var(--warn); background: rgba(255,183,77,.08); border: 1px solid rgba(255,183,77,.35); border-radius: 7px; white-space: nowrap; }
.bv-offtip i { width: 7px; height: 7px; border-radius: 50%; background: #FFC15C; box-shadow: 0 0 6px #FFC15C; }
.bv-pl { padding: 8px 16px 12px; }
.bv-park { display: none; }
.bv-rb { display: flex; align-items: center; height: 30px; padding-left: 10px; margin-right: 8px; background: rgba(46,211,230,.06); border: 1px solid var(--line-strong); border-radius: 7px; }
.bv-rb:hover { border-color: rgba(46,211,230,.6); }
.bv-rb > i { width: 7px; height: 7px; border-radius: 50%; }
.bv-rb :deep(.ant-select) { width: clamp(140px, 15vw, 210px); } .bv-rb :deep(.ant-select-selection-item) { font-weight: 500; color: var(--title); }
.bv-stop { margin-right: 10px; }
.bv-opt { display: flex; align-items: center; gap: 8px; } .bv-opt i { width: 7px; height: 7px; border-radius: 50%; } .bv-opt b { font-size: 12.5px; } .bv-opt span { flex: 1; } .bv-opt em { font-style: normal; font-size: 11px; color: var(--muted); } .bv-opt small { font-size: 11px; color: var(--faint); }
.bv-tabs :deep(.ant-tabs-nav) { margin-bottom: 14px; }
@media (max-width: 1250px) {
  .bv-rb :deep(.ant-select) { width: 148px; }
  .bv-offtip { margin-right: 2px; padding: 0 6px; }
}
</style>
