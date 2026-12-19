<script setup lang="ts">
/** 首页：左 视频/任务统计 · 中 地图/实时警情 · 右 状态/控制/任务下发（全部由 home 与 capabilities 驱动） */
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { message, Modal } from 'ant-design-vue'
import {
  AimOutlined,
  ExpandOutlined,
  CompressOutlined,
  ReloadOutlined,
  AudioOutlined,
  AudioMutedOutlined,
  BellOutlined,
} from '@ant-design/icons-vue'
import MapSlot from './MapSlot.vue'
import { channelMessage } from '@/api/video'
import WebRtcVideo from '@/components/viz/WebRtcVideo.vue'
import ControlPanel from '@/components/plugin/ControlPanel.vue'
import LogList from '@/components/plugin/LogList.vue'
import DeviceGlyph from '@/components/proto/DeviceGlyph.vue'
import { stateOf, busyOf, fmtField } from '@/plugins/runtime'
import type { TelemetryField } from '@/plugins/types'
import type { BizAlarmOut } from '@/api/biz'
import imgX2 from '@/assets/models/x2.webp'
import imgCar from '@/assets/models/knight.webp'
import imgX30 from '@/assets/models/x30.webp'
import imgGo2 from '@/assets/models/go2.webp'
import {
  alarmColor,
  bizCaps, canTask,
  CAT_LABEL,
  controlCurrentRun,
  curDevice,
  curId,
  curNumId,
  currentRun,
  desc,
  fmtShortTime,
  framePose,
  glyphOfCategory,
  hasCap,
  hasNav,
  home,
  isGpsMap,
  isOnline,
  locText,
  maps,
  navMapName,
  navMapObj,
  navPaused,
  navState,
  openLaunch,
  pointGroups,
  pointToFrame,
  routes,
  runBizOp,
  taskChains,
  taskTypes,
  worldPathToFrame,
  worldPose,
  zoneTypes,
} from './store'

const emit = defineEmits<{ go: [tab: string, sub?: string] }>()
const on = isOnline
const run = currentRun
const st = computed(() => stateOf(curId.value))
const busy = computed(() => busyOf(curId.value))

/* 任务统计与进度 */
const runPts = computed(() => run.value?.points ?? [])
const doneN = computed(() => {
  if (!run.value) return 0
  if (typeof run.value.point_done === 'number') return run.value.point_done
  return runPts.value.filter((p) => p.done).length
})
const totalN = computed(() => run.value?.point_total ?? runPts.value.length)
const abnormalN = computed(() => run.value?.abnormal_count ?? 0)
const curPointName = computed(() => {
  if (!run.value || !runPts.value.length) return '无'
  const nextPt = runPts.value.find((p) => !p.done) ?? runPts.value[runPts.value.length - 1]
  return nextPt?.name || '无'
})

const runRoutePts = computed(() => worldPathToFrame(run.value?.step?.route?.path))
const mapPts = computed(() => {
  let seenTodo = false
  return runPts.value.map((p) => {
    const pos = pointToFrame(p.pose, p.gps)
    let stKey: 'done' | 'cur' | 'todo' = 'todo'
    if (p.done) stKey = 'done'
    else if (!seenTodo) {
      seenTodo = true
      stKey = 'cur'
    }
    return { mx: pos.mx, my: pos.my, name: p.name, st: stKey }
  })
})

/* 地图模式 */
const mapMode = ref<'cloud' | 'grid' | 'sat'>('grid')
watch(
  [curNumId, isGpsMap],
  () => {
    mapMode.value = isGpsMap.value ? 'sat' : 'grid'
  },
  { immediate: true },
)

/* 实时警情 */
const alarms = computed<BizAlarmOut[]>(() => (home.value?.alarms ?? []).slice(0, 6))
const pic = ref<BizAlarmOut | null>(null)
const showAlarmPanel = computed(() => hasCap('alarm'))

/* 设备图片/图标 */
const cat = computed(() => curDevice.value?.category || desc.value.model.category || 'generic')
const glyph = computed(() => glyphOfCategory(cat.value))
const robotImg = computed(() => {
  const code = (curDevice.value?.model_code || '').toUpperCase()
  if (cat.value === 'ugv') return imgCar
  if (cat.value === 'quadruped') return code.includes('X30') ? imgX30 : imgGo2
  if (cat.value === 'humanoid') return imgX2
  return ''
})

