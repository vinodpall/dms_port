<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import type { Dayjs } from 'dayjs'
import { message } from 'ant-design-vue'
import { useFitRows } from '@/components/proto/fitRows'
import { bizApi, type BizResultOut, type BizRunOut } from '@/api/biz'
import { actionNames, curNumId, fmtShortTime, fmtTime, runStatuses } from './store'

const host = ref<HTMLElement>()
const { size: fitSize } = useFitRows(host, 47, 70)
const pageSize = computed(() => Math.max(10, Math.min(fitSize.value || 15, 100)))

const f = reactive({
  action: '',
  abnormal: 'all' as 'all' | 'normal' | 'abnormal',
  keyword: '',
  range: null as [Dayjs, Dayjs] | null,
})

const page = ref(1)
const total = ref(0)
const loading = ref(false)
const exporting = ref(false)
const rows = ref<BizResultOut[]>([])
const detailItem = ref<BizResultOut | null>(null)

function buildQueryParams() {
  return {
    device_id: curNumId.value || undefined,
    action: f.action || undefined,
    abnormal: f.abnormal === 'all' ? undefined : f.abnormal === 'abnormal',
    keyword: f.keyword.trim() || undefined,
    start: f.range?.[0]?.toISOString(),
    end: f.range?.[1]?.toISOString(),
  }
}

async function loadResults(p = page.value) {
  if (!curNumId.value) {
    rows.value = []
    total.value = 0
    return
  }
  loading.value = true
  page.value = p
  try {
    const res = await bizApi.listResults({
      ...buildQueryParams(),
      page: p,
      size: pageSize.value,
      sort: '-created_at',
    })
    rows.value = res.items ?? []
    total.value = res.total ?? 0
  } catch (e: any) {
    message.error(e?.message || '加载巡检记录失败')
  } finally {
    loading.value = false
  }
}

const query = () => loadResults(1)
const reset = () => {
  Object.assign(f, { action: '', abnormal: 'all', keyword: '', range: null })
  loadResults(1)
}

