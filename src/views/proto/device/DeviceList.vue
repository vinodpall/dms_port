<script setup lang="ts">
import { useSession } from '@/stores/session'
/** 设备列表：后端分页筛选 + 维护恢复 + CSV 批量导入导出 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { Modal, message } from 'ant-design-vue'
import {
  PlusOutlined, SearchOutlined, MoreOutlined, DownOutlined,
  ImportOutlined, ExportOutlined, DownloadOutlined, UploadOutlined,
} from '@ant-design/icons-vue'
import { useFitRows } from '@/components/proto/fitRows'
import { devicesApi, type ImportResult } from '@/api/devices'
import {
  STATUSES, STATUS_META, TYPES, TYPE_META,
  canTeleop, hasTeleop, isOnline,
  type Device, type DeviceStatus, type DeviceType,
} from '@/models/device'
import {
  fleet, handleErr, mapDeviceRow, watchFleetStatus, modelOf, removeDevice,
  restoreDeviceItem, sceneAreaOptions, setDeviceMaintenance, triggerCsvDownload, refreshDevices, refreshOverview,
} from './store'

const session = useSession()
const props = defineProps<{ preset?: { type?: DeviceType; status?: DeviceStatus; model?: string; area?: string; sceneId?: number; n: number } | null }>()
const emit = defineEmits<{ open: [Device]; teleop: [Device]; edit: [Device]; add: [] }>()

const f = reactive({
  type: undefined as DeviceType | undefined,
  model: undefined as string | undefined,
  status: undefined as DeviceStatus | undefined,
  sceneId: undefined as number | undefined,
  kw: '',
})

const page = ref(1)
const loading = ref(false)
const listRows = ref<Device[]>([])
const total = ref(0)
const stats = ref<Record<string, number>>({})

const host = ref<HTMLElement>()
const { size: fitPageSize } = useFitRows(host, 64)
const pageSize = computed(() => Math.min(Math.max(fitPageSize.value || 10, 5), 100))

let request = 0
async function fetchList() {
  const current = ++request
  loading.value = true
  try {
    const res = await devicesApi.list({
      keyword: f.kw.trim() || undefined,
      category: f.type,
      model_id: f.model ? Number(f.model) : undefined,
      status: f.status,
      scene_id: f.sceneId,
      page: page.value,
      size: pageSize.value,
    })
    if (request !== current) return
    listRows.value = (res.items ?? []).map(mapDeviceRow)
    total.value = res.total ?? 0
    stats.value = res.stats ?? {}
  } catch (e) {
    if (request === current) handleErr(e, '加载设备列表失败')
  } finally {
    if (request === current) loading.value = false
  }
}

watch(
  () => props.preset?.n,
  () => {
    if (props.preset) {
      Object.assign(f, {
        type: props.preset.type,
        status: props.preset.status,
        model: props.preset.model,
        sceneId: props.preset.sceneId,
        kw: '',
      })
      page.value = 1
      fetchList()
    }
  },
)

watch(() => [f.type, f.model, f.status, f.sceneId], () => {
  page.value = 1
  fetchList()
})

let kwTimer = 0
watch(() => f.kw, () => {
  window.clearTimeout(kwTimer)
  kwTimer = window.setTimeout(() => {
    page.value = 1
    fetchList()
  }, 260)
})

watch(pageSize, () => {
  page.value = 1
  fetchList()
})

watch(() => fleet.devices.map(d => [d.id, d.version]), fetchList)
const stopStatus = watchFleetStatus(() => listRows.value, type => {
  if (type === 'device.status' && f.status) void fetchList()
})
onBeforeUnmount(() => {
  request++
  window.clearTimeout(kwTimer)
  stopStatus()
})

onMounted(() => {
  fetchList()
})

const typeOpts = computed(() => TYPES.map((t) => ({ value: t, label: TYPE_META[t].label })))
const statusOpts = STATUSES.map((s) => ({ value: s, label: STATUS_META[s].label }))
watch(() => f.type, (t) => {
  if (f.model && fleet.models.find((m) => m.id === f.model)?.type !== t && t) f.model = undefined
})
const dirty = computed(() => !!(f.type || f.model || f.status || f.sceneId || f.kw))
const reset = () => {
  Object.assign(f, { type: undefined, model: undefined, status: undefined, sceneId: undefined, kw: '' })
}
const modelOpts = computed(() => fleet.models.filter((m) => !f.type || m.type === f.type).map((m) => ({ value: m.id, label: m.name })))

const onlineCount = computed(() => stats.value.online ?? (dirty.value ? undefined : fleet.devices.filter(isOnline).length))

const columns = [
  { title: '设备', key: 'name', width: '18%' },
  { title: '型号', key: 'model', width: '16%' },
  { title: '状态', key: 'status', width: '14%' },
  { title: '电量', key: 'battery', align: 'right' as const, width: '9%', sorter: (a: Device, b: Device) => a.battery - b.battery },
  { title: '网络地址', key: 'ip', width: '17%' },
  { title: '所属场景 / 区域', dataIndex: 'area', width: '14%' },
  { title: '操作', key: 'op', width: 128, align: 'right' as const },
]
const batColor = (b: number) => (b < 20 ? 'var(--bad)' : b < 40 ? 'var(--warn)' : 'var(--text)')

function del(d: Device) {
  Modal.confirm({
    title: `删除设备「${d.name}」？`,
    content: '删除后该设备的档案与接入信息将一并移除，且不可恢复。',
    okText: '删除',
    okType: 'danger',
    cancelText: '取消',
    onOk: async () => {
      try {
        await removeDevice(d.id)
        message.success('已删除')
        await fetchList()
      } catch (e) {
        handleErr(e, '删除失败')
      }
    },
  })
}

/* ── 转入维护 / 恢复上线 ── */
const maintOpen = ref(false)
const maintDevice = ref<Device | null>(null)
const maintReason = ref('')
const maintBusy = ref(false)

