<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import type { Dayjs } from 'dayjs'
import { message } from 'ant-design-vue'
import { systemApi, type AuditLogDetail, type AuditLogOut } from '@/api/system'
import { fmtTime } from './store'

const f = reactive({
  keyword: '',
  status: '',
  range: null as [Dayjs, Dayjs] | null,
})

const page = ref(1)
const total = ref(0)
const loading = ref(false)
const exporting = ref(false)
const rows = ref<AuditLogOut[]>([])
const detail = ref<AuditLogDetail | null>(null)
const detailLoading = ref(false)

async function loadLogs(p = page.value) {
  loading.value = true
  page.value = p
  try {
    const res = await systemApi.listAuditLogs({
      module: 'biz',
      keyword: f.keyword.trim() || undefined,
      status: f.status || undefined,
      start: f.range?.[0]?.toISOString(),
      end: f.range?.[1]?.toISOString(),
      page: p,
      size: 20,
      sort: '-created_at',
    })
    rows.value = res.items ?? []
    total.value = res.total ?? 0
  } catch (e: any) {
    message.error(e?.message || '加载业务操作日志失败')
  } finally {
    loading.value = false
  }
}

const reset = () => {
  Object.assign(f, { keyword: '', status: '', range: null })
  loadLogs(1)
}

async function openDetail(row: AuditLogOut) {
  detailLoading.value = true
  try {
    detail.value = await systemApi.getAuditDetail(row.id)
  } catch (e: any) {
    message.error(e?.message || '加载日志详情失败')
  } finally {
    detailLoading.value = false
  }
}

async function onExport() {
  exporting.value = true
  try {
    const blob = await systemApi.exportAuditLogs({
      module: 'biz',
      keyword: f.keyword.trim() || undefined,
      status: f.status || undefined,
      start: f.range?.[0]?.toISOString(),
      end: f.range?.[1]?.toISOString(),
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `业务操作日志_${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
    message.success('已导出操作日志')
  } catch (e: any) {
    message.error(e?.message || '导出失败')
  } finally {
    exporting.value = false
  }
}

onMounted(() => loadLogs(1))
</script>

<template>
  <div class="pp-panel">
    <div class="lg-filter">
      <span>关键字</span>
      <a-input v-model:value="f.keyword" allow-clear placeholder="操作人 / 动作 / 目标" style="width:200px" @press-enter="loadLogs(1)" />
      <span>结果</span>
      <a-select
        v-model:value="f.status"
        style="width:110px"
        :options="[
          { value: '', label: '全部' },
          { value: 'success', label: '成功' },
          { value: 'warn', label: '警告' },
          { value: 'failed', label: '失败' },
        ]"
      />
      <span>时间</span>
      <a-range-picker v-model:value="f.range" show-time style="width:330px" />
      <a-button type="primary" @click="loadLogs(1)">查询</a-button>
      <a-button @click="reset">重置</a-button>
      <span style="flex:1" />
      <a-button :loading="exporting" @click="onExport">导出</a-button>
    </div>

    <a-table
      :loading="loading"
      :data-source="rows"
      row-key="id"
      size="middle"
      :pagination="{
        current: page,
        pageSize: 20,
        total,
        size: 'small',
        showTotal: (t: number) => `共 ${t} 条`,
        onChange: (p: number) => loadLogs(p),
      }"
      :columns="[
        { title: '操作用户', dataIndex: 'user_name', width: 110 },
        { title: '地址', key: 'ip', width: 130 },
        { title: '操作类型', key: 'action', width: 140 },
        { title: '目标', dataIndex: 'target_desc', width: 160, ellipsis: true },
        { title: '操作描述', dataIndex: 'summary', ellipsis: true },
        { title: '结果', key: 'ok', width: 88 },
        { title: '操作时间', key: 'time', width: 170 },
        { title: '操作内容', key: 'op', width: 96 },
      ]"
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'ip'"><span class="mono">{{ record.ip || '—' }}</span></template>
        <template v-else-if="column.key === 'time'"><span class="mono">{{ fmtTime(record.created_at) }}</span></template>
        <template v-else-if="column.key === 'action'"><a-tag>{{ record.action }}</a-tag></template>
        <template v-else-if="column.key === 'ok'">
          <a-badge
            :status="record.status === 'success' ? 'success' : record.status === 'warn' ? 'warning' : 'error'"
            :text="record.status === 'success' ? '成功' : record.status === 'warn' ? '警告' : '失败'"
          />
        </template>
        <template v-else-if="column.key === 'op'"><a @click="openDetail(record)">查看详情</a></template>
      </template>
    </a-table>
  </div>

  <a-modal :open="!!detail || detailLoading" title="操作详情" :footer="null" :width="660" @cancel="detail = null">
    <a-spin :spinning="detailLoading">
      <template v-if="detail">
        <a-descriptions :column="2" size="small" bordered style="margin-top:8px">
          <a-descriptions-item label="操作用户">{{ detail.user_name }}（{{ detail.role_name }}）</a-descriptions-item>
          <a-descriptions-item label="IP">{{ detail.ip || '—' }}</a-descriptions-item>
          <a-descriptions-item label="接口">{{ detail.request_method }} {{ detail.request_path }}</a-descriptions-item>
          <a-descriptions-item label="状态码">{{ detail.response_code ?? '—' }}</a-descriptions-item>
        </a-descriptions>
        <h4 class="lg-h">请求数据</h4>
        <pre class="lg-pre">{{ JSON.stringify(detail.request_body ?? {}, null, 2) }}</pre>
        <h4 class="lg-h">附加信息</h4>
        <pre class="lg-pre">{{ JSON.stringify(detail.detail ?? { summary: detail.summary, trace_id: detail.trace_id }, null, 2) }}</pre>
      </template>
    </a-spin>
  </a-modal>
</template>

<style scoped>
.lg-filter { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; padding: 14px 16px; border-bottom: 1px solid rgba(46,211,230,.1); font-size: 13px; color: var(--muted); }
.lg-filter > span:not(:first-child) { margin-left: 8px; }
.lg-h { margin: 14px 0 8px; font-size: 13px; }
.lg-pre { margin: 0; padding: 12px 14px; font: 12px/1.6 var(--mono); color: #9FE6EF; background: #0D1C2F; border: 1px solid rgba(46,211,230,.15); border-radius: 7px; max-height: 240px; overflow: auto; }
</style>