const runText = computed(() => {
  if (!on.value) return curDevice.value?.status === 'maintenance' ? '维护中' : '离线'
  if (run.value) return run.value.status_name || (run.value.status === 'paused' ? '已暂停' : '任务中')
  if (busy.value) return `执行中 · ${busy.value.label}`
  if (st.value?.status === 'fault') return '故障'
  return '在线'
})
const runBadge = computed(() => {
  if (!on.value) return 'default'
  if (run.value || busy.value) return 'processing'
  if (st.value?.status === 'fault') return 'error'
  return 'success'
})

/* 遥测字段 */
const tele = computed(() => desc.value.telemetry.filter((f) => f.type !== 'pose2d' && f.type !== 'gps'))
const bigF = computed(() => {
  const pick: TelemetryField[] = []
  for (const r of ['speed', 'battery']) {
    const f = tele.value.find((x) => x.role === r)
    if (f) pick.push(f)
  }
  for (const f of tele.value) {
    if (pick.length >= 3) break
    if (!pick.includes(f) && f.display.includes('kpi')) pick.push(f)
  }
  for (const f of tele.value) {
    if (pick.length >= 3) break
    if (!pick.includes(f) && f.type === 'number') pick.push(f)
  }
  return pick.slice(0, 3)
})
const gridF = computed(() =>
  tele.value
    .filter((f) => !bigF.value.includes(f) && f.display.some((d) => d === 'detail' || d === 'card' || d === 'hud'))
    .slice(0, worldPose.value ? 2 : 5),
)
const cell = (f: TelemetryField) =>
  on.value && st.value ? fmtField(f, st.value.values[f.key]) : { text: '--', unit: f.unit, warn: false }

const SKIP = ['safety', 'navigation', 'task', 'teleop']
const ctlN = computed(() => desc.value.controls.filter((c) => c.kind !== 'joystick' && !SKIP.includes(c.group)).length)
const taskCtl = computed(() => desc.value.controls.filter((c) => c.group === 'navigation' || c.group === 'task'))
const skillTitle = computed(() => (desc.value.controls.some((c) => c.group === 'skill') ? '技能控制' : '机器人控制'))


const rtkOpen = ref(false)
const gps = computed(() => navState.value?.gps ?? null)

/* 快速导航与任务下发 */
const navMapId = ref<number | undefined>()
const rSel = ref<number | undefined>()
const pSel = ref<number | undefined>()
const mSel = ref<number | undefined>()

const gridMaps = computed(() => maps.value.filter((m) => m.has_grid !== false))
const navRoutes = computed(() => {
  if (!hasNav.value || !navMapObj.value) return routes.value
  const matched = routes.value.filter((r) => !r.map_id || r.map_id === navMapObj.value!.id)
  return matched.length ? matched : routes.value
})

watch(
  [curNumId, maps, routes, pointGroups, taskChains, navMapObj],
  () => {
    navMapId.value = navMapObj.value?.id ?? gridMaps.value[0]?.id ?? maps.value[0]?.id
    if (!routes.value.some((r) => r.id === rSel.value)) rSel.value = navRoutes.value[0]?.id
    if (!pointGroups.value.some((g) => g.id === pSel.value)) pSel.value = pointGroups.value[0]?.id
    if (!taskChains.value.some((c) => c.id === mSel.value)) mSel.value = taskChains.value[0]?.id
  },
  { immediate: true },
)

async function toggleNavQuick(modeLabel: string) {
  if (!on.value) return message.error('设备离线')
  if (hasNav.value) {
    if (run.value) return message.error('任务执行中，请先终止任务')
    Modal.confirm({
      title: '关闭定位',
      content: '确定要关闭当前导航定位吗？',
      okText: '确定',
      cancelText: '取消',
      onOk: () => runBizOp('nav.stop', {}, '已发送关闭定位指令'),
    })
    return
  }
  const params: Record<string, unknown> = {}
  if (!isGpsMap.value && navMapId.value) params.map_id = navMapId.value
  await runBizOp('nav.start', params, `已发送开启${modeLabel}指令`)
}

