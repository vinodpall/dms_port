<script setup lang="ts">
import { onMounted, reactive, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { SearchOutlined, DownloadOutlined } from '@ant-design/icons-vue'
import { systemApi, type AuditLogDetail, type AuditLogOut, type AuditStats } from '@/api/system'
import { ApiError } from '@/api/client'

const loading = ref(false)
const exporting = ref(false)
const logs = ref<AuditLogOut[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = 15
const stats = ref<AuditStats>({ total: 0, success: 0, warn: 0, failed: 0 })

const filter = reactive({ keyword: '', module: undefined as string | undefined, status: undefined as string | undefined })

const detailOpen = ref(false)
const detailLoading = ref(false)
const detail = ref<AuditLogDetail | null>(null)

const STATUS_META: Record<string, { t: string; c: string }> = {
  success: { t: '成功', c: '#45E3A8' },
  warn: { t: '告警', c: '#FFC15C' },
  failed: { t: '失败', c: '#FF7A7A' },
}

const columns = [
  { title: '时间', key: 'created_at', width: 150 },
  { title: '操作人', key: 'user', width: 130 },
  { title: '模块', dataIndex: 'module', width: 110 },
  { title: '动作', dataIndex: 'action', width: 120 },
  { title: '摘要', dataIndex: 'summary', ellipsis: true },
  { title: '状态', key: 'status', width: 80 },
  { title: 'IP', dataIndex: 'ip', width: 125 },
  { title: '操作', key: 'op', width: 70, align: 'right' as const },
]

function errMsg(e: unknown, fallback = '操作失败') {
  return e instanceof ApiError ? e.message : (e as Error)?.message || fallback
}

async function loadStats() {
  try {
    stats.value = await systemApi.getAuditStats()
  } catch { /* ignore */ }
}

async function loadLogs() {
  loading.value = true
  try {
    const res = await systemApi.listAuditLogs({
      keyword: filter.keyword.trim() || undefined,
      module: filter.module,
      status: filter.status,
      page: page.value,
      size: pageSize,
    })
    logs.value = res.items ?? []
    total.value = res.total ?? 0
  } catch (e) {
    message.error(errMsg(e, '加载审计日志失败'))
  } finally {
    loading.value = false
  }
}

let timer = 0
watch(() => filter.keyword, () => {
  clearTimeout(timer)
  timer = window.setTimeout(() => { page.value = 1; loadLogs() }, 260)
})
watch([() => filter.module, () => filter.status], () => { page.value = 1; loadLogs() })

onMounted(() => {
  loadStats()
  loadLogs()
})

function onTableChange(pag: { current?: number }) {
  if (pag.current && pag.current !== page.value) {
    page.value = pag.current
    loadLogs()
  }
}

async function openDetail(row: AuditLogOut) {
  detailOpen.value = true
  detailLoading.value = true
  detail.value = null
  try {
    detail.value = await systemApi.getAuditDetail(row.id)
  } catch (e) {
    message.error(errMsg(e, '加载详情失败'))
  } finally {
    detailLoading.value = false
  }
}

async function exportCsv() {
  exporting.value = true
  try {
    const blob = await systemApi.exportAuditLogs({
      keyword: filter.keyword.trim() || undefined,
      module: filter.module,
      status: filter.status,
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
    message.success('导出已开始')
  } catch (e) {
    message.error(errMsg(e, '导出失败'))
  } finally {
    exporting.value = false
  }
}
</script>
<template>
  <div class="pp-head">
    <h2>审计日志</h2>
    <div class="r" style="margin-left:auto">
      <a-button :loading="exporting" @click="exportCsv"><DownloadOutlined />导出 CSV</a-button>
    </div>
  </div>
  <div class="au-kpis">
    <div class="au-kpi"><small>总记录</small><b>{{ stats.total }}</b></div>
    <div class="au-kpi"><small>成功</small><b style="color: var(--ok)">{{ stats.success }}</b></div>
    <div class="au-kpi"><small>告警</small><b style="color: var(--warn)">{{ stats.warn }}</b></div>
    <div class="au-kpi"><small>失败</small><b style="color: var(--crit)">{{ stats.failed }}</b></div>
  </div>
  <section class="pp-panel">
    <div class="pp-filter">
      <a-input v-model:value="filter.keyword" allow-clear placeholder="关键字 / 操作人 / 目标" style="width: 220px"><template #prefix><SearchOutlined /></template></a-input>
      <a-select v-model:value="filter.status" allow-clear placeholder="状态" style="width: 110px" :options="[{ value: 'success', label: '成功' }, { value: 'warn', label: '告警' }, { value: 'failed', label: '失败' }]" />
      <a v-if="filter.keyword || filter.module || filter.status" class="reset" @click="filter.keyword = ''; filter.module = undefined; filter.status = undefined">重置</a>
      <span class="sum">共<b>{{ total }}</b>条日志</span>
    </div>
    <a-table
      :data-source="logs"
      :columns="columns"
      :loading="loading"
      row-key="id"
      size="small"
      class="pp-table"
      :pagination="{ current: page, total, pageSize, showSizeChanger: false, size: 'small' }"
      @change="onTableChange"
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'created_at'">
          <span class="mono">{{ String(record.created_at || '').replace('T', ' ').slice(0, 19) }}</span>
        </template>
        <template v-else-if="column.key === 'user'">
          <div class="pp-cell"><b>{{ record.user_name }}</b><small>{{ record.role_name }}</small></div>
        </template>
        <template v-else-if="column.key === 'status'">
          <span :style="{ color: STATUS_META[record.status]?.c ?? '#8EA6BE' }">{{ STATUS_META[record.status]?.t ?? record.status }}</span>
        </template>
        <template v-else-if="column.key === 'op'">
          <a-button type="link" size="small" @click="openDetail(record as AuditLogOut)">详情</a-button>
        </template>
      </template>
    </a-table>
  </section>
  <a-modal v-model:open="detailOpen" title="审计日志详情" :width="640" :footer="null">
    <a-spin :spinning="detailLoading">
      <div v-if="detail" class="au-detail">
        <div><span>追踪 ID：</span><code class="mono">{{ detail.trace_id }}</code></div>
        <div><span>操作人：</span>{{ detail.user_name }}（{{ detail.role_name }}）</div>
        <div><span>模块 / 动作：</span>{{ detail.module }} / {{ detail.action }}</div>
        <div><span>目标：</span>{{ detail.target_desc || detail.target_id || '-' }}</div>
        <div><span>摘要：</span>{{ detail.summary || '-' }}</div>
        <div><span>IP / 时间：</span>{{ detail.ip || '-' }} · {{ detail.created_at?.replace('T', ' ').slice(0, 19) }}</div>
        <pre v-if="detail.detail" class="au-json">{{ JSON.stringify(detail.detail, null, 2) }}</pre>
      </div>
    </a-spin>
  </a-modal>
</template>
<style scoped>
.au-kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 12px; }
.au-kpi { padding: 10px 14px; background: var(--surface); border: 1px solid var(--line); border-radius: 6px; display: flex; flex-direction: column; gap: 2px; }
.au-kpi small { font-size: 12px; color: var(--muted); }
.au-kpi b { font-size: 20px; font-family: var(--mono); color: var(--title); }
.au-detail { display: flex; flex-direction: column; gap: 8px; margin-top: 12px; font-size: 13px; }
.au-detail span { color: var(--muted); }
.au-json { margin-top: 8px; padding: 10px; max-height: 280px; overflow: auto; background: var(--code-bg); color: var(--code-text); border-radius: 6px; font-size: 12px; }
</style>
