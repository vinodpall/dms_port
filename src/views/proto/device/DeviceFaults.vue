<script setup lang="ts">
/** 故障登记：设备故障筛选、上报、接单、解决与恢复上线 */
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { Modal, message } from 'ant-design-vue'
import { PlusOutlined, SearchOutlined } from '@ant-design/icons-vue'
import { useFitRows } from '@/components/proto/fitRows'
import { deviceFaultsApi, type FaultOut } from '@/api/devices'
import { fleet, handleErr, refreshDevices, refreshOverview } from './store'

const loading = ref(false)
const rows = ref<FaultOut[]>([])
const total = ref(0)
const stats = ref<Record<string, number>>({})
const page = ref(1)

const host = ref<HTMLElement>()
const { size: fitSize } = useFitRows(host, 60)
const pageSize = computed(() => Math.min(Math.max(fitSize.value || 10, 5), 100))

const f = reactive({
  status: undefined as string | undefined,
  level: undefined as string | undefined,
  source: undefined as string | undefined,
  deviceId: undefined as number | undefined,
  kw: '',
})

const STATUS_META: Record<string, { label: string; color: string }> = {
  open: { label: '待处理', color: 'error' },
  processing: { label: '处理中', color: 'processing' },
  resolved: { label: '已解决', color: 'success' },
}
const LEVEL_META: Record<string, { label: string; color: string }> = {
  minor: { label: '轻微', color: 'default' },
  major: { label: '重要', color: 'warning' },
  critical: { label: '严重', color: 'red' },
}

const fmtTs = (v?: string | null) => (v ? v.replace('T', ' ').slice(0, 16) : '—')

async function fetchFaults() {
  loading.value = true
  try {
    const res = await deviceFaultsApi.list({
      status: f.status,
      level: f.level,
      source: f.source,
      device_id: f.deviceId,
      keyword: f.kw.trim() || undefined,
      page: page.value,
      size: pageSize.value,
      sort: '-created_at',
    })
    rows.value = res.items ?? []
    total.value = res.total ?? 0
    stats.value = res.stats ?? {}
  } catch (e) {
    handleErr(e, '加载故障列表失败')
  } finally {
    loading.value = false
  }
}

watch(() => [f.status, f.level, f.source, f.deviceId], () => {
  page.value = 1
  fetchFaults()
})

let kwTimer = 0
watch(() => f.kw, () => {
  window.clearTimeout(kwTimer)
  kwTimer = window.setTimeout(() => {
    page.value = 1
    fetchFaults()
  }, 260)
})

watch(pageSize, () => {
  page.value = 1
  fetchFaults()
})

onMounted(() => {
  fetchFaults()
})

/* ── 新增故障登记 ── */
const addOpen = ref(false)
const addBusy = ref(false)
const addFormRef = ref()
const addForm = reactive({
  device_id: undefined as number | undefined,
  title: '',
  level: 'major' as 'minor' | 'major' | 'critical',
  description: '',
  to_maintenance: false,
})

function openAdd() {
  Object.assign(addForm, { device_id: undefined, title: '', level: 'major', description: '', to_maintenance: false })
  addOpen.value = true
  addFormRef.value?.clearValidate()
}

async function submitAdd() {
  await addFormRef.value.validate()
  addBusy.value = true
  try {
    await deviceFaultsApi.create({
      device_id: addForm.device_id!,
      title: addForm.title.trim(),
      level: addForm.level,
      description: addForm.description.trim() || null,
      to_maintenance: addForm.to_maintenance,
    })
    message.success('故障已登记')
    addOpen.value = false
    await fetchFaults()
    if (addForm.to_maintenance) {
      refreshDevices().catch(() => {})
      refreshOverview().catch(() => {})
    }
  } catch (e) {
    handleErr(e, '登记故障失败')
  } finally {
    addBusy.value = false
  }
}

