<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import type { Dayjs } from 'dayjs'
import { message } from 'ant-design-vue'
import { EnvironmentOutlined } from '@ant-design/icons-vue'
import MapSlot from './MapSlot.vue'
import { PROMPTS, SENSORS } from '@/mock/biz'
import { useSession } from '@/stores/session'
import { bizApi, type BizAlarmOut } from '@/api/biz'
import {
  alarmColor as color,
  alarmStatuses,
  alarmTick,
  alarmTypes,
  curDevice,
  curNumId,
  fmtTime,
  pointToFrame,
  refreshHome,
} from './store'

const session = useSession()
const tab = ref<'list' | 'rule'>('list')
const f = reactive({
  scope: 'cur' as 'cur' | 'all',
  status: '',
  type: '',
  origin: '',
  keyword: '',
  range: null as [Dayjs, Dayjs] | null,
})

const page = ref(1)
const total = ref(0)
const loading = ref(false)
const rows = ref<BizAlarmOut[]>([])
const stats = ref<Record<string, number>>({ pending: 0, confirmed: 0, false_alarm: 0, total: 0 })
const selectedIds = ref<number[]>([])

async function loadAlarms(p = page.value) {
  loading.value = true
  page.value = p
  try {
    const res = await bizApi.listAlarms({
      device_id: curNumId.value,
      status: f.status || undefined,
      type: f.type || undefined,
      origin: f.origin || undefined,
      keyword: f.keyword.trim() || undefined,
      start: f.range?.[0]?.toISOString(),
      end: f.range?.[1]?.toISOString(),
      page: p,
      size: 20,
      sort: '-created_at',
    })
    rows.value = res.items ?? []
    total.value = res.total ?? 0
    if (res.stats) {
      stats.value = {
        pending: res.stats.pending ?? 0,
        confirmed: res.stats.confirmed ?? 0,
        false_alarm: res.stats.false_alarm ?? 0,
        total: res.stats.total ?? total.value,
      }
    }
  } catch (e: any) {
    message.error(e?.message || '加载警情记录失败')
  } finally {
    loading.value = false
  }
}

watch([curNumId, () => f.scope, () => f.status, () => f.type, () => f.origin, () => f.range], () => {
  selectedIds.value = []
  loadAlarms(1)
})
watch(alarmTick, () => loadAlarms(page.value))
onMounted(() => loadAlarms(1))

/* 详情与单条处置 */
const cur = ref<BizAlarmOut | null>(null)
const hd = reactive({ result: 'confirmed' as 'confirmed' | 'false_alarm', note: '' })
const handling = ref(false)

const openDrawer = (a: BizAlarmOut) => {
  cur.value = a
  hd.result = 'confirmed'
  hd.note = ''
}

async function handleSingle() {
  if (!cur.value) return
  handling.value = true
  try {
    await bizApi.handleAlarms({
      ids: [cur.value.id],
      result: hd.result,
      note: hd.note.trim() || null,
    })
    message.success('警情已处置')
    cur.value = null
    await loadAlarms(page.value)
    await refreshHome(curNumId.value)
  } catch (e: any) {
    message.error(e?.message || '处置失败')
  } finally {
    handling.value = false
  }
}

/* 批量处置 */
const batchOpen = ref(false)
const batchForm = reactive({ result: 'confirmed' as 'confirmed' | 'false_alarm', note: '' })
async function submitBatchHandle() {
  if (!selectedIds.value.length) return
  handling.value = true
  try {
    await bizApi.handleAlarms({
      ids: selectedIds.value,
      result: batchForm.result,
      note: batchForm.note.trim() || null,
    })
    message.success(`已批量处置 ${selectedIds.value.length} 条警情`)
    selectedIds.value = []
    batchOpen.value = false
    await loadAlarms(page.value)
    await refreshHome(curNumId.value)
  } catch (e: any) {
    message.error(e?.message || '批量处置失败')
  } finally {
    handling.value = false
  }
}

const ORIGIN_MAP: Record<string, string> = {
  inspect: '巡检结果',
  device: '设备上报',
  vision: '视觉算法',
}

const statusLabel = (s: string) => alarmStatuses.value.find((x) => x.value === s)?.label || s
const fmtCoord = (a: BizAlarmOut) =>
  a.gps
    ? `${a.gps.lng.toFixed(5)}, ${a.gps.lat.toFixed(5)}`
    : a.pose
      ? `${a.pose.x.toFixed(2)}, ${a.pose.y.toFixed(2)}`
      : '—'

const curRobotPos = computed(() => {
  if (!cur.value) return null
  const p = pointToFrame(cur.value.pose, cur.value.gps)
  return { x: p.mx, y: p.my, yaw: cur.value.pose?.yaw ?? 0 }
})

