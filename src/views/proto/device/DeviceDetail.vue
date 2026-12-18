<script setup lang="ts">
/** 设备详情：按后端型号描述与实时状态动态渲染，支持历史曲线、维护切换与 WS 实时推送 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Modal, message } from 'ant-design-vue'
import { ArrowLeftOutlined, ControlOutlined, EditOutlined, MoreOutlined, VideoCameraOutlined, ExpandOutlined, ReloadOutlined, ThunderboltOutlined, DashboardOutlined, EnvironmentOutlined, FieldTimeOutlined, LineChartOutlined } from '@ant-design/icons-vue'
import DeviceGlyph from '@/components/proto/DeviceGlyph.vue'
import LineChart from '@/components/proto/LineChart.vue'
import WebRtcVideo from '@/components/viz/WebRtcVideo.vue'
import { useDeviceVideo } from '@/composables/deviceVideo'
import { useSession } from '@/stores/session'
import CapTags from '@/components/plugin/CapTags.vue'
import type { TelemetryField } from '@/plugins/types'
import ControlPanel from '@/components/plugin/ControlPanel.vue'
import ChessBoard from '@/components/plugin/ChessBoard.vue'
import CmdList from '@/components/plugin/CmdList.vue'
import LogList from '@/components/plugin/LogList.vue'
import { devicesApi } from '@/api/devices'
import { STATUS_META, TYPE_META, canTeleop, isOnline, type Device } from '@/models/device'
import { fmtField, runtimeDescriptorOf, runtimePluginOf, watchDeviceWs } from '@/plugins/runtime'
import { GROUP_META } from '@/plugins/types'
import { fleet, handleErr, loadDeviceDetailBundle, modelOf, removeDevice, restoreDeviceItem, rtOf, setDeviceMaintenance } from './store'

const props = defineProps<{ id: string }>()
const emit = defineEmits<{ back: []; teleop: [Device]; edit: [Device] }>()

const loading = ref(false)
let unsubWs: (() => void) | null = null

const d = computed(() => fleet.devices.find((x) => x.id === props.id))
const m = computed(() => (d.value ? modelOf(d.value) : undefined))
const on = computed(() => !!d.value && isOnline(d.value))
const session = useSession()
const loadError = ref('')
const video = ref<InstanceType<typeof WebRtcVideo>>()
let generation = 0

const desc = computed(() => runtimeDescriptorOf(d.value?.id || d.value?.modelCode || d.value?.modelId))
const plugin = computed(() => runtimePluginOf(desc.value.pluginId || d.value?.pluginId))
const rt = computed(() => (d.value ? rtOf(d.value) : undefined))
const has = (c: string) => desc.value.capabilities.includes(c as never)
const { cams, selected, cam, sub, loading: videoLoading, error: videoError } = useDeviceVideo(computed(() => props.id), desc)
const showCam = computed(() => has('video') || !!cams.value.length || !!desc.value.video?.length)
const chess = computed(() => has('custom:chess'))
const noStream = computed(() => showCam.value && !cams.value.some(c => !c.reason))
const hasVisual = computed(() => showCam.value || chess.value)
const canEdit = computed(() => session.can('robots:operate'))
const showStick = computed(() => session.can('robots:control') && desc.value.controls.some(c => c.kind === 'joystick'))
const safety = computed(() => desc.value.controls.some(c => c.group === 'safety'))
const hasControls = computed(() => desc.value.controls.some(c =>
  c.kind !== 'joystick' && !['teleop', 'navigation', 'task', 'safety'].includes(c.group)))
const tab = ref('telemetry')
const group = ref('')
const fields = computed(() => desc.value.telemetry)
const groups = computed(() => [...new Set(fields.value.map(f => f.group).filter(Boolean))])
const visibleFields = computed(() => fields.value.filter(f => !group.value || f.group === group.value))
const indicators = computed(() => {
  const list = fields.value.filter(f => !['pose2d', 'pose3d', 'gps', 'list'].includes(f.type))
  const roles = ['battery', 'speed', 'odometer', 'temperature']
  return [...new Set([
    ...roles.slice(0, 2).flatMap(role => list.filter(f => f.role === role)),
    ...list.filter(f => f.display.includes('kpi')),
    ...list.filter(f => roles.includes(f.role || '')), ...list,
  ])].slice(0, 4)
})
const icons: Record<string, unknown> = {
  battery: ThunderboltOutlined, speed: DashboardOutlined, odometer: EnvironmentOutlined, uptime: FieldTimeOutlined,
}
const cell = (f: TelemetryField) => fmtField(f, on.value ? rt.value?.values[f.key] : undefined)
const lastUpdate = computed(() => rt.value?.ts ? new Date(rt.value.ts).toLocaleTimeString('zh-CN', { hour12: false }) : '')
const stateLabels: Record<string, string> = { idle: '空闲', running: '运行中', charging: '充电中', fault: '故障' }
const liveView = computed(() => selected.value && !selected.value.reason
  ? (sub.value && selected.value.whep_sub_url || selected.value.whep_url) : null)

/* ── 历史遥测曲线 ── */
const chartFields = computed(() =>
  desc.value.telemetry.filter((f) => f.display.includes('chart') && ['number', 'percent'].includes(f.type)),
)
const chartKey = ref('')
const chartHours = ref(1)
const chartLoading = ref(false)
const chartPts = ref<[number, number][]>([])