async function onExport() {
  exporting.value = true
  try {
    const blob = await bizApi.exportResults(buildQueryParams())
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `巡检记录_${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
    message.success('已导出巡检记录')
  } catch (e: any) {
    message.error(e?.message || '导出失败')
  } finally {
    exporting.value = false
  }
}

/* ---------- 轮次列表与详情 ---------- */
const roundsOpen = ref(false)
const runsLoading = ref(false)
const runsPage = ref(1)
const runsTotal = ref(0)
const runs = ref<BizRunOut[]>([])
const runDetail = ref<BizRunOut | null>(null)
const runDetailLoading = ref(false)

async function loadRuns(p = 1) {
  if (!curNumId.value) return
  runsLoading.value = true
  runsPage.value = p
  try {
    const res = await bizApi.listRuns({
      device_id: curNumId.value,
      page: p,
      size: 20,
      sort: '-created_at',
    })
    runs.value = res.items ?? []
    runsTotal.value = res.total ?? 0
  } catch (e: any) {
    message.error(e?.message || '加载巡检轮次失败')
  } finally {
    runsLoading.value = false
  }
}

const openRounds = () => {
  roundsOpen.value = true
  loadRuns(1)
}

async function openRunDetail(id: number) {
  runDetailLoading.value = true
  try {
    runDetail.value = await bizApi.getRun(id)
  } catch (e: any) {
    message.error(e?.message || '加载轮次详情失败')
  } finally {
    runDetailLoading.value = false
  }
}

const actionOpts = computed(() => [
  { value: '', label: '全部项目' },
  ...Object.entries(actionNames.value).map(([value, label]) => ({ value, label })),
])

const statusText = (s?: string | null) => runStatuses.value.find((x) => x.value === s)?.label || s || '—'
const statusBadge = (s?: string | null) =>
  s === 'completed' ? 'success' : s === 'running' || s === 'pending' ? 'processing' : s === 'paused' ? 'warning' : 'error'

const fmtCoord = (r: BizResultOut) => (r.pose ? `${r.pose.x.toFixed(2)}, ${r.pose.y.toFixed(2)}` : '—')
const fmtResultVal = (r: BizResultOut) => {
  if (r.conclusion) return r.conclusion
  if (r.value != null) return `${r.value}${r.unit ?? ''}`
  return r.status || '—'
}

watch(curNumId, () => loadResults(1))
onMounted(() => loadResults(1))
</script>

<template>
  <div ref="host" class="pp-panel">
    <div class="rc-filter">
      <div class="rc-f"><span>识别项目</span><a-select v-model:value="f.action" :options="actionOpts" /></div>
      <div class="rc-f">
        <span>结果</span>
        <a-select
          v-model:value="f.abnormal"
          :options="[{ value: 'all', label: '全部' }, { value: 'normal', label: '正常' }, { value: 'abnormal', label: '异常' }]"
        />
      </div>
      <div class="rc-f"><span>关键字</span><a-input v-model:value="f.keyword" allow-clear placeholder="点位 / 结论" @press-enter="query" /></div>
      <div class="rc-f w"><span>时间</span><a-range-picker v-model:value="f.range" show-time /></div>
      <div class="rc-btns">
        <a-button type="primary" @click="query">查询</a-button>
        <a-button @click="reset">重置</a-button>
        <a-tooltip title="后端未提供巡检记录删除接口"><a-button danger disabled>删除</a-button></a-tooltip>
        <a-button :loading="exporting" @click="onExport">导出</a-button>
        <a-button @click="openRounds">轮次信息</a-button>
      </div>
    </div>

    <a-table
      :loading="loading"
      :data-source="rows"
      row-key="id"
      size="middle"
      :pagination="{
        current: page,
        pageSize,
        total,
        size: 'small',
        showSizeChanger: false,
        showTotal: (t: number) => `共 ${t} 条`,
        onChange: (p: number) => loadResults(p),
      }"
      :columns="[
        { title: '时间', key: 'time', width: 165 },
        { title: '轮次编号', key: 'run', width: 145 },
        { title: '地图', dataIndex: 'map_name', width: 110, ellipsis: true },
        { title: '路线 / 任务', key: 'task', ellipsis: true },
        { title: '点位', dataIndex: 'point_name', width: 110, ellipsis: true },
        { title: '坐标', key: 'coord', width: 115 },
        { title: '识别项目', key: 'action', width: 100 },
        { title: '识别结果', key: 'result', width: 180, ellipsis: true },
        { title: '操作', key: 'op', width: 96 },
      ]"
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'time'"><span class="mono">{{ fmtTime(record.created_at) }}</span></template>
        <template v-else-if="column.key === 'run'"><a class="mono" @click="openRunDetail(record.run_id)">{{ record.run_code || `#${record.run_id}` }}</a></template>
        <template v-else-if="column.key === 'task'">{{ record.task_name || record.route_name || record.group_name || '—' }}</template>
        <template v-else-if="column.key === 'coord'"><span class="mono" style="font-size:12px">{{ fmtCoord(record) }}</span></template>
        <template v-else-if="column.key === 'action'">{{ record.action_name || (record.action ? actionNames[record.action] || record.action : '—') }}</template>
        <template v-else-if="column.key === 'result'"><span :class="{ ng: record.abnormal }">{{ fmtResultVal(record) }}</span></template>
        <template v-else-if="column.key === 'op'"><span class="bz-ops"><a @click="detailItem = record">详情</a></span></template>
      </template>
    </a-table>
  </div>

  <!-- 弹窗：巡检轮次列表 -->
  <a-modal v-model:open="roundsOpen" title="巡检轮次" :footer="null" :width="1020">
    <a-table
      :loading="runsLoading"
      :data-source="runs"
      row-key="id"
      size="small"
      :pagination="{
        current: runsPage,
        pageSize: 20,
        total: runsTotal,
        size: 'small',
        onChange: (p: number) => loadRuns(p),
      }"
      style="margin-top:12px"
      :columns="[
        { title: '轮次编号', key: 'code', width: 145 },
        { title: '任务名称', dataIndex: 'name', ellipsis: true },
        { title: '来源', key: 'src', width: 76 },
        { title: '开始时间', key: 'start', width: 120 },
        { title: '结束时间', key: 'end', width: 120 },
        { title: '点位', key: 'pts', width: 78 },
        { title: '异常', key: 'bad', width: 60 },
        { title: '状态', key: 'state', width: 96 },
        { title: '操作', key: 'op', width: 70 },
      ]"
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'code'"><span class="mono">{{ record.code || `#${record.id}` }}</span></template>
        <template v-else-if="column.key === 'src'"><a-tag>{{ record.source === 'schedule' ? '定时' : '手动' }}</a-tag></template>
        <template v-else-if="column.key === 'start'"><span class="mono">{{ fmtShortTime(record.started_at || record.created_at) }}</span></template>
        <template v-else-if="column.key === 'end'"><span class="mono">{{ fmtShortTime(record.ended_at) }}</span></template>
        <template v-else-if="column.key === 'pts'"><span class="mono">{{ record.point_done ?? 0 }} / {{ record.point_total ?? 0 }}</span></template>
        <template v-else-if="column.key === 'bad'"><span class="mono" :class="{ ng: (record.abnormal_count ?? 0) > 0 }">{{ record.abnormal_count ?? 0 }}</span></template>
        <template v-else-if="column.key === 'state'"><a-badge :status="statusBadge(record.status)" :text="record.status_name || statusText(record.status)" /></template>
        <template v-else-if="column.key === 'op'"><a @click="openRunDetail(record.id)">详情</a></template>
      </template>
    </a-table>
  </a-modal>

  <!-- 弹窗：单条记录详情 -->
  <a-modal :open="!!detailItem" :title="detailItem ? `${detailItem.point_name || '点位'} · ${detailItem.action_name || detailItem.action}` : ''" :footer="null" :width="640" @cancel="detailItem = null">
    <template v-if="detailItem">
      <a-descriptions :column="2" size="small" bordered style="margin-top:12px">
        <a-descriptions-item label="时间"><span class="mono">{{ fmtTime(detailItem.created_at) }}</span></a-descriptions-item>
        <a-descriptions-item label="轮次"><span class="mono">{{ detailItem.run_code || `#${detailItem.run_id}` }}</span></a-descriptions-item>
        <a-descriptions-item label="地图">{{ detailItem.map_name || '—' }}</a-descriptions-item>
        <a-descriptions-item label="路线 / 任务组">{{ detailItem.route_name || '—' }} / {{ detailItem.group_name || '—' }}</a-descriptions-item>
        <a-descriptions-item label="坐标"><span class="mono">{{ fmtCoord(detailItem) }}</span></a-descriptions-item>
        <a-descriptions-item label="数值">{{ detailItem.value != null ? `${detailItem.value} ${detailItem.unit ?? ''}` : '—' }}</a-descriptions-item>
        <a-descriptions-item label="结论" :span="2"><span :class="{ ng: detailItem.abnormal }">{{ fmtResultVal(detailItem) }}</span></a-descriptions-item>
      </a-descriptions>
    </template>
  </a-modal>

  <!-- 弹窗：轮次详情 -->
  <a-modal :open="!!runDetail || runDetailLoading" :title="runDetail ? `轮次详情 · ${runDetail.code || runDetail.id}` : '加载中...'" :footer="null" :width="820" @cancel="runDetail = null">
    <a-spin :spinning="runDetailLoading">
      <template v-if="runDetail">
        <a-descriptions :column="3" size="small" bordered style="margin-top:12px">
          <a-descriptions-item label="任务名称" :span="2">{{ runDetail.name || '—' }}</a-descriptions-item>
          <a-descriptions-item label="状态"><a-badge :status="statusBadge(runDetail.status)" :text="runDetail.status_name || statusText(runDetail.status)" /></a-descriptions-item>
          <a-descriptions-item label="开始时间">{{ fmtTime(runDetail.started_at || runDetail.created_at) }}</a-descriptions-item>
          <a-descriptions-item label="结束时间">{{ fmtTime(runDetail.ended_at) }}</a-descriptions-item>
          <a-descriptions-item label="操作人">{{ runDetail.operator_name || '系统' }}</a-descriptions-item>
          <a-descriptions-item label="进度">{{ Math.round((runDetail.progress ?? 0) * 100) }}%（{{ runDetail.point_done ?? 0 }} / {{ runDetail.point_total ?? 0 }}）</a-descriptions-item>
          <a-descriptions-item label="异常数"><span :class="{ ng: (runDetail.abnormal_count ?? 0) > 0 }">{{ runDetail.abnormal_count ?? 0 }}</span></a-descriptions-item>
          <a-descriptions-item label="说明">{{ runDetail.message || '—' }}</a-descriptions-item>
        </a-descriptions>

        <a-table
          size="small"
          :pagination="false"
          :data-source="runDetail.results ?? []"
          row-key="id"
          :scroll="{ y: 320 }"
          style="margin-top:14px"
          :columns="[
            { title: '时间', key: 'time', width: 96 },
            { title: '点位', dataIndex: 'point_name', width: 120 },
            { title: '动作', key: 'action', width: 100 },
            { title: '结果', key: 'result' },
          ]"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'time'"><span class="mono">{{ fmtTime(record.created_at).slice(11) }}</span></template>
            <template v-else-if="column.key === 'action'">{{ record.action_name || (record.action ? actionNames[record.action] || record.action : '—') }}</template>
            <template v-else-if="column.key === 'result'"><span :class="{ ng: record.abnormal }">{{ fmtResultVal(record) }}</span></template>
          </template>
          <template #emptyText><div class="bz-empty" style="padding:16px">本轮暂无识别记录</div></template>
        </a-table>
      </template>
    </a-spin>
  </a-modal>
</template>

<style scoped>
.rc-filter { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px 16px; padding: 14px 16px; border-bottom: 1px solid rgba(46,211,230,.1); font-size: 13px; color: var(--muted); }
.rc-f { display: flex; align-items: center; gap: 8px; min-width: 0; } .rc-f > span { flex: none; } .rc-f > :deep(.ant-select), .rc-f > :deep(.ant-picker), .rc-f > :deep(.ant-input-affix-wrapper) { flex: 1; min-width: 0; }
.rc-f.w { grid-column: span 2; }
.rc-btns { grid-column: span 6; display: flex; justify-content: flex-end; gap: 8px; }
.ng { color: var(--crit); }
</style>