const cams = computed(() => (home.value?.video ?? []).map((v, i) => ({
  k: v.key || String(v.channel_id ?? i),
  t: v.label || v.name || '相机 ' + (i + 1),
  reason: channelMessage(v, curDevice.value?.plugin_id ?? desc.value.pluginId), url: v.whep_url, sub: v.whep_sub_url, codec: v.codec,
})))
const camBox: Record<string, HTMLDivElement | null> = {}
const camRef: Record<string, InstanceType<typeof WebRtcVideo> | null> = {}
const subStream = reactive<Record<string, boolean>>({})
const toggleSub = (k: string) => {
  subStream[k] = !subStream[k]
  message.success(`已切换到${subStream[k] ? '子码流' : '主码流'}`)
}
const fs = ref('')
const toggleFull = (k: string) => {
  if (document.fullscreenElement) document.exitFullscreen()
  else camBox[k]?.requestFullscreen?.()
}
const onFs = () => {
  const el = document.fullscreenElement
  fs.value = Object.keys(camBox).find((k) => camBox[k] === el) ?? ''
}
document.addEventListener('fullscreenchange', onFs)
onBeforeUnmount(() => document.removeEventListener('fullscreenchange', onFs))

const mapBox = ref<HTMLDivElement>()
const fullMap = () => {
  const el = mapBox.value
  if (!el) return
  document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen?.()
}
</script>