const cols = computed(() => [
  { title: '报警时间', key: 'time', width: 165 },
  ...(f.scope === 'all' ? [{ title: '设备', dataIndex: 'device_name', width: 130, ellipsis: true }] : []),
  { title: '警情类型', key: 'type', width: 110 },
  { title: '内容', dataIndex: 'content', ellipsis: true },
  { title: '来源', key: 'origin', width: 92 },
  { title: '所属任务', dataIndex: 'task_name', ellipsis: true, width: 200 },
  { title: '位置', key: 'coord', width: 130 },
  { title: '状态', key: 'state', width: 90 },
  { title: '操作', key: 'op', width: 90 },
])

/* 识别配置（后端暂未提供配置接口，保留原型演示表单） */
const prompts = ref(PROMPTS.map((p) => ({ ...p })))
const pSel = ref(0)
const sensors = ref(SENSORS.map((s) => ({ ...s })))
const fall = reactive({ on: true, roll: 45, pitch: 45, lowBattery: 20 })
</script>

<template>
  <div class="bz-tbar">
    <a-segmented v-model:value="tab" size="small" :options="[{ value: 'list', label: '告警列表' }, { value: 'rule', label: '识别配置（本地预览）' }]" />
    <span class="sp" />
    <a-button v-if="tab === 'list' && session.can('biz:alarm')" size="small" type="primary" :disabled="!selectedIds.length" @click="batchForm.note = ''; batchOpen = true">
      批量处置 ({{ selectedIds.length }})
    </a-button>
  </div>

  <template v-if="tab === 'list'">
    <div class="pp-panel">
      <div class="al-filter">
        <a-radio-group v-model:value="f.scope" size="small" button-style="solid">
          <a-radio-button value="cur">{{ curDevice?.code || '当前设备' }}</a-radio-button>
        </a-radio-group>
        <div class="chips">
          <button type="button" :class="{ on: f.status === '' }" @click="f.status = ''">全部<em>{{ stats.total ?? 0 }}</em></button>
          <button v-for="s in alarmStatuses" :key="s.value" type="button" :class="{ on: f.status === s.value }" @click="f.status = s.value">
            {{ s.label }}<em>{{ stats[s.value] ?? 0 }}</em>
          </button>
        </div>
        <span>警情类型</span>
        <a-select
          v-model:value="f.type"
          style="width:128px"
          :options="[{ value: '', label: '全部' }, ...alarmTypes.map((t) => ({ value: t, label: t }))]"
        />
        <span>来源</span>
        <a-select
          v-model:value="f.origin"
          style="width:108px"
          :options="[
            { value: '', label: '全部' },
            { value: 'inspect', label: '巡检结果' },
            { value: 'device', label: '设备上报' },
            { value: 'vision', label: '视觉算法' },
          ]"
        />
        <a-input v-model:value="f.keyword" allow-clear placeholder="搜索内容" style="width:150px" @press-enter="loadAlarms(1)" />
        <a-range-picker v-model:value="f.range" style="width:240px" />
        <a-button size="small" @click="loadAlarms(1)">查询</a-button>
      </div>

      <a-table
        :loading="loading"
        :data-source="rows"
        row-key="id"
        size="middle"
        :columns="cols"
        :row-selection="{
          selectedRowKeys: selectedIds,
          onChange: (keys: any) => (selectedIds = keys.map(Number)),
          getCheckboxProps: (r: BizAlarmOut) => ({ disabled: r.status !== 'pending' }),
        }"
        :pagination="{
          current: page,
          pageSize: 20,
          total,
          size: 'small',
          showTotal: (t: number) => `共 ${t} 条`,
          onChange: (p: number) => loadAlarms(p),
        }"
        :row-class-name="(r: BizAlarmOut) => (r.status === 'pending' ? 'al-pend' : '')"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'time'"><span class="mono">{{ fmtTime(record.created_at) }}</span></template>
          <template v-else-if="column.key === 'type'"><span class="al-type"><i :style="{ background: color(record.type) }" />{{ record.type }}</span></template>
          <template v-else-if="column.key === 'origin'">{{ record.sensor || ORIGIN_MAP[record.origin] || record.origin || '—' }}</template>
          <template v-else-if="column.key === 'coord'"><span class="mono" style="font-size:12px">{{ fmtCoord(record) }}</span></template>
          <template v-else-if="column.key === 'state'">
            <a-badge
              :status="record.status === 'pending' ? 'error' : record.status === 'false_alarm' ? 'default' : 'success'"
              :text="record.status_name || statusLabel(record.status)"
            />
          </template>
          <template v-else-if="column.key === 'op'">
            <span class="bz-ops">
              <a @click="openDrawer(record)">{{ record.status === 'pending' && session.can('biz:alarm') ? '处置' : '详情' }}</a>
            </span>
          </template>
        </template>
      </a-table>
    </div>
  </template>

  <div v-else>
    <a-alert
      type="info"
      show-icon
      style="margin-bottom:14px"
      message="识别提示词、传感器告警阈值及本体安全阈值接口后端尚未开放，当前页面仅作原型配置预览，不会写入后端。"
    />
    <div class="al-rule">
      <div class="pp-panel al-prompt">
        <div class="pp-panel-h"><h3>AI 识别提示词</h3><span class="muted" style="font-size:12px">下发至机器人视觉算法，按相机通道生效</span></div>
        <div class="al-pl">
          <ul>
            <li v-for="(p, i) in prompts" :key="p.name" :class="{ on: pSel === i }" @click="pSel = i">
              <b>{{ p.name }}</b>
              <a-tag :color="p.cam === '红外' ? 'orange' : 'cyan'">{{ p.cam }}</a-tag>
              <a-switch v-model:checked="p.on" size="small" @click.stop />
            </li>
          </ul>
          <a-form layout="vertical" class="al-pf">
            <a-row :gutter="16">
              <a-col :span="14"><a-form-item label="提示词名称"><a-input v-model:value="prompts[pSel].name" /></a-form-item></a-col>
              <a-col :span="10"><a-form-item label="适用相机"><a-radio-group v-model:value="prompts[pSel].cam" button-style="solid"><a-radio-button value="可见光">可见光</a-radio-button><a-radio-button value="红外">红外</a-radio-button></a-radio-group></a-form-item></a-col>
            </a-row>
            <a-form-item label="提示词内容"><a-textarea v-model:value="prompts[pSel].text" :rows="5" /></a-form-item>
            <a-tooltip title="后端暂未开放提示词保存接口"><a-button type="primary" disabled>保存并下发</a-button></a-tooltip>
          </a-form>
        </div>
      </div>
      <div class="al-side">
        <div class="pp-panel">
          <div class="pp-panel-h"><h3>传感器告警阈值</h3></div>
          <a-table :data-source="sensors" row-key="en" size="small" :pagination="false" :columns="[{ title: '传感器', key: 'n' }, { title: '下限', key: 'lo', width: 96 }, { title: '上限', key: 'hi', width: 96 }, { title: '启用', key: 'on', width: 60 }]">
            <template #bodyCell="{ column, record }">
              <template v-if="column.key === 'n'"><b style="font-weight:500">{{ record.cn }}</b> <span class="mono muted" style="font-size:11px">{{ record.en }} · {{ record.unit }}</span></template>
              <template v-else-if="column.key === 'lo'"><a-input-number v-model:value="record.lo" size="small" placeholder="无" style="width:80px" /></template>
              <template v-else-if="column.key === 'hi'"><a-input-number v-model:value="record.hi" size="small" placeholder="无" style="width:80px" /></template>
              <template v-else-if="column.key === 'on'"><a-switch v-model:checked="record.on" size="small" /></template>
            </template>
          </a-table>
        </div>
        <div class="pp-panel">
          <div class="pp-panel-h"><h3>本体安全告警</h3></div>
          <div class="al-fall">
            <span>摔倒检测</span><a-switch v-model:checked="fall.on" size="small" />
            <span>横滚角阈值</span><a-input-number v-model:value="fall.roll" size="small" addon-after="°" style="width:110px" />
            <span>俯仰角阈值</span><a-input-number v-model:value="fall.pitch" size="small" addon-after="°" style="width:110px" />
            <span>低电量告警</span><a-input-number v-model:value="fall.lowBattery" size="small" addon-after="%" style="width:110px" />
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- 抽屉：警情详情与处置 -->
  <a-drawer :open="!!cur" :width="620" :title="cur ? `告警详情 · ${cur.code || cur.id}` : ''" class="dv-drawer" @close="cur = null">
    <template v-if="cur">
      <a-descriptions :column="2" size="small" bordered>
        <a-descriptions-item label="警情类型"><span :style="{ color: color(cur.type) }">{{ cur.type }}</span></a-descriptions-item>
        <a-descriptions-item label="来源">{{ cur.sensor || ORIGIN_MAP[cur.origin] || cur.origin }}</a-descriptions-item>
        <a-descriptions-item label="内容详情" :span="2">{{ cur.content }}</a-descriptions-item>
        <a-descriptions-item label="设备">{{ cur.device_name || `#${cur.device_id}` }}</a-descriptions-item>
        <a-descriptions-item label="报警时间"><span class="mono">{{ fmtTime(cur.created_at) }}</span></a-descriptions-item>
        <a-descriptions-item label="所属任务">{{ cur.task_name || '—' }}</a-descriptions-item>
        <a-descriptions-item label="位置"><EnvironmentOutlined /> {{ fmtCoord(cur) }}</a-descriptions-item>
      </a-descriptions>

      <div v-if="cur.pose || cur.gps" class="al-loc">
        <MapSlot :mode="cur.gps ? 'sat' : 'grid'" :zones="false" :robot="curRobotPos" />
      </div>

      <template v-if="cur.status === 'pending' && session.can('biz:alarm')">
        <h4 style="margin:18px 0 10px">处置告警</h4>
        <a-form layout="vertical">
          <a-form-item label="处置结论">
            <a-radio-group v-model:value="hd.result" button-style="solid">
              <a-radio-button value="confirmed">非误报</a-radio-button>
              <a-radio-button value="false_alarm">误报</a-radio-button>
            </a-radio-group>
          </a-form-item>
          <a-form-item label="处置备注"><a-textarea v-model:value="hd.note" :rows="3" placeholder="选填，最多 500 字" :maxlength="500" /></a-form-item>
          <a-button type="primary" :loading="handling" @click="handleSingle">提交处置</a-button>
        </a-form>
      </template>

      <a-descriptions v-else :column="2" size="small" bordered title="处置详情" style="margin-top:18px">
        <a-descriptions-item label="处置结论">{{ cur.status_name || statusLabel(cur.status) }}</a-descriptions-item>
        <a-descriptions-item label="处置人">{{ cur.handler_name || '—' }} · {{ fmtTime(cur.handled_at) }}</a-descriptions-item>
        <a-descriptions-item label="处置备注" :span="2">{{ cur.note || '—' }}</a-descriptions-item>
      </a-descriptions>
    </template>
  </a-drawer>

  <!-- 弹窗：批量处置 -->
  <a-modal v-model:open="batchOpen" :title="`批量处置 ${selectedIds.length} 条警情`" :confirm-loading="handling" @ok="submitBatchHandle">
    <a-form layout="vertical" style="margin-top:12px">
      <a-form-item label="处置结论">
        <a-radio-group v-model:value="batchForm.result" button-style="solid">
          <a-radio-button value="confirmed">非误报</a-radio-button>
          <a-radio-button value="false_alarm">误报</a-radio-button>
        </a-radio-group>
      </a-form-item>
      <a-form-item label="处置备注"><a-textarea v-model:value="batchForm.note" :rows="3" placeholder="选填" :maxlength="500" /></a-form-item>
    </a-form>
  </a-modal>