function openMaint(d: Device) {
  maintDevice.value = d
  maintReason.value = ''
  maintOpen.value = true
}

async function submitMaint() {
  if (!maintDevice.value?.numId) return
  maintBusy.value = true
  try {
    await setDeviceMaintenance(maintDevice.value.numId, maintReason.value.trim() || undefined)
    message.success('设备已转入维护状态')
    maintOpen.value = false
    await fetchList()
  } catch (e) {
    handleErr(e, '操作失败')
  } finally {
    maintBusy.value = false
  }
}

async function doRestore(d: Device) {
  if (!d.numId) return
  try {
    await restoreDeviceItem(d.numId)
    message.success('已恢复上线')
    await fetchList()
  } catch (e) {
    handleErr(e, '恢复上线失败')
  }
}

function onMenu(key: string, d: Device) {
  if (key === 'edit') emit('edit', d)
  else if (key === 'maint') openMaint(d)
  else if (key === 'restore') doRestore(d)
  else if (key === 'del') del(d)
}

/* ── CSV 导出 / 批量导入 ── */
const importOpen = ref(false)
const importModelCode = ref<string | undefined>()
const importFile = ref<File | null>(null)
const importBusy = ref(false)
const importResult = ref<ImportResult | null>(null)
const importInput = ref<HTMLInputElement>()

async function doExport() {
  try {
    const blob = await devicesApi.exportCsv({
      keyword: f.kw.trim() || undefined,
      category: f.type,
      model_id: f.model ? Number(f.model) : undefined,
      status: f.status,
      scene_id: f.sceneId,
    })
    triggerCsvDownload(blob, `devices_${new Date().toISOString().slice(0, 10)}.csv`)
    message.success('导出成功')
  } catch (e) {
    handleErr(e, '导出失败')
  }
}

async function downloadTpl() {
  try {
    const blob = await devicesApi.importTemplate(importModelCode.value)
    triggerCsvDownload(blob, `device_import_template${importModelCode.value ? '_' + importModelCode.value : ''}.csv`)
  } catch (e) {
    handleErr(e, '模板下载失败')
  }
}

function openImport() {
  importFile.value = null
  importResult.value = null
  importModelCode.value = fleet.models[0]?.code
  importOpen.value = true
}

function onPickCsv(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0] ?? null
  ;(e.target as HTMLInputElement).value = ''
  importFile.value = file
  importResult.value = null
}

async function runImport(dryRun: boolean) {
  if (!importFile.value) return message.warning('请先选择 CSV 文件')
  importBusy.value = true
  try {
    const res = await devicesApi.importCsv(importFile.value, dryRun)
    importResult.value = res
    if (dryRun) {
      if (!res.errors.length) message.success(`校验通过，共 ${res.total} 行可导入`)
      else message.warning(`校验发现 ${res.errors.length} 处错误，请修正后导入`)
    } else {
      if (!res.errors.length) {
        message.success(`成功导入 ${res.created} 台设备`)
        importOpen.value = false
        await Promise.all([refreshDevices(), refreshOverview(), fetchList()])
      } else {
        message.error(`导入失败：发现 ${res.errors.length} 行错误`)
      }
    }
  } catch (e) {
    handleErr(e, dryRun ? '预检失败' : '导入失败')
  } finally {
    importBusy.value = false
  }
}
</script>