<template>
  <div class="hm">
    <div class="hm-col hm-work">
      <div class="pp-panel hm-map">
        <div class="pp-panel-h">
          <h3>{{ bizCaps.navigation ? '巡检地图' : '地图显示' }}</h3>
          <span class="muted sub">{{ isGpsMap ? 'GPS 坐标系' : navMapName || '未开启导航' }}</span>
          <span v-if="mapMode === 'grid'" class="hm-lg">
            <span v-for="z in zoneTypes" :key="z.value"><i :style="{ borderColor: z.c, background: z.c + '33' }" />{{ z.label }}</span>
          </span>
          <span class="r">
            <a-radio-group v-model:value="mapMode" size="small">
              <a-radio-button value="cloud">点云</a-radio-button>
              <a-radio-button value="grid">栅格</a-radio-button>
              <a-radio-button v-if="isGpsMap" value="sat">卫星</a-radio-button>
            </a-radio-group>
            <a-tooltip title="定位机器人"><a-button type="text" size="small" @click="emit('go', 'nav', 'loc')"><AimOutlined /></a-button></a-tooltip>
            <a-tooltip title="全屏"><a-button type="text" size="small" @click="fullMap"><ExpandOutlined /></a-button></a-tooltip>
          </span>
        </div>
        <div ref="mapBox" class="hm-box">
          <MapSlot
            v-if="on"
            :mode="mapMode" :map-data="navMapObj || maps.find(m => m.id === navMapId)"
            :zones="mapMode === 'grid'"
            :route-pts="runRoutePts"
            :pts="mapPts"
            :progress="run ? run.progress : 0"
            :robot="framePose"
            :robot-label="curDevice?.category_name || CAT_LABEL[cat] || '机器人'"
            :cloud-bar="false"
          />
          <div v-else class="hm-empty">设备离线</div>
        </div>
      </div>

      <div class="hm-records">
        <div class="pp-panel hm-grow hm-summary">
          <div class="pp-panel-h">
            <h3>任务统计</h3>
            <a-tag v-if="run" :color="run.status === 'paused' ? 'orange' : 'cyan'" class="r">{{ run.status_name || run.status }}</a-tag>

          </div>
          <div class="hm-task" :class="{ idle: !run }">
            <div class="nm" :title="run?.name || ''">{{ run ? (run.name || run.code) : busy ? `执行中 · ${busy.label}` : on ? '当前无执行任务' : '设备离线' }}</div>
            <div v-if="run" class="ring">
              <a-progress type="circle" :percent="run ? Math.round((run.progress ?? 0) * 100) : 0" :size="66" stroke-color="#26C6DA" :stroke-width="7" />
              <div class="kv">
                <span>开始时间</span><b class="mono">{{ run ? fmtShortTime(run.started_at || run.created_at) : '—' }}</b>
                <span>步 / 圈</span><b class="mono">{{ run ? `第 ${(run.step_index ?? 0) + 1}/${run.step_total ?? 1} 步 · 第 ${run.lap ?? 1} 圈` : '—' }}</b>
                <span>当前巡检点</span><b>{{ curPointName }}</b>
              </div>
            </div>
            <div class="st4">
              <div><b class="mono">{{ run ? doneN : (home?.today?.points ?? 0) }}</b><small>{{ run ? '已巡检' : '今日点数' }}</small></div>
              <div><b class="mono">{{ run ? Math.max(0, totalN - doneN) : (home?.today?.runs ?? 0) }}</b><small>{{ run ? '待巡检' : '今日轮次' }}</small></div>
              <div><b class="mono ok">{{ run ? Math.max(0, doneN - abnormalN) : Math.max(0, (home?.today?.points ?? 0) - (home?.today?.abnormal ?? 0)) }}</b><small>正常</small></div>
              <div><b class="mono bad">{{ run ? abnormalN : (home?.today?.abnormal ?? 0) }}</b><small>异常</small></div>
            </div>
            <div v-if="run" class="ops">
              <a-button size="small" :disabled="!run || (run.status !== 'running' && run.status !== 'paused')" @click="controlCurrentRun(run?.status === 'paused' ? 'resume' : 'pause')">
                {{ run?.status === 'paused' ? '恢复' : '暂停' }}
              </a-button>
              <a-button size="small" danger :disabled="!run" @click="controlCurrentRun('stop')">终止任务</a-button>
            </div>
          </div>
        </div>
        <div class="pp-panel hm-alarm">
          <template v-if="showAlarmPanel">
            <div class="pp-panel-h">
              <h3>实时警情</h3>
              <span class="muted sub">{{ home?.alarm_pending ? `（待处理 ${home.alarm_pending}）` : '' }}</span>
              <a class="r more" @click="emit('go', 'log', 'alarm')">全部警情</a>
            </div>
            <a-table
              size="small"
              :pagination="false"
              :data-source="alarms"
              row-key="id"
              :columns="[
                { title: '报警时间', key: 'time', width: 120 },
                { title: '警情类型', key: 'type', width: 108 },
                { title: '内容', dataIndex: 'content', ellipsis: true },
                { title: '来源', key: 'src', width: 72 },
                { title: '状态', key: 'state', width: 84 },
                { title: '详情', key: 'pic', width: 56 },
              ]"
            >
              <template #bodyCell="{ column, record }">
                <template v-if="column.key === 'time'"><span class="mono">{{ fmtShortTime(record.created_at) }}</span></template>
                <template v-else-if="column.key === 'type'"><span class="hm-type"><i :style="{ background: alarmColor(record.type) }" />{{ record.type }}</span></template>
                <template v-else-if="column.key === 'src'">{{ record.sensor || record.origin || '—' }}</template>
                <template v-else-if="column.key === 'state'">
                  <a-badge :status="record.status === 'pending' ? 'error' : record.status === 'confirmed' ? 'success' : 'default'" :text="record.status_name || record.status" />
                </template>
                <template v-else-if="column.key === 'pic'"><a @click="pic = record">查看</a></template>
              </template>
              <template #emptyText><div class="hm-none"><BellOutlined /><span>暂无警情</span></div></template>
            </a-table>
          </template>
          <template v-else>
            <div class="pp-panel-h"><h3>设备日志</h3></div>
            <div class="hm-cmds"><LogList :device-id="curId" :limit="40" :filter="false" /></div>
          </template>
        </div>
      </div>
    </div>
    <div class="hm-col hm-right">
      <div v-if="cams.length" class="pp-panel hm-cam">
        <div class="pp-panel-h"><h3>实时视频</h3></div>
        <div v-if="cams.every(c => c.reason)" class="hm-no-video">无视频流</div>
        <div v-else class="hm-vlist">
          <div v-for="c in cams" :key="c.k" :ref="(el) => (camBox[c.k] = el as HTMLDivElement)" class="hm-box hm-vbox">
            <WebRtcVideo v-if="!c.reason && c.url" :ref="(el) => (camRef[c.k] = el as any)" :url="subStream[c.k] && c.sub || c.url" :label="c.t" fit="contain" />
            <div v-else class="hm-empty">
              {{ c.t }} · {{ c.reason }}
            </div>
            <div v-if="!c.reason" class="hm-vact">
              <a-tooltip v-if="c.sub" :title="`切换到${subStream[c.k] ? '主码流' : '子码流'}`">
                <button type="button" class="tx" :disabled="!on || !c.url" @click="toggleSub(c.k)">{{ subStream[c.k] ? '子' : '主' }}</button>
              </a-tooltip>
              <a-tooltip title="手动重连">
                <button type="button" :disabled="!on || !c.url" @click="camRef[c.k]?.reconnect()"><ReloadOutlined /></button>
              </a-tooltip>
              <a-tooltip :title="fs === c.k ? '退出全屏' : '全屏'">
                <button type="button" @click="toggleFull(c.k)"><CompressOutlined v-if="fs === c.k" /><ExpandOutlined v-else /></button>
              </a-tooltip>
            </div>
          </div>
        </div>
      </div>

      <div class="pp-panel hm-st">
        <div class="pp-panel-h">
          <h3>{{ curDevice?.category_name || CAT_LABEL[cat] || '设备' }}状态</h3>
          <a-badge :status="runBadge" :text="runText" style="margin-left:8px" />
        </div>
        <div class="hm-hero">
          <img v-if="robotImg" :src="robotImg" alt="" />
          <span v-else class="hm-gl"><DeviceGlyph :type="glyph.glyph" :size="44" :color="glyph.c" /></span>
          <div>
            <b>{{ curDevice?.name || '—' }}</b>
            <small class="mono">{{ curDevice?.code }} · {{ curDevice?.model_name || desc.model.name }}</small>
            <small>{{ curDevice?.scene_name || curDevice?.area || '未分配场景' }}</small>
          </div>
        </div>
        <div v-if="bigF.length" class="hm-big">
          <div v-for="f in bigF" :key="f.key">
            <small>{{ f.label }}</small>
            <b class="mono" :class="{ low: cell(f).warn }">{{ cell(f).text }}<em>{{ cell(f).unit }}</em></b>
          </div>
        </div>
        <div class="hm-grid">
          <template v-if="worldPose">
            <div><small>X坐标</small><b class="mono">{{ worldPose.x.toFixed(2) }}</b></div>
            <div><small>Y坐标</small><b class="mono">{{ worldPose.y.toFixed(2) }}</b></div>
            <div><small>角度</small><b class="mono">{{ Math.round(worldPose.yaw) }}°</b></div>
          </template>
          <a-popover v-if="gps" v-model:open="rtkOpen" trigger="click" placement="left">
            <template #content>
              <div class="hm-rtk">
                <span>经度</span><b class="mono">{{ gps.lng.toFixed(6) }}°</b>
                <span>纬度</span><b class="mono">{{ gps.lat.toFixed(6) }}°</b>
                <span>海拔</span><b class="mono">{{ gps.alt ?? '—' }} m</b>
              </div>
            </template>
            <div class="lk"><small>GPS</small><b :class="navState?.localized ? 'ok' : 'warn'">{{ navState?.localized ? '已定位' : '定位中' }}</b></div>
          </a-popover>
          <div v-for="f in gridF" :key="f.key" :title="f.label">
            <small>{{ f.label }}</small>
            <b class="mono" :class="{ warn: cell(f).warn }">{{ cell(f).text }}{{ cell(f).unit && cell(f).text !== '--' ? cell(f).unit : '' }}</b>
          </div>
        </div>
      </div>

      <!-- 技能 / 控制：由型号 descriptor.controls 渲染 -->
      <div v-if="ctlN" class="pp-panel hm-skill hm-grow">
        <div class="pp-panel-h">
          <h3>{{ skillTitle }}</h3>
          <span class="muted sub">{{ ctlN }} 项</span>
        </div>
        <div class="hm-cp">
          <ControlPanel :key="curId" :device-id="curId" :desc="desc" scope="biz" variant="panel" :cols="2" rich-btn :exclude="['safety', 'navigation', 'task']" />
        </div>
      </div>

      <div v-if="!bizCaps.task && taskCtl.length" class="pp-panel hm-send-p">
        <div class="pp-panel-h"><h3>任务下发</h3><span class="muted sub">{{ taskCtl.map((c) => c.label).join(' / ') }}</span></div>
        <div class="hm-cp">
          <ControlPanel :key="curId" :device-id="curId" :desc="desc" scope="biz" variant="compact" :cols="2" :headers="false" :groups="['navigation', 'task']" />
        </div>
      </div>

      <div v-if="bizCaps.navigation || bizCaps.task" class="pp-panel hm-send-p">
        <div class="pp-panel-h"><h3>任务下发</h3><span class="muted sub">{{ locText }}</span></div>
        <div class="hm-send">
          <div v-if="bizCaps.navigation" class="ln loc">
            <a-select
              v-model:value="navMapId"
              size="small"
              :disabled="hasNav || isGpsMap"
              :placeholder="isGpsMap ? '卫星定位无需地图' : maps.length ? '选择地图' : '暂无地图'"
              :options="maps.map((m) => ({ value: m.id, label: m.name }))"
            />
            <span class="tg">
              <button type="button" :class="{ on: hasNav }" :disabled="!canTask || (!isGpsMap && !hasNav && !navMapId)" @click="toggleNavQuick(isGpsMap ? '卫星定位' : '激光导航')">
                {{ hasNav ? '关闭定位' : '开启定位' }}
              </button>
              <button v-if="hasNav" type="button" :class="{ on: navPaused }" :disabled="!canTask" @click="runBizOp(navPaused ? 'nav.resume' : 'nav.pause', {}, navPaused ? '已恢复导航' : '已暂停导航')">
                {{ navPaused ? '恢复' : '暂停' }}
              </button>
            </span>
          </div>
          <div v-if="bizCaps.task && taskTypes.includes('track')" class="ln">
            <label>循迹任务</label>
            <a-select v-model:value="rSel" size="small" placeholder="选择路线" :options="navRoutes.map((r) => ({ value: r.id, label: r.name }))" />
            <a-button size="small" type="primary" :disabled="!canTask || !!run" @click="openLaunch('track', { routeId: rSel })">下发</a-button>
          </div>
          <div v-if="bizCaps.task && taskTypes.includes('point')" class="ln">
            <label>发布点任务</label>
            <a-select v-model:value="pSel" size="small" placeholder="选择任务组" :options="pointGroups.map((g) => ({ value: g.id, label: g.name }))" />
            <a-button size="small" type="primary" :disabled="!canTask || !!run" @click="openLaunch('point', { groupId: pSel })">下发</a-button>
          </div>
          <div v-if="bizCaps.task" class="ln">
            <label>多任务组</label>
            <a-select v-model:value="mSel" size="small" placeholder="选择多任务组" :options="taskChains.map((c) => ({ value: c.id, label: c.name }))" />
            <a-button size="small" type="primary" :disabled="!canTask || !!run" @click="openLaunch('chain', { chainId: mSel })">下发</a-button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <a-modal :open="!!pic" :title="pic ? `${pic.type} · ${fmtShortTime(pic.created_at)}` : ''" :footer="null" :width="600" @cancel="pic = null">
    <template v-if="pic">
      <a-descriptions :column="2" size="small" bordered style="margin-top:8px">
        <a-descriptions-item label="警情编号">{{ pic.code || pic.id }}</a-descriptions-item>
        <a-descriptions-item label="状态">{{ pic.status_name || pic.status }}</a-descriptions-item>
        <a-descriptions-item label="类型">{{ pic.type }}</a-descriptions-item>
        <a-descriptions-item label="来源">{{ pic.sensor || pic.origin || '—' }}</a-descriptions-item>
        <a-descriptions-item label="所属任务" :span="2">{{ pic.task_name || '—' }}</a-descriptions-item>
        <a-descriptions-item label="内容" :span="2">{{ pic.content }}</a-descriptions-item>
      </a-descriptions>
    </template>
  </a-modal>
