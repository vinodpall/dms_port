<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { Modal, message } from 'ant-design-vue'
import { PlusOutlined, SaveOutlined } from '@ant-design/icons-vue'
import { systemApi, type SettingItem, type WhitelistOut } from '@/api/system'
import { ApiError } from '@/api/client'

const loading = ref(false)
const saving = ref(false)
const settings = ref<SettingItem[]>([])
const draft = reactive<Record<string, unknown>>({})

const wlLoading = ref(false)
const whitelist = ref<WhitelistOut[]>([])
const wlOpen = ref(false)
const wlSubmitting = ref(false)
const wlForm = reactive({ cidr: '', remark: '' })

function errMsg(e: unknown, fallback = '操作失败') {
  return e instanceof ApiError ? e.message : (e as Error)?.message || fallback
}

async function loadSettings() {
  loading.value = true
  try {
    const res = await systemApi.getSettings()
    settings.value = res.items ?? []
    for (const item of settings.value) {
      draft[item.key] = item.value
    }
  } catch (e) {
    message.error(errMsg(e, '加载系统设置失败'))
  } finally {
    loading.value = false
  }
}

async function loadWhitelist() {
  wlLoading.value = true
  try {
    whitelist.value = await systemApi.listWhitelist()
  } catch (e) {
    message.error(errMsg(e, '加载 IP 白名单失败'))
  } finally {
    wlLoading.value = false
  }
}

onMounted(() => {
  loadSettings()
  loadWhitelist()
})

async function saveSettings() {
  const items: Record<string, unknown> = {}
  const versions: Record<string, number> = {}
  for (const s of settings.value) {
    if (!s.editable) continue
    if (draft[s.key] !== s.value) {
      items[s.key] = draft[s.key]
      versions[s.key] = s.version
    }
  }
  if (!Object.keys(items).length) {
    message.info('暂无修改项')
    return
  }
  saving.value = true
  try {
    const res = await systemApi.updateSettings({ items, versions })
    settings.value = res.items ?? []
    for (const item of settings.value) draft[item.key] = item.value
    message.success('系统设置已保存')
  } catch (e) {
    message.error(errMsg(e, '保存设置失败'))
  } finally {
    saving.value = false
  }
}

async function submitWhitelist() {
  if (!wlForm.cidr.trim()) {
    message.warning('请输入 IP 或 CIDR 网段')
    return
  }
  wlSubmitting.value = true
  try {
    await systemApi.addWhitelist({ cidr: wlForm.cidr.trim(), remark: wlForm.remark.trim() || null })
    message.success('已添加白名单')
    wlOpen.value = false
    wlForm.cidr = ''
    wlForm.remark = ''
    await loadWhitelist()
  } catch (e) {
    message.error(errMsg(e, '添加白名单失败'))
  } finally {
    wlSubmitting.value = false
  }
}

function removeWhitelist(w: WhitelistOut) {
  Modal.confirm({
    title: `移除白名单「${w.cidr}」？`,
    okText: '移除',
    okType: 'danger',
    cancelText: '取消',
    async onOk() {
      try {
        await systemApi.removeWhitelist(w.id)
        message.success('已移除')
        await loadWhitelist()
      } catch (e) {
        message.error(errMsg(e, '移除失败'))
      }
    },
  })
}

const wlCols = [
  { title: 'CIDR / IP 地址', dataIndex: 'cidr', width: '28%' },
  { title: '备注', dataIndex: 'remark', width: '40%' },
  { title: '添加时间', key: 'created_at', width: '20%' },
  { title: '操作', key: 'op', align: 'right' as const },
]
</script>
<template>
  <div class="pp-head">
    <div><h2>系统设置</h2><p>管理平台运行参数与访问控制 IP 白名单</p></div>
    <div class="r" style="margin-left:auto">
      <a-button type="primary" :loading="saving" @click="saveSettings"><SaveOutlined />保存设置</a-button>
    </div>
  </div>
  <div class="sset-grid">
    <section class="pp-panel">
      <div class="pp-panel-h"><h3>参数配置</h3></div>
      <a-spin :spinning="loading">
        <div class="sset-list">
          <div v-for="item in settings" :key="item.key" class="sset-row">
            <div class="sset-meta">
              <b>{{ item.description || item.key }}</b>
              <small class="mono">{{ item.key }}</small>
            </div>
            <div class="sset-ctrl">
              <a-switch v-if="typeof item.value === 'boolean'" v-model:checked="(draft[item.key] as boolean)" :disabled="!item.editable" />
              <a-input-number v-else-if="typeof item.value === 'number'" v-model:value="(draft[item.key] as number)" :disabled="!item.editable" style="width:180px" />
              <a-input v-else v-model:value="(draft[item.key] as string)" :disabled="!item.editable" style="width:260px" />
            </div>
          </div>
          <div v-if="!settings.length && !loading" class="muted" style="padding:20px;text-align:center">暂无系统设置项</div>
        </div>
      </a-spin>
    </section>

    <section class="pp-panel">
      <div class="pp-panel-h">
        <h3>IP 白名单</h3>
        <a-button size="small" type="primary" style="margin-left:auto" @click="wlOpen = true"><PlusOutlined />添加白名单</a-button>
      </div>
      <a-table :data-source="whitelist" :columns="wlCols" :loading="wlLoading" row-key="id" size="small" :pagination="false" class="pp-table">
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'created_at'">
            <span class="mono">{{ String(record.created_at || '').replace('T', ' ').slice(0, 16) }}</span>
          </template>
          <template v-else-if="column.key === 'op'">
            <a-button type="link" danger size="small" @click="removeWhitelist(record as WhitelistOut)">移除</a-button>
          </template>
        </template>
      </a-table>
    </section>
  </div>

  <a-modal v-model:open="wlOpen" title="添加 IP 白名单" :width="440" :confirm-loading="wlSubmitting" ok-text="添加" @ok="submitWhitelist">
    <a-form layout="vertical" style="margin-top:16px">
      <a-form-item label="IP / CIDR" required>
        <a-input v-model:value="wlForm.cidr" placeholder="如：192.168.1.0/24 或 10.0.0.1" />
      </a-form-item>
      <a-form-item label="备注" style="margin-bottom:0">
        <a-input v-model:value="wlForm.remark" placeholder="用途说明（选填）" />
      </a-form-item>
    </a-form>
  </a-modal>
</template>
<style scoped>
.sset-grid { display: flex; flex-direction: column; gap: 16px; }
.sset-list { display: flex; flex-direction: column; gap: 4px; padding: 4px 12px 12px; }
.sset-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 12px 4px; border-bottom: 1px dashed var(--line); }
.sset-row:last-child { border-bottom: 0; }
.sset-meta { display: flex; flex-direction: column; gap: 2px; }
.sset-meta b { color: var(--title); font-weight: 500; }
.sset-meta small { color: var(--muted); font-size: 12px; }
</style>