/* ── 详情 & 处理 ── */
const detailOpen = ref(false)
const detail = ref<FaultOut | null>(null)
async function openDetail(row: FaultOut) {
  detail.value = row
  detailOpen.value = true
  try {
    detail.value = await deviceFaultsApi.get(row.id)
  } catch { /* fallback to row */ }
}

async function doHandle(row: FaultOut) {
  try {
    const updated = await deviceFaultsApi.handle(row.id)
    message.success('已接单处理')
    if (detail.value?.id === row.id) detail.value = updated
    await fetchFaults()
  } catch (e) {
    handleErr(e, '接单失败')
  }
}

const resolveOpen = ref(false)
const resolveBusy = ref(false)
const resolveTarget = ref<FaultOut | null>(null)
const resolveForm = reactive({ resolution: '', handler: '', restore: false })

function openResolve(row: FaultOut) {
  resolveTarget.value = row
  resolveForm.resolution = ''
  resolveForm.handler = row.handler || ''
  resolveForm.restore = row.device_status === 'maintenance'
  resolveOpen.value = true
}

async function submitResolve() {
  if (!resolveTarget.value) return
  if (!resolveForm.resolution.trim()) return message.warning('请填写处理结果说明')
  resolveBusy.value = true
  try {
    const updated = await deviceFaultsApi.resolve(resolveTarget.value.id, {
      resolution: resolveForm.resolution.trim(),
      handler: resolveForm.handler.trim() || null,
      restore: resolveForm.restore,
    })
    message.success('故障已标记解决')
    resolveOpen.value = false
    if (detail.value?.id === updated.id) detail.value = updated
    await fetchFaults()
    if (resolveForm.restore) {
      refreshDevices().catch(() => {})
      refreshOverview().catch(() => {})
    }
  } catch (e) {
    handleErr(e, '提交解决结果失败')
  } finally {
    resolveBusy.value = false
  }
}

function delFault(row: FaultOut) {
  Modal.confirm({
    title: `删除故障单 ${row.code}？`,
    content: '仅支持删除人工登记的故障记录。',
    okText: '删除',
    okType: 'danger',
    cancelText: '取消',
    onOk: async () => {
      try {
        await deviceFaultsApi.delete(row.id)
        message.success('已删除')
        if (detail.value?.id === row.id) detailOpen.value = false
        await fetchFaults()
      } catch (e) {
        handleErr(e, '删除失败')
      }
    },
  })
}
</script>