</template>

<style scoped>
.hm { display: grid; grid-template-columns: minmax(0, 1fr) clamp(350px, 27vw, 450px); gap: 14px; height: calc(var(--workspace-h) - var(--off, 0px)); min-height: 580px; }
.hm-col { display: flex; flex-direction: column; gap: 14px; min-width: 0; min-height: 0; }
.hm-col .r { margin-left: auto; display: flex; align-items: center; gap: 4px; }
.hm-col .sub { margin-left: 8px; font-size: 12px; }
.hm-grow { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.hm-no-video { display: grid; place-items: center; min-height: 120px; margin: 10px; background: var(--surface-2); border-radius: 7px; color: var(--muted); font-size: 13px; }
.hm-cam { flex: none; display: flex; flex-direction: column; } .hm-vlist { max-height: clamp(215px, 31vh, 360px); overflow: auto; display: flex; flex-direction: column; gap: 8px; padding: 10px; }
.hm-cam .hm-box { aspect-ratio: 16 / 9; flex: none; margin: 0; }
.hm-cam .hm-box:fullscreen { aspect-ratio: auto; }
.hm-vact { position: absolute; right: 8px; bottom: 8px; z-index: 2; display: flex; gap: 4px; opacity: 0; transition: opacity .18s; }
.hm-vbox:hover .hm-vact, .hm-vbox:fullscreen .hm-vact { opacity: 1; }
.hm-vact button { width: 26px; height: 26px; display: grid; place-items: center; padding: 0; font: inherit; font-size: 13px; color: #E6F7FB; cursor: pointer; background: rgba(8,18,32,.62); border: 1px solid rgba(46,211,230,.28); border-radius: 7px; }
.hm-vact button.tx { font-size: 12px; font-weight: 600; }
.hm-vact button:hover:not(:disabled) { color: var(--title); border-color: var(--cyan); background: rgba(8,18,32,.85); } .hm-vact button:disabled { cursor: not-allowed; opacity: .45; }
.hm-box { position: relative; flex: 1; min-height: 0; margin: 10px; overflow: hidden; border: 1px solid rgba(46,211,230,.16); border-radius: 7px; background: #0C1728; --text: #e7f4ff; --muted: #b6cadc; --faint: #94acc2; --cyan: #2ed3e6; }
.hm-empty { position: absolute; inset: 0; display: grid; place-items: center; color: var(--faint); font-size: 13px; padding: 12px; text-align: center; }
.hm-task { flex: 1; display: flex; flex-direction: column; gap: 8px; padding: 8px 14px 10px; }
.hm-task .nm { font-size: 13.5px; font-weight: 500; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.hm-task .ring { display: flex; align-items: center; gap: 14px; } .hm-task .ring :deep(.ant-progress-text) { color: var(--title); font-size: 17px; }
.hm-task .kv { flex: 1; min-width: 0; display: grid; grid-template-columns: auto 1fr; gap: 6px 8px; font-size: 12px; } .hm-task .kv span { color: var(--muted); } .hm-task .kv b { font-weight: 500; text-align: right; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.hm-task .st4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; text-align: center; } .hm-task .st4 > div { padding: 3px 0; background: rgba(46,211,230,.05); border-radius: 7px; }
.hm-task .st4 b { display: block; font-size: 16px; color: var(--title); } .hm-task .st4 b.ok { color: var(--ok); } .hm-task .st4 b.bad { color: var(--crit); } .hm-task .st4 small { font-size: 11px; color: var(--muted); }
.hm-task .ops { display: flex; gap: 8px; margin-top: auto; } .hm-task .ops > * { flex: 1; }
.hm-task.idle .nm { color: var(--faint); font-weight: 400; } .hm-task.idle .kv b { color: var(--faint); }
.hm-map { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.hm-lg { display: flex; gap: 10px; margin-left: 12px; font-size: 11.5px; color: var(--muted); } .hm-lg i { display: inline-block; width: 9px; height: 9px; margin-right: 4px; border: 1px solid; vertical-align: -1px; }
.hm-alarm { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.hm-alarm :deep(.ant-table-wrapper) { flex: 1; min-height: 0; padding: 0 10px 8px; }
.hm-alarm .more { font-size: 12px; }
.hm-alarm :deep(.ant-table), .hm-alarm :deep(.ant-table-container), .hm-alarm :deep(.ant-spin-nested-loading), .hm-alarm :deep(.ant-spin-container) { height: 100%; }
.hm-alarm :deep(.ant-table-container) { display: flex; flex-direction: column; } .hm-alarm :deep(.ant-table-tbody > tr > td) { padding-top: 0; padding-bottom: 0; height: 38px; } .hm-alarm :deep(.ant-table-thead > tr > th) { padding-top: 8px; padding-bottom: 8px; }
.hm-alarm :deep(.ant-table-placeholder td) { border-bottom: 0 !important; background: transparent !important; }
.hm-alarm :deep(.ant-table-placeholder:hover td) { background: transparent !important; }
.hm-none { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; min-height: 110px; color: var(--faint); font-size: 12.5px; } .hm-none .anticon { font-size: 22px; opacity: .55; }
.hm-type { display: inline-flex; align-items: center; gap: 6px; } .hm-type i { width: 6px; height: 6px; border-radius: 50%; }
.hm-right { overflow-y: auto; overscroll-behavior: contain; } .hm-right > .pp-panel { flex: none; } .hm-right > .hm-skill { flex: 1 0 auto; min-height: 120px; display: flex; flex-direction: column; } .hm-skill .hm-cp { flex: 1; min-height: 0; overflow: auto; }
.hm-hero { display: flex; align-items: center; gap: 12px; flex: none; height: 64px; padding: 8px 14px 0; }
.hm-hero img { height: 100%; max-height: 60px; max-width: 52%; object-fit: contain; filter: drop-shadow(0 6px 12px rgba(0,0,0,.45)); }
.hm-hero div { display: flex; flex-direction: column; gap: 4px; min-width: 0; } .hm-hero b { font-size: 15px; color: var(--title); } .hm-hero small { font-size: 11.5px; color: var(--muted); }
.hm-send-p { flex: none; }
.hm-big { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; padding: 10px 14px 2px; }
.hm-big > div { padding: 7px 10px; background: rgba(46,211,230,.05); border: 1px solid rgba(46,211,230,.12); border-radius: 7px; }
.hm-big small { display: block; font-size: 11.5px; color: var(--muted); } .hm-big b { font-size: 16px; font-weight: 600; color: var(--title); } .hm-big b.low { color: var(--crit); } .hm-big em { font-style: normal; font-size: 11px; color: var(--muted); margin-left: 3px; }
.hm-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 4px; padding: 8px 12px 12px; } .hm-grid:empty { display: none; }
.hm-grid > div { min-width: 0; padding: 5px 1px; text-align: center; background: rgba(46,211,230,.04); border-radius: 7px; }
.hm-grid small { display: block; font-size: 11px; color: var(--muted); } .hm-grid b { display: block; font-size: 12px; font-weight: 500; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.hm-grid b.ok { color: var(--ok); } .hm-grid b.warn { color: var(--warn); } .hm-grid .lk { cursor: pointer; border: 1px dashed rgba(77,232,176,.35); }
.hm-rtk { display: grid; grid-template-columns: auto auto; gap: 6px 16px; font-size: 12.5px; } .hm-rtk span { color: var(--muted); } .hm-rtk b { font-weight: 500; text-align: right; }
.hm-mic { color: var(--ok) !important; }
.hm-send { display: flex; flex-direction: column; gap: 10px; padding: 12px 14px 14px; }
.hm-send .ln { display: grid; grid-template-columns: 68px minmax(0, 1fr) auto; align-items: center; gap: 8px; font-size: 12.5px; }
.hm-send .ln.loc { grid-template-columns: minmax(0, 1fr) auto; padding-bottom: 10px; border-bottom: 1px dashed var(--line); }
.hm-send .tg { display: flex; } .hm-send .tg button { height: 24px; padding: 0 10px; font: inherit; font-size: 12px; color: var(--muted); cursor: pointer; background: rgba(46,211,230,.05); border: 1px solid var(--line-strong); margin-left: -1px; }
.hm-send .tg button:first-child { border-radius: 7px 0 0 7px; } .hm-send .tg button:last-child { border-radius: 0 7px 7px 0; }
.hm-send .tg button:only-child { border-radius: 7px; }
.hm-send .tg button.on { color: var(--on-accent); font-weight: 600; background: var(--accent-solid); border-color: var(--cyan); } .hm-send .tg button:disabled { cursor: not-allowed; opacity: .4; }
.hm-send label { color: var(--muted); }
.hm-gl { width: 56px; height: 56px; display: grid; place-items: center; border-radius: 12px; background: rgba(46,211,230,.06); border: 1px solid var(--line); }
.hm-cmds { flex: 1; min-height: 0; overflow: auto; padding: 4px 12px 10px; }
.hm-skill { flex: none; } .hm-cp { padding: 8px 12px 12px; overflow: auto; } .hm-grow > .hm-cp { flex: 1; min-height: 0; }
.hm-skill .hm-cp :deep(.cp-items) { gap: 8px; }
.hm-skill .hm-cp :deep(.cp-tg), .hm-skill .hm-cp :deep(.cp-row) { font-size: 13px; }
.hm-alarm .hm-cmds { flex: 1; min-height: 0; overflow: auto; }
.hm-records { display: grid; grid-template-columns: minmax(270px, 2fr) minmax(0, 3fr); gap: 14px; flex: none; height: clamp(210px, 29vh, 300px); }
.hm-records:has(.ops) { height: clamp(264px, 32vh, 310px); }
.hm-summary { overflow-y: auto; }
.hm-summary .pp-panel-h { flex-shrink: 0; }
.hm-summary .idle { justify-content: center; gap: 14px; text-align: center; }
.hm-task .st4 > div, .hm-grid > div { background: var(--surface-2); }
.hm-lg { flex-wrap: wrap; margin-left: 0; }
.hm-lg > span { white-space: nowrap; }
@media (max-width: 1220px) {
  .hm { grid-template-columns: minmax(0, 1fr) 330px; gap: 10px; }
  .hm-col { gap: 10px; }
  .hm-records { grid-template-columns: minmax(0,1fr); height: auto; gap: 10px; }
  .hm-records:has(.ops) { height: auto; }
  .hm-work { overflow-y: auto; }
  .hm-map { min-height: 340px; }
  .hm-alarm { min-height: 180px; max-height: 250px; }
  .hm-summary .idle { flex-direction: row; align-items: center; }
  .hm-summary .idle .st4 { flex: 1; }
}
@media (max-width: 960px) {
  .hm { grid-template-columns: minmax(0,1fr); height: auto; }
  .hm-work, .hm-right { overflow: visible; }
  .hm-summary .idle { flex-direction: column; }
  .hm-summary .idle .st4 { width: 100%; }
}
</style>