<template>
  <div>
    <div class="pp-head">
      <h2>设备列表</h2>
      <span class="muted dl-count">共 {{ total }} 台<template v-if="onlineCount != null"> · 在线 {{ onlineCount }} 台</template></span>
      <div class="r" style="margin-left:auto; display:flex; gap:8px">
        <a-dropdown><a-button>批量 <DownOutlined /></a-button>
          <template #overlay>
            <a-menu @click="({ key }: { key: string }) => key === 'i' ? openImport() : doExport()">
              <a-menu-item v-if="session.can('robots:operate')" key="i"><ImportOutlined /> 批量导入 (CSV)</a-menu-item>
              <a-menu-item key="e"><ExportOutlined /> 导出列表 (CSV)</a-menu-item>
            </a-menu>
          </template>
        </a-dropdown>
        <a-button v-if="session.can('robots:operate')" type="primary" @click="emit('add')"><PlusOutlined />新增设备</a-button>
      </div>
    </div>

    <section ref="host" class="pp-panel dl-main">
      <div class="pp-filter">
        <a-input v-model:value="f.kw" allow-clear placeholder="名称 / 编号 / 序列号 / IP" style="width: 220px"><template #prefix><SearchOutlined /></template></a-input>
        <a-select v-model:value="f.type" allow-clear placeholder="设备类型" style="width: 130px" :options="typeOpts" />
        <a-select v-model:value="f.model" allow-clear placeholder="型号" style="width: 140px" :options="modelOpts" show-search option-filter-prop="label" />
        <a-select v-model:value="f.status" allow-clear placeholder="状态" style="width: 110px" :options="statusOpts" />
        <a-select v-model:value="f.sceneId" allow-clear placeholder="所属场景" style="width: 160px" :options="sceneAreaOptions" />
        <a v-if="dirty" class="reset" @click="reset">重置</a>
      </div>

      <a-table
        :data-source="listRows"
        :columns="columns"
        :loading="loading"
        row-key="id"
        size="middle"
        :pagination="{ current: page, total, pageSize, showSizeChanger: false, size: 'small', hideOnSinglePage: false }"
        class="pp-table" table-layout="fixed" :scroll="{ x: 900 }"
        :custom-row="(r: Device) => ({ onClick: () => emit('open', r), style: 'cursor:pointer' })"
        @change="(p: any) => { page = p.current || 1; fetchList() }"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'name'">
            <div class="pp-cell"><b :title="record.name">{{ record.name }}</b><small class="mono" :title="[record.code, record.sn].filter(Boolean).join(' · ')">{{ record.code ? record.code + ' · ' : '' }}{{ record.sn }}</small></div>
          </template>
          <template v-else-if="column.key === 'model'">
            <div class="pp-cell"><span class="dl-text" :title="record.modelName || modelOf(record)?.name">{{ record.modelName || modelOf(record)?.name || '—' }}</span><small>{{ record.categoryName || TYPE_META[record.type as DeviceType]?.label }}<template v-if="record.vendor || modelOf(record)"> · {{ record.vendor || modelOf(record)?.vendor }}</template></small></div>
          </template>
          <template v-else-if="column.key === 'status'">
            <div class="pp-cell"><a-badge :status="STATUS_META[record.status as DeviceStatus]?.badge ?? 'default'" :text="STATUS_META[record.status as DeviceStatus]?.label ?? record.status" /><small v-if="record.status === 'offline'">最后在线 {{ record.lastSeen }}</small></div>
          </template>
          <template v-else-if="column.key === 'battery'">
            <span class="mono" :style="{ color: isOnline(record) ? batColor(record.battery) : 'var(--muted)' }">{{ isOnline(record) ? record.battery + '%' : '—' }}</span>
          </template>
          <template v-else-if="column.key === 'ip'">
            <div class="pp-cell"><span class="mono dl-text" :title="record.ip">{{ record.ip }}</span><small v-if="record.publicIp" class="mono">外网 {{ record.publicIp }}</small></div>
          </template>
          <template v-else-if="column.dataIndex === 'area'"><span class="dl-text" :title="record.area">{{ record.area }}</span></template>
          <template v-else-if="column.key === 'op'">
            <div class="pp-op" @click.stop>
              <a-tooltip v-if="hasTeleop(record as Device)" :title="canTeleop(record) ? '' : '设备离线、故障或维护中，暂不可遥操作'">
                <a-button type="link" size="small" :disabled="!canTeleop(record)" @click="emit('teleop', record)">遥操作</a-button>
              </a-tooltip>
              <a-dropdown v-if="session.can('robots:operate')" :trigger="['click']"><a-button type="text" size="small" aria-label="更多操作"><MoreOutlined /></a-button>
                <template #overlay>
                  <a-menu @click="({ key }: { key: string }) => onMenu(key, record)">
                    <a-menu-item key="edit">编辑</a-menu-item>
                    <a-menu-item v-if="record.status !== 'maintenance'" key="maint">转入维护</a-menu-item>
                    <a-menu-item v-else key="restore">恢复上线</a-menu-item>
                    <a-menu-item key="del" danger>删除</a-menu-item>
                  </a-menu>
                </template>
              </a-dropdown>
            </div>
          </template>
        </template>
      </a-table>
    </section>

    <!-- 弹窗：转入维护 -->
    <a-modal v-model:open="maintOpen" :title="`设备转入维护 · ${maintDevice?.name ?? ''}`" :width="420" :confirm-loading="maintBusy" ok-text="确认转入维护" @ok="submitMaint">
      <a-form layout="vertical" style="margin-top: 12px">
        <a-form-item label="维护原因" style="margin-bottom: 0">
          <a-textarea v-model:value="maintReason" :rows="3" placeholder="选填，如：电机检修 / 固件升级" :maxlength="200" />
        </a-form-item>
      </a-form>
    </a-modal>

    <!-- 弹窗：CSV 批量导入 -->
    <a-modal v-model:open="importOpen" title="批量导入设备 (CSV)" :width="680" :footer="null">
      <div style="display:flex;flex-direction:column;gap:14px;margin-top:12px">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <span class="muted" style="font-size:12.5px">模板型号：</span>
          <a-select v-model:value="importModelCode" allow-clear placeholder="通用模板（不含接入参数）" style="width:240px" :options="fleet.models.filter((m) => m.code).map((m) => ({ value: m.code!, label: `${m.name} (${m.code})` }))" />
          <a-button size="small" @click="downloadTpl"><DownloadOutlined /> 下载模板</a-button>
        </div>

        <div style="display:flex;align-items:center;gap:10px;padding:12px 14px;border:1px dashed var(--line-strong);border-radius:8px;background:rgba(46,211,230,.03)">
          <input ref="importInput" type="file" accept=".csv,text/csv" hidden @change="onPickCsv" />
          <a-button @click="importInput?.click()"><UploadOutlined /> 选择 CSV 文件</a-button>
          <span class="mono muted" style="font-size:12px;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
            {{ importFile ? `${importFile.name} (${Math.round(importFile.size / 1024)} KB)` : '尚未选择文件（每次最多 500 台）' }}
          </span>
          <a-button :loading="importBusy" :disabled="!importFile" @click="runImport(true)">试导入校验</a-button>
          <a-button type="primary" :loading="importBusy" :disabled="!importFile" @click="runImport(false)">正式导入</a-button>
        </div>

        <template v-if="importResult">
          <a-alert
            :type="importResult.errors.length ? 'error' : 'success'"
            show-icon
            :message="importResult.errors.length
              ? `${importResult.dry_run ? '校验' : '导入'}未通过：共 ${importResult.total} 行，发现 ${importResult.errors.length} 个错误`
              : `${importResult.dry_run ? '预检通过' : '导入成功'}：共 ${importResult.total} 行${importResult.dry_run ? '（未写入）' : `，新建 ${importResult.created} 台`}`"
          />
          <a-table
            v-if="importResult.errors.length"
            :data-source="importResult.errors"
            row-key="row"
            size="small"
            :pagination="{ pageSize: 6, size: 'small' }"
            :columns="[
              { title: '行号', dataIndex: 'row', width: 70 },
              { title: '序列号', dataIndex: 'sn', width: 140 },
              { title: '错误详情', dataIndex: 'message' },
            ]"
          />
        </template>
      </div>
    </a-modal>
  </div>
</template>

<style scoped>
.dl-main { min-width: 0; }
.dl-count { font-size: 13px; font-variant-numeric: tabular-nums; }
.dl-text { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