<template>
  <div>
    <div class="pp-head">
      <div>
        <h2>故障登记</h2>
        <p>设备异常自动告警与人工故障工单闭环（待处理 {{ stats.open ?? 0 }} · 处理中 {{ stats.processing ?? 0 }} · 已解决 {{ stats.resolved ?? 0 }}）</p>
      </div>
      <div class="r" style="margin-left:auto">
        <a-button type="primary" @click="openAdd"><PlusOutlined />新增故障登记</a-button>
      </div>
    </div>

    <section ref="host" class="pp-panel">
      <div class="pp-filter">
        <a-input v-model:value="f.kw" allow-clear placeholder="工单号 / 故障现象 / 设备名" style="width: 220px"><template #prefix><SearchOutlined /></template></a-input>
        <a-radio-group v-model:value="f.status" size="small" button-style="solid">
          <a-radio-button :value="undefined">全部</a-radio-button>
          <a-radio-button value="open">待处理 ({{ stats.open ?? 0 }})</a-radio-button>
          <a-radio-button value="processing">处理中 ({{ stats.processing ?? 0 }})</a-radio-button>
          <a-radio-button value="resolved">已解决 ({{ stats.resolved ?? 0 }})</a-radio-button>
        </a-radio-group>
        <a-select v-model:value="f.level" allow-clear placeholder="级别" style="width: 110px" :options="[{ value: 'minor', label: '轻微' }, { value: 'major', label: '重要' }, { value: 'critical', label: '严重' }]" />
        <a-select v-model:value="f.source" allow-clear placeholder="来源" style="width: 110px" :options="[{ value: 'manual', label: '人工登记' }, { value: 'auto', label: '自动上报' }]" />
        <a-select
          v-model:value="f.deviceId"
          allow-clear
          show-search
          option-filter-prop="label"
          placeholder="筛选设备"
          style="width: 180px"
          :options="fleet.devices.filter((d) => d.numId).map((d) => ({ value: d.numId!, label: `${d.name} (${d.code || d.sn})` }))"
        />
        <span class="sum">共<b>{{ total }}</b>条</span>
      </div>

      <a-table
        :data-source="rows"
        :loading="loading"
        row-key="id"
        size="middle"
        class="pp-table"
        :pagination="{ current: page, total, pageSize, showSizeChanger: false, size: 'small' }"
        :custom-row="(r: FaultOut) => ({ onClick: () => openDetail(r), style: 'cursor:pointer' })"
        :columns="[
          { title: '工单号 / 设备', key: 'code', width: '18%' },
          { title: '故障现象', dataIndex: 'title', ellipsis: true },
          { title: '级别', key: 'level', width: '9%' },
          { title: '来源', key: 'source', width: '10%' },
          { title: '状态', key: 'status', width: '11%' },
          { title: '发生时间', key: 'at', width: '15%' },
          { title: '处理人', dataIndex: 'handler', width: '10%' },
          { title: '操作', key: 'op', align: 'right' as const, width: 170 },
        ]"
        @change="(p: any) => { page = p.current || 1; fetchFaults() }"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'code'">
            <div class="pp-cell"><b class="mono">{{ record.code }}</b><small>{{ record.device_name || `#${record.device_id}` }}</small></div>
          </template>
          <template v-else-if="column.key === 'level'">
            <a-tag :color="LEVEL_META[record.level]?.color ?? 'default'">{{ LEVEL_META[record.level]?.label ?? record.level }}</a-tag>
          </template>
          <template v-else-if="column.key === 'source'">
            <span>{{ record.source === 'manual' ? '人工登记' : '自动上报' }}</span>
          </template>
          <template v-else-if="column.key === 'status'">
            <a-tag :color="STATUS_META[record.status]?.color ?? 'default'">{{ STATUS_META[record.status]?.label ?? record.status }}</a-tag>
          </template>
          <template v-else-if="column.key === 'at'">
            <span class="mono muted">{{ fmtTs(record.occurred_at || record.created_at) }}</span>
          </template>
          <template v-else-if="column.key === 'op'">
            <div class="pp-op" @click.stop>
              <a-button v-if="record.status === 'open'" type="link" size="small" @click="doHandle(record)">接单</a-button>
              <a-button v-if="record.status !== 'resolved'" type="link" size="small" @click="openResolve(record)">解决</a-button>
              <a-button v-if="record.source === 'manual'" type="link" size="small" danger @click="delFault(record)">删除</a-button>
            </div>
          </template>
        </template>
      </a-table>
    </section>

    <!-- 弹窗：新增故障登记 -->
    <a-modal v-model:open="addOpen" title="新增故障登记" :width="500" :confirm-loading="addBusy" ok-text="提交登记" @ok="submitAdd">
      <a-form ref="addFormRef" :model="addForm" layout="vertical" style="margin-top: 12px">
        <a-form-item label="故障设备" name="device_id" :rules="[{ required: true, message: '请选择设备' }]">
          <a-select
            v-model:value="addForm.device_id"
            show-search
            option-filter-prop="label"
            placeholder="选择设备"
            :options="fleet.devices.filter((d) => d.numId).map((d) => ({ value: d.numId!, label: `${d.name} (${d.sn})` }))"
          />
        </a-form-item>
        <a-row :gutter="14">
          <a-col :span="16">
            <a-form-item label="故障现象" name="title" :rules="[{ required: true, message: '请输入故障现象' }]">
              <a-input v-model:value="addForm.title" :maxlength="128" placeholder="简述故障现象" />
            </a-form-item>
          </a-col>
          <a-col :span="8">
            <a-form-item label="故障级别" name="level">
              <a-select v-model:value="addForm.level" :options="[{ value: 'minor', label: '轻微' }, { value: 'major', label: '重要' }, { value: 'critical', label: '严重' }]" />
            </a-form-item>
          </a-col>
        </a-row>
        <a-form-item label="详细描述">
          <a-textarea v-model:value="addForm.description" :rows="3" :maxlength="1000" placeholder="排查信息、告警码等补充说明" />
        </a-form-item>
        <a-form-item style="margin-bottom: 0">
          <a-checkbox v-model:checked="addForm.to_maintenance">同时将设备转入「维护中」状态</a-checkbox>
        </a-form-item>
      </a-form>
    </a-modal>

    <!-- 弹窗：解决故障 -->
    <a-modal v-model:open="resolveOpen" :title="`解决故障 · ${resolveTarget?.code ?? ''}`" :width="480" :confirm-loading="resolveBusy" ok-text="确认已解决" @ok="submitResolve">
      <a-form layout="vertical" style="margin-top: 12px">
        <a-form-item label="处理人"><a-input v-model:value="resolveForm.handler" :maxlength="64" placeholder="选填，默认当前账号" /></a-form-item>
        <a-form-item label="处理结果说明" required><a-textarea v-model:value="resolveForm.resolution" :rows="3" :maxlength="1000" placeholder="请输入故障原因及维修结论" /></a-form-item>
        <a-form-item style="margin-bottom: 0">
          <a-checkbox v-model:checked="resolveForm.restore">若设备处于「维护中」，解决后同步恢复上线</a-checkbox>
        </a-form-item>
      </a-form>
    </a-modal>

    <!-- 抽屉：故障详情 -->
    <a-drawer v-model:open="detailOpen" :title="detail ? `故障单 · ${detail.code}` : '故障详情'" :width="520">
      <template v-if="detail">
        <a-descriptions :column="1" size="small" bordered>
          <a-descriptions-item label="设备">{{ detail.device_name || `#${detail.device_id}` }} ({{ detail.device_code || '—' }})</a-descriptions-item>
          <a-descriptions-item label="故障现象">{{ detail.title }}</a-descriptions-item>
          <a-descriptions-item label="状态">{{ STATUS_META[detail.status]?.label ?? detail.status }}</a-descriptions-item>
          <a-descriptions-item label="级别">{{ LEVEL_META[detail.level]?.label ?? detail.level }}</a-descriptions-item>
          <a-descriptions-item label="来源">{{ detail.source === 'manual' ? '人工登记' : '自动上报' }}</a-descriptions-item>
          <a-descriptions-item label="上报人">{{ detail.reported_by_name || '—' }}</a-descriptions-item>
          <a-descriptions-item label="发生时间"><span class="mono">{{ fmtTs(detail.occurred_at || detail.created_at) }}</span></a-descriptions-item>
          <a-descriptions-item label="描述">{{ detail.description || '—' }}</a-descriptions-item>
          <a-descriptions-item label="处理人">{{ detail.handler || '—' }}</a-descriptions-item>
          <a-descriptions-item label="处理结果">{{ detail.resolution || '—' }}</a-descriptions-item>
          <a-descriptions-item label="解决时间"><span class="mono">{{ fmtTs(detail.resolved_at) }}</span></a-descriptions-item>
        </a-descriptions>
        <div style="display:flex;gap:8px;margin-top:16px">
          <a-button v-if="detail.status === 'open'" type="primary" @click="doHandle(detail)">接单处理</a-button>
          <a-button v-if="detail.status !== 'resolved'" type="primary" @click="openResolve(detail)">标记解决</a-button>
          <a-button v-if="detail.source === 'manual'" danger @click="delFault(detail)">删除记录</a-button>
        </div>
      </template>
    </a-drawer>
  </div>
</template>