</template>

<style scoped>
.al-filter { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; padding: 14px 16px; border-bottom: 1px solid rgba(46,211,230,.1); font-size: 13px; color: var(--muted); }
.al-filter .chips { display: flex; gap: 6px; margin-right: 12px; }
.al-filter .chips button { padding: 3px 12px; font: inherit; font-size: 12.5px; color: var(--muted); cursor: pointer; background: rgba(46,211,230,.05); border: 1px solid var(--line); border-radius: 7px; }
.al-filter .chips button.on { color: var(--title); border-color: var(--accent); background: var(--accent-soft); } .al-filter .chips em { margin-left: 6px; font-style: normal; font-family: var(--mono); color: var(--faint); }
.al-type { display: inline-flex; align-items: center; gap: 6px; } .al-type i { width: 7px; height: 7px; border-radius: 50%; }
:deep(.al-pend) td:first-child { box-shadow: inset 2px 0 0 #FF7A7A; }
.al-rule { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); gap: 16px; align-items: start; }
.al-pl { display: grid; grid-template-columns: 240px 1fr; min-height: 420px; }
.al-pl ul { list-style: none; margin: 0; padding: 8px; border-right: 1px solid rgba(46,211,230,.1); }
.al-pl li { display: flex; align-items: center; gap: 8px; padding: 10px; cursor: pointer; border: 1px solid transparent; border-radius: 7px; font-size: 13px; } .al-pl li b { flex: 1; font-weight: 500; } .al-pl li :deep(.ant-tag) { margin: 0; }
.al-pl li:hover { background: rgba(46,211,230,.05); } .al-pl li.on { background: var(--accent-soft); border-color: rgba(38,198,218,.5); }
.al-pf { padding: 16px 20px; }
.al-side { display: flex; flex-direction: column; gap: 16px; }
.al-fall { display: grid; grid-template-columns: 1fr auto; gap: 12px 16px; align-items: center; padding: 14px 16px 16px; font-size: 13px; color: var(--muted); }
.al-loc { margin-top: 14px; aspect-ratio: 16 / 6; border: 1px solid rgba(46,211,230,.18); border-radius: 7px; overflow: hidden; }
</style>