async function loadTelemetryHistory() {
  if (!d.value?.numId || !chartKey.value) return
  chartLoading.value = true
  try {
    const start = new Date(Date.now() - chartHours.value * 3600 * 1000).toISOString()
    const res = await devicesApi.telemetryHistory(d.value.numId, { key: chartKey.value, start })
    chartPts.value = res.points ?? []
  } catch (e) {
    handleErr(e, '加载历史曲线失败')
  } finally {
    chartLoading.value = false
  }
}

watch(chartFields, (fields) => {
  if (fields.length && !fields.some((f) => f.key === chartKey.value)) {
    const preferred = fields.find((f) => f.display.includes('chart')) ?? fields[0]
    chartKey.value = preferred.key
  }
}, { immediate: true })

watch([() => tab.value, () => chartKey.value, () => chartHours.value], ([t]) => {
  if (t === 'chart') loadTelemetryHistory()
})

const activeChartField = computed(() => chartFields.value.find((f) => f.key === chartKey.value))
const chartSeriesData = computed(() => chartPts.value.map((p) => Number(p[1])))
const chartLabels = computed(() => {
  const n = chartPts.value.length
  if (!n) return []
  const step = Math.max(1, Math.floor(n / 6))
  return chartPts.value.map((p, i) => {
    if (i !== 0 && i !== n - 1 && i % step !== 0) return ''
    const dt = new Date(p[0])
    return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`
  })
})

async function initDetail() {
  cam.value = 0
  const current = ++generation
  loadError.value = ''
  group.value = ''
  tab.value = 'telemetry'
  unsubWs?.()
  unsubWs = null
  const numId = Number(props.id) || d.value?.numId
  if (!numId) return
  loading.value = true
  try {
    const { detail } = await loadDeviceDetailBundle(numId)
    if (generation !== current) return
    unsubWs = watchDeviceWs(detail.id)
  } catch (e) {
    if (current === generation) loadError.value = (e as Error).message || '加载设备详情失败'
  } finally {
    if (generation === current) loading.value = false
  }
}

watch(() => props.id, () => { initDetail() }, { immediate: true })
onBeforeUnmount(() => {
  generation++
  unsubWs?.()
  unsubWs = null
})

const KIND_LABEL: Record<string, string> = { form: '参数表单', button: '按钮', toggle: '开关', select: '选择', slider: '滑块', joystick: '摇杆' }
const TYPE_LABEL: Record<string, string> = { number: '数值', percent: '百分比', string: '文本', boolean: '布尔', enum: '枚举', duration: '时长', pose2d: '位姿', pose3d: '三维位姿', list: '列表', gps: 'GPS' }
const P_STATUS: Record<string, { t: string; b: 'success' | 'default' | 'error' }> = { running: { t: '运行中', b: 'success' }, stopped: { t: '离线', b: 'default' }, error: { t: '异常', b: 'error' } }

const maintOpen = ref(false)
const maintReason = ref('')
const maintBusy = ref(false)

async function submitMaint() {
  if (!d.value?.numId) return
  maintBusy.value = true
  try {
    await setDeviceMaintenance(d.value.numId, maintReason.value.trim() || undefined)
    message.success('设备已转入维护')
    maintOpen.value = false
    initDetail()
  } catch (e) {
    handleErr(e, '操作失败')
  } finally {
    maintBusy.value = false
  }
}

async function doRestore() {
  if (!d.value?.numId) return
  try {
    await restoreDeviceItem(d.value.numId)
    message.success('已恢复上线')
    initDetail()
  } catch (e) {
    handleErr(e, '恢复上线失败')
  }
}

function del() {
  const x = d.value!
  Modal.confirm({
    title: `删除设备「${x.name}」？`,
    content: '删除后不可恢复。',
    okText: '删除',
    okType: 'danger',
    cancelText: '取消',
    onOk: async () => {
      try {
        await removeDevice(x.id)
        message.success('已删除')
        emit('back')
      } catch (e) {
        handleErr(e, '删除失败')
      }
    },
  })
}
</script>

<template>
  <a-spin :spinning="loading && !d">
    <div v-if="d" class="dd">
      <div class="dd-head">
        <a-button type="text" class="dd-back" aria-label="返回设备列表" @click="emit('back')"><ArrowLeftOutlined /></a-button>
        <span class="dd-ic"><DeviceGlyph :type="d.type" :size="32" :color="TYPE_META[d.type]?.color ?? '#2ED3E6'" /></span>
        <div class="dd-t">
          <div class="dd-title">
            <b>{{ d.name }}</b>
            <a-badge :status="STATUS_META[d.status]?.badge ?? 'default'" :text="STATUS_META[d.status]?.label ?? d.status" />
            <span class="dd-code mono">{{ d.code }}</span>
          </div>
          <small class="muted">{{ m?.name || d.modelName || d.type }} <i>·</i> {{ d.area }}
            <template v-if="plugin"><i>·</i><span :class="{ unavailable: plugin.status !== 'running' }" :title="plugin.name">{{ plugin.status === 'running' ? '插件在线' : '插件离线' }}</span></template>
          </small>
        </div>
        <div class="dd-op">
          <a-button v-if="showStick" type="primary" :disabled="!canTeleop(d) || loading || !!loadError" @click="emit('teleop', d)"><ControlOutlined />遥操作</a-button>
          <a-button v-if="canEdit" @click="emit('edit', d)"><EditOutlined />编辑</a-button>
          <a-dropdown v-if="canEdit" :trigger="['click']"><a-button aria-label="更多操作"><MoreOutlined /></a-button>
            <template #overlay>
              <a-menu>
                <a-menu-item v-if="d.status !== 'maintenance'" key="maint" @click="maintReason = ''; maintOpen = true">转入维护</a-menu-item>
                <a-menu-item v-else key="restore" @click="doRestore">恢复上线</a-menu-item>
                <a-menu-item key="del" danger @click="del">删除设备</a-menu-item>
              </a-menu>
            </template>
          </a-dropdown>
        </div>
      </div>

      <a-alert v-if="loadError" type="error" :message="loadError" show-icon>
        <template #action><a-button size="small" @click="initDetail">重试</a-button></template>
      </a-alert>
      <a-skeleton v-else-if="loading" active :paragraph="{ rows: 8 }" />
      <template v-else>
        <a-alert v-for="fault in rt?.faults" :key="fault.code" class="dd-fault" type="warning" show-icon :message="fault.message" />
        <div class="dd-grid" :class="{ solo: !hasVisual, vacant: noStream && hasControls }">
          <section v-if="showCam" class="pp-panel dd-media">
            <div class="pp-panel-h">
              <h3>实时画面</h3>
              <div class="r">
                <a-select v-if="cams.length" v-model:value="cam" size="small" class="dd-select"
                  :options="cams.map((c,i) => ({ value: i, label: c.label }))" />
                <a-button v-if="liveView && selected?.whep_sub_url" size="small" @click="sub = !sub">{{ sub ? '子码流' : '主码流' }}</a-button>
                <a-button type="text" size="small" v-if="liveView" title="重新连接" @click="video?.reconnect()"><ReloadOutlined /></a-button>
                <a-button type="text" size="small" v-if="liveView" title="全屏" @click="video?.full()"><ExpandOutlined /></a-button>
              </div>
            </div>
            <div class="dd-cam">
              <WebRtcVideo v-if="liveView" ref="video" :hud="false" :url="liveView" :label="selected.label" fit="contain" />
              <div v-else class="dd-empty" :title="videoError"><VideoCameraOutlined />{{ videoLoading ? '正在获取通道' : '无视频流' }}</div>
              <small v-if="liveView && selected?.codec === 'H265'" class="dd-codec">H.265 · 当前浏览器可能不支持播放</small>
            </div>
          </section>
          <section v-else-if="chess" class="pp-panel dd-chess"><ChessBoard :state="rt" :size="280" /></section>
          <div class="dd-console">
            <section class="pp-panel dd-overview">
              <div class="pp-panel-h"><h3>运行概况</h3>
                <span class="r muted">{{ on ? stateLabels[rt?.status || ''] || '' : '最后在线 ' + d.lastSeen }}
                  <template v-if="on && lastUpdate"> · {{ lastUpdate }} 更新</template>
                </span>
              </div>
              <div v-if="indicators.length" class="dd-kpis">
                <div v-for="f in indicators" :key="f.key" :class="{ warning: cell(f).warn }">
                  <small><component :is="icons[f.role || ''] || LineChartOutlined" />{{ f.label }}</small>
                  <b :title="cell(f).text" class="mono">{{ cell(f).text }}<em>{{ cell(f).unit }}</em></b>
                </div>
              </div>
              <div v-else class="dd-empty">该型号未声明概况指标</div>
            </section>
            <section v-if="hasControls || safety" class="pp-panel dd-controls">
              <div class="pp-panel-h">
                <h3>设备控制</h3>
                <ControlPanel v-if="safety" class="dd-safety" :device-id="d.id" :desc="desc"
                  :groups="['safety']" :headers="false" variant="compact" />
              </div>
              <div v-if="hasControls" class="dd-ctrl">
                <ControlPanel :device-id="d.id" :desc="desc" :headers="false"
                  :exclude="['safety']" variant="compact" />
              </div>
            </section>
          </div>
        </div>

        <section class="pp-panel dd-more">
            <a-tabs v-model:active-key="tab">
              <a-tab-pane key="telemetry" tab="实时数据">
                <div v-if="groups.length" class="dd-filters">
                  <button :class="{ active: !group }" @click="group = ''">全部 {{ fields.length }}</button>
                  <button v-for="g in groups" :key="g" :class="{ active: group === g }" @click="group = g || ''">{{ g }}</button>
                </div>
                <div v-if="visibleFields.length" class="dd-data">
                  <div v-for="f in visibleFields" :key="f.key" :class="{ warning: cell(f).warn }">
                    <span>{{ f.label }}</span><b class="mono">{{ cell(f).text }}<em>{{ cell(f).unit }}</em></b>
                  </div>
                </div>
                <div v-else class="dd-empty">暂无遥测字段</div>
              </a-tab-pane>
              <a-tab-pane key="info" tab="基本信息">
                <a-descriptions :column="{ xs: 1, sm: 2, lg: 3 }" size="small" class="dd-desc">
                  <a-descriptions-item label="设备编码"><span class="mono">{{ d.code || d.id }}</span></a-descriptions-item>
                  <a-descriptions-item label="序列号"><span class="mono">{{ d.sn }}</span></a-descriptions-item>
                  <a-descriptions-item label="型号">{{ m?.name || d.modelName }}（{{ m?.vendor || d.vendor || '—' }}）</a-descriptions-item>
                  <a-descriptions-item label="内网 IP"><span class="mono">{{ d.ip }}</span></a-descriptions-item>
                  <a-descriptions-item label="外网 IP"><span class="mono">{{ d.publicIp || '—' }}</span></a-descriptions-item>
                  <a-descriptions-item label="相机地址"><span class="mono">{{ d.cameraIps?.length ? d.cameraIps.join('; ') : '—' }}</span></a-descriptions-item>
                  <a-descriptions-item label="所属区域">{{ d.area }}</a-descriptions-item>
                  <a-descriptions-item label="固件版本"><span class="mono">{{ d.firmware }}</span></a-descriptions-item>
                  <a-descriptions-item label="入场日期"><span class="mono">{{ d.commissioned }}</span></a-descriptions-item>
                  <a-descriptions-item label="备注">{{ d.remark || '—' }}</a-descriptions-item>
                </a-descriptions>
              </a-tab-pane>
              <a-tab-pane key="spec" tab="型号规格">
                <a-descriptions :column="{ xs: 1, sm: 2, lg: 3 }" size="small" class="dd-desc">
                  <a-descriptions-item label="最高速度">{{ m?.spec.speed ?? '—' }}</a-descriptions-item>
                  <a-descriptions-item label="续航">{{ m?.spec.endurance ?? '—' }}</a-descriptions-item>
                  <a-descriptions-item label="负载">{{ m?.spec.payload ?? '—' }}</a-descriptions-item>
                  <a-descriptions-item label="重量">{{ m?.spec.weight ?? '—' }}</a-descriptions-item>
                  <a-descriptions-item label="电压范围"><span class="mono">{{ m?.voltMin != null && m?.voltMax != null ? `${m.voltMin} – ${m.voltMax} V` : '—' }}</span></a-descriptions-item>
                  <a-descriptions-item label="尺寸"><span class="mono">{{ m?.size ? `${m.size} mm` : '—' }}</span></a-descriptions-item>
                  <a-descriptions-item label="摄像头">{{ cams.length ? cams.map((c) => c.label).join('、') : '无' }}</a-descriptions-item>
                </a-descriptions>
              </a-tab-pane>
              <a-tab-pane key="plugin" tab="插件与能力">
                <div class="dd-plug">
                  <a-descriptions v-if="plugin" :column="{ xs: 1, sm: 2, lg: 3 }" size="small" class="dd-desc">
                    <a-descriptions-item label="接入插件">{{ plugin.name }} <span class="mono muted">v{{ plugin.version }}</span></a-descriptions-item>
                    <a-descriptions-item label="运行状态"><a-badge :status="P_STATUS[plugin.status]?.b ?? 'default'" :text="P_STATUS[plugin.status]?.t ?? plugin.status" /></a-descriptions-item>
                    <a-descriptions-item label="SDK / 通道">{{ plugin.sdk }}</a-descriptions-item>
                    <a-descriptions-item label="型号编码"><span class="mono">{{ desc.model.code || d.modelCode || d.modelId }}</span></a-descriptions-item>
                    <a-descriptions-item label="描述版本"><span class="mono">schema {{ desc.schemaVersion }}</span></a-descriptions-item>
                  </a-descriptions>
                  <a-alert v-else type="warning" show-icon message="该型号暂无接入插件，仅展示基础档案信息" style="margin:6px 0 12px" />
                  <h4>设备能力</h4><CapTags :caps="desc.capabilities" />
                  <div class="dd-plug-cols">
                    <div><h4>上报字段 <em>{{ desc.telemetry.length }}</em></h4>
                      <a-table size="small" :pagination="false" :data-source="desc.telemetry" row-key="key" :scroll="{ y: 220 }"
                        :columns="[{ title: '字段', dataIndex: 'label' }, { title: '标识', dataIndex: 'key' }, { title: '类型', dataIndex: 'type' }, { title: '单位', dataIndex: 'unit' }, { title: '告警阈值', dataIndex: 'warn' }]">
                        <template #bodyCell="{ column, record, text }">
                          <span v-if="column.dataIndex === 'key'" class="mono muted">{{ text }}</span>
                          <span v-else-if="column.dataIndex === 'type'">{{ TYPE_LABEL[record.type] ?? text }}</span>
                          <span v-else-if="column.dataIndex === 'warn'" class="mono">{{ text || '—' }}</span>
                          <template v-else>{{ text ?? '—' }}</template>
                        </template>
                      </a-table></div>
                    <div><h4>控制指令 <em>{{ desc.controls.length }}</em></h4>
                      <a-table size="small" :pagination="false" :data-source="desc.controls" row-key="key" :scroll="{ y: 220 }"
                        :columns="[{ title: '指令', dataIndex: 'label' }, { title: '标识', dataIndex: 'key' }, { title: '分组', dataIndex: 'group' }, { title: '控件', dataIndex: 'kind' }, { title: '确认', dataIndex: 'confirm' }]">
                        <template #bodyCell="{ column, record, text }">
                          <span v-if="column.dataIndex === 'key'" class="mono muted">{{ text }}</span>
                          <span v-else-if="column.dataIndex === 'group'">{{ GROUP_META[record.group as keyof typeof GROUP_META]?.label ?? text }}</span>
                          <span v-else-if="column.dataIndex === 'kind'">{{ KIND_LABEL[text] ?? text }}</span>
                          <span v-else-if="column.dataIndex === 'confirm'">{{ record.confirm || record.danger ? '需确认' : '—' }}</span>
                          <template v-else>{{ text }}</template>
                        </template>
                      </a-table></div>
                  </div>
                </div>
              </a-tab-pane>
              <a-tab-pane v-if="chartFields.length" key="chart" tab="历史曲线">
                <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;flex-wrap:wrap">
                  <span class="muted" style="font-size:12px">遥测指标：</span>
                  <a-select
                    v-model:value="chartKey"
                    size="small"
                    style="width: 170px"
                    :options="chartFields.map((f) => ({ value: f.key, label: `${f.label}${f.unit ? ` (${f.unit})` : ''}` }))"
                  />
                  <a-radio-group v-model:value="chartHours" size="small" button-style="solid">
                    <a-radio-button :value="1">近 1h</a-radio-button>
                    <a-radio-button :value="6">近 6h</a-radio-button>
                    <a-radio-button :value="24">近 24h</a-radio-button>
                  </a-radio-group>
                  <a-button size="small" :loading="chartLoading" @click="loadTelemetryHistory">刷新</a-button>
                </div>
                <a-spin :spinning="chartLoading">
                  <LineChart
                    v-if="chartPts.length"
                    :series="[{ name: activeChartField?.label || chartKey, color: '#2ED3E6', data: chartSeriesData }]"
                    :labels="chartLabels"
                    :height="190"
                  />
                  <div v-else class="dd-empty" style="height:170px">暂无该时段的历史采样数据（仅 display 含 chart 的字段记录历史）</div>
                </a-spin>
              </a-tab-pane>
              <a-tab-pane key="cmd" tab="执行记录"><CmdList :device-id="d.id" /></a-tab-pane>
              <a-tab-pane key="log" tab="设备日志"><LogList :device-id="d.id" /></a-tab-pane>
            </a-tabs>
        </section>
      </template>

      <a-modal v-model:open="maintOpen" :title="`设备转入维护 · ${d.name}`" :width="420" :confirm-loading="maintBusy" ok-text="确认" @ok="submitMaint">
        <a-textarea v-model:value="maintReason" :rows="3" placeholder="请输入维护原因（选填）" :maxlength="200" style="margin-top:12px" />
      </a-modal>
    </div>
    <a-result v-else-if="!loading" status="404" title="设备不存在" sub-title="该设备可能已被删除"><template #extra><a-button @click="emit('back')">返回列表</a-button></template></a-result>
  </a-spin>
</template>

<style scoped>
.dd { container: detail / inline-size; }
.dd-head { display: flex; align-items: center; gap: 14px; margin-bottom: 18px; flex-wrap: wrap; }
.dd-back { font-size: 16px; color: var(--muted); flex: none; }
.dd-ic { flex: none; width: 50px; height: 50px; overflow: hidden; display: grid; place-items: center;
  background: linear-gradient(135deg, rgba(46,211,230,.12), rgba(76,141,255,.06)); border: 1px solid rgba(46,211,230,.28); border-radius: 10px; box-shadow: 0 4px 14px rgba(0,0,0,.22); }
.dd-t { flex: 1; min-width: 240px; }
.dd-title { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; }
.dd-title b { font-size: 20px; font-weight: 600; color: var(--title); line-height: 1.2; }
.dd-t small { display: block; margin-top: 4px; font-size: 12.5px; }
.dd-op { margin-left: auto; display: flex; gap: 8px; flex: none; }

.dd-code { font-size: 12px; color: var(--muted); }
.dd-t i { margin: 0 5px; font-style: normal; }
.unavailable, .dd-codec, .warning b { color: #ffc15c !important; }
.dd-fault { margin-bottom: 12px; }
.dd-grid { display: grid; grid-template-columns: minmax(0, min(48%, 700px)) minmax(0, 1fr); gap: 16px; margin-bottom: 16px; }
.dd-grid.solo { display: block; }
.dd-media, .dd-console, .dd-controls { display: flex; flex-direction: column; min-width: 0; }
.dd-grid .pp-panel-h { flex-wrap: wrap; padding-block: 8px; }
.dd-grid .r { min-width: 0; flex-wrap: wrap; justify-content: flex-end; font-size: 12px; }
.dd-select { width: clamp(130px, 15cqi, 210px); }
.dd-cam { position: relative; flex: 1 0 auto; aspect-ratio: 16 / 9; margin: 12px; background: #091524; border-radius: 7px; overflow: hidden; }
.dd-cam > :deep(.rtv) { position: absolute; inset: 0; }
.dd-codec { position: absolute; left: 12px; bottom: 10px; }
.dd-empty { height: 100%; min-height: 90px; display: grid; place-content: center; justify-items: center; gap: 12px; color: var(--muted); }
.dd-empty :deep(.anticon) { font-size: 30px; color: var(--faint); }
.dd-console { gap: 14px; }
.dd-overview { container: overview / inline-size; min-width: 0; }
.dd-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(110px, 100%), 1fr)); row-gap: 12px; padding: 14px 0; }
.dd-kpis > div { padding: 0 14px; min-width: 0; overflow-wrap: anywhere; }
.dd-kpis > div + div { border-left: 1px solid var(--line); }
@container overview (width < 446px) {
  .dd-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dd-kpis > div:nth-child(odd) { border-left: 0; }
}
.dd-kpis small { display: flex; gap: 7px; align-items: center; color: var(--muted); font-size: 12px; }
.dd-kpis small :deep(.anticon) { color: var(--cyan); font-size: 14px; }
.dd-kpis b { display: block; margin-top: 3px; font-size: 22px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dd-kpis b, .dd-data b { color: var(--title); font-weight: 600; }
.dd-kpis em, .dd-data em { font: 12px var(--mono, monospace); margin-left: 4px; color: var(--muted); }
.dd-controls { flex: 1; }
.dd-controls .pp-panel-h:only-child { border: 0; }
.dd-safety { flex: 1 1 224px; margin-left: auto; min-width: 0; max-width: 100%; }
.dd-safety :deep(.cp-items) { justify-content: flex-end; }
.dd-ctrl { padding: 12px 16px 14px; max-height: clamp(290px, 40vh, 480px); overflow: auto; }
.solo .dd-console { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(390px,100%), 1fr)); }
.dd-filters { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
.dd-filters button { padding: 4px 13px; background: transparent; border: 1px solid transparent; font: inherit; color: var(--muted); cursor: pointer; border-radius: 5px; }
.dd-filters button:hover, .dd-filters button.active { color: var(--cyan); background: rgba(46,211,230,.09); border-color: rgba(46,211,230,.22); }
.dd-data { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(270px, 100%), 1fr)); gap: 0 32px; }
.dd-data > div { display: flex; align-items: center; gap: 12px; justify-content: space-between; padding: 12px 4px; border-bottom: 1px solid var(--line); color: var(--muted); font-size: 13px; }
.dd-data b { font-size: 15px; text-align: right; overflow-wrap: anywhere; }
.dd-more { padding: 4px 18px 14px; }

.dd-chess { display: grid; place-items: center; padding: 20px 24px; }
.dd-plug { padding-bottom: 10px; }
.dd-plug h4 { margin: 14px 0 8px; font-size: 13px; color: var(--title); font-weight: 600; }
.dd-plug h4 em { font-style: normal; color: var(--muted); font-weight: 400; margin-left: 4px; }
.dd-plug-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.dd-desc { margin-top: 4px; }

/* 全部通道无流时缩小占位区，切换有流设备的相机时保持布局稳定。 */
.vacant .dd-cam { aspect-ratio: auto; min-height: 104px; }
@container detail (width >= 820px) {
  .vacant { grid-template-columns: minmax(0, 42%) minmax(0, 1fr); grid-template-rows: auto 1fr; gap: 14px 16px; }
  .vacant .dd-console { display: contents; }
  .vacant .dd-overview { grid-area: 1 / 1; }
  .vacant .dd-media { grid-area: 2 / 1; }
  .vacant .dd-controls { grid-area: 1 / 2 / 3; }
}
@container detail (width < 820px) {
  .dd-grid { grid-template-columns: minmax(0, 1fr); }
  .dd-cam { flex: none; max-height: 35vh; }
  .dd-ctrl { max-height: none; }
}
@media (max-width: 960px) {
  .dd-plug-cols { grid-template-columns: 1fr; }
}
</style>
