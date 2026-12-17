<script setup lang="ts">
import { useSession } from '@/stores/session'
/** 插件管理：展示外部接入插件实时心跳状态、支持型号及描述文件（只读 + 离线可移除） */
import { computed, onMounted, ref } from 'vue'
import { Modal, message } from 'ant-design-vue'
import { DeleteOutlined, FileTextOutlined, ApiOutlined, SearchOutlined, ReloadOutlined } from '@ant-design/icons-vue'
import CapTags from '@/components/plugin/CapTags.vue'
import { devicePluginsApi, type PluginDetailOut, type PluginOut } from '@/api/devices'
import type { Capability } from '@/plugins/types'
import { fleet, handleErr, refreshPlugins, removePluginItem } from './store'

const session = useSession()
const kw = ref('')
const st = ref<'all' | 'online' | 'offline'>('all')
const loading = ref(false)

onMounted(() => {
  refreshList()
})

async function refreshList() {
  loading.value = true
  try {
    await refreshPlugins()
  } catch (e) {
    handleErr(e, '加载插件列表失败')
  } finally {
    loading.value = false
  }
}

const fmtTs = (iso?: string | null) => (iso ? iso.replace('T', ' ').slice(0, 19) : '—')

const list = computed(() =>
  fleet.plugins.filter(
    (p) =>
      (st.value === 'all' || (st.value === 'online' ? p.is_online : !p.is_online)) &&
      (!kw.value || `${p.name}${p.plugin_id}${p.vendor ?? ''}`.toLowerCase().includes(kw.value.toLowerCase())),
  ),
)

const stat = computed(() => ({
  all: fleet.plugins.length,
  running: fleet.plugins.filter((p) => p.is_online).length,
  offline: fleet.plugins.filter((p) => !p.is_online).length,
  devs: fleet.plugins.reduce((acc, p) => acc + (p.device_count ?? 0), 0),
}))

const modelsOfPlugin = (pluginId: string) => fleet.models.filter((m) => m.pluginId === pluginId)
const capsOf = (pluginId: string) =>
  [...new Set(modelsOfPlugin(pluginId).flatMap((m) => m.capabilities ?? []))] as Capability[]

const manifestLoading = ref(false)
const detail = ref<PluginDetailOut | null>(null)
const mfOpen = ref(false)
const mfText = computed(() => (detail.value ? JSON.stringify(detail.value, null, 2) : ''))

async function openMf(p: PluginOut) {
  mfOpen.value = true
  detail.value = p as PluginDetailOut
  manifestLoading.value = true
  try {
    detail.value = await devicePluginsApi.get(p.id)
  } catch (e) {
    handleErr(e, '加载插件详情失败')
  } finally {
    manifestLoading.value = false
  }
}

function delPlugin(p: PluginOut) {
  Modal.confirm({
    title: `移除插件「${p.name}」？`,
    content: '仅可移除已离线且无绑定设备的插件记录。',
    okText: '移除',
    okType: 'danger',
    cancelText: '取消',
    onOk: async () => {
      try {
        await removePluginItem(p.id)
        message.success('插件已移除')
      } catch (e) {
        handleErr(e, '移除插件失败')
      }
    },
  })
}
</script>

<template>
  <div class="pm">
    <div class="pm-head">
      <div class="pm-kpi">
        <div><small>已注册插件</small><b class="mono">{{ stat.all }}</b></div>
        <div><small>在线</small><b class="mono ok">{{ stat.running }}</b></div>
        <div><small>离线</small><b class="mono" :class="{ err: stat.offline }">{{ stat.offline }}</b></div>
        <div><small>接入设备</small><b class="mono">{{ stat.devs }}</b></div>
      </div>
      <div class="pm-tool">
        <a-radio-group v-model:value="st" button-style="solid">
          <a-radio-button value="all">全部</a-radio-button>
          <a-radio-button value="online">在线</a-radio-button>
          <a-radio-button value="offline">离线</a-radio-button>
        </a-radio-group>
        <a-input v-model:value="kw" allow-clear placeholder="搜索插件名称 / 标识 / 厂商" style="width: 240px"><template #prefix><SearchOutlined /></template></a-input>
        <a-button :loading="loading" @click="refreshList"><ReloadOutlined />刷新</a-button>
      </div>
    </div>

    <div class="pm-grid">
      <section v-for="p in list" :key="p.id" class="pp-panel pm-card" :style="{ '--sc': p.is_online ? '#45E3A8' : '#8EA6BE' }">
        <div class="pm-top">
          <span class="pm-ic"><ApiOutlined /></span>
          <div class="pm-t"><b>{{ p.name }}</b><small class="mono muted">{{ p.plugin_id }} · v{{ p.version }}</small></div>
          <a-badge class="pm-st" :status="p.is_online ? 'success' : 'default'" :text="p.is_online ? '在线' : '离线'" />
        </div>
        <p class="pm-desc">{{ p.description || '外部接入插件，通过注册时上报 Manifest 描述型号与控制能力。' }}</p>
        <dl class="pm-meta">
          <div><dt>厂商</dt><dd>{{ p.vendor || '—' }}</dd></div>
          <div><dt>SDK / 协议</dt><dd>{{ p.sdk || '—' }}</dd></div>
          <div><dt>描述规范</dt><dd class="mono">schema {{ p.schema_version }}</dd></div>
          <div><dt>绑定型号</dt><dd class="mono">{{ p.model_count }} 个</dd></div>
          <div><dt>关联设备</dt><dd class="mono">{{ p.device_count }} 台</dd></div>
          <div><dt>最近心跳</dt><dd class="mono">{{ fmtTs(p.last_heartbeat_at) }}</dd></div>
        </dl>
        <div class="pm-models"><span class="muted">支持型号</span>
          <template v-if="modelsOfPlugin(p.plugin_id).length">
            <a-tag v-for="m in modelsOfPlugin(p.plugin_id)" :key="m.id" :bordered="false">{{ m.name }}</a-tag>
          </template>
          <span v-else class="faint">共 {{ p.model_count }} 个型号</span>
        </div>
        <CapTags v-if="capsOf(p.plugin_id).length" :caps="capsOf(p.plugin_id)" small :max="7" class="pm-caps" />
        <div class="pm-ops">
          <span class="muted pm-since">注册于 {{ fmtTs(p.registered_at) }}</span>
          <a-button size="small" @click="openMf(p)"><FileTextOutlined />Manifest</a-button>
          <a-tooltip v-if="session.can('robots:model')" :title="p.is_online ? '在线插件不可移除' : p.device_count > 0 ? '仍有绑定设备，不可移除' : ''">
            <a-button size="small" danger :disabled="p.is_online || p.device_count > 0" @click="delPlugin(p)"><DeleteOutlined />移除</a-button>
          </a-tooltip>
        </div>
      </section>
      <a-empty v-if="!list.length && !loading" class="pm-empty" description="暂无注册插件" />
    </div>

    <a-modal v-model:open="mfOpen" :width="780" :title="detail ? `插件 Manifest · ${detail.name}` : '插件详情'" :footer="null">
      <a-spin :spinning="manifestLoading">
        <div class="pm-mfbar">
          <span class="muted">插件标识：<span class="mono">{{ detail?.plugin_id }}</span></span>
          <span class="muted pm-mfhint">外部进程自主上报心跳与模型描述符，平台侧只读监控</span>
        </div>
        <pre class="pm-json mono">{{ mfText }}</pre>
      </a-spin>
    </a-modal>
  </div>
</template>

<style scoped>
.pm-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; margin-bottom: 16px; flex-wrap: wrap; }
.pm-kpi { display: flex; gap: 1px; background: var(--line); border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
.pm-kpi > div { padding: 10px 22px; background: var(--panel-2, #13263f); min-width: 112px; }
.pm-kpi small { display: block; font-size: 12px; color: var(--muted); }
.pm-kpi b { font-size: 22px; font-weight: 600; color: var(--title); } .pm-kpi b.ok { color: #45E3A8; } .pm-kpi b.err { color: #FF6B6B; }
.pm-tool { display: flex; gap: 10px; }
.pm-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(380px, 1fr)); gap: 16px; }
.pm-card { position: relative; display: flex; flex-direction: column; padding: 16px 18px 14px; border-top: 2px solid var(--sc); }
.pm-top { display: flex; align-items: center; gap: 12px; }
.pm-ic { width: 38px; height: 38px; flex: none; display: grid; place-items: center; font-size: 18px; color: var(--sc); background: color-mix(in srgb, var(--sc) 12%, transparent); border-radius: 8px; }
.pm-t { flex: 1; min-width: 0; } .pm-t b { display: block; font-size: 15px; color: var(--title); font-weight: 600; } .pm-t small { font-size: 11.5px; }
.pm-desc { margin: 10px 0 10px; font-size: 12.5px; color: var(--muted); line-height: 1.6; min-height: 40px; }
.pm-meta { margin: 0; display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px 12px; padding: 10px 12px; border-radius: 6px; background: rgba(10,24,42,.45); }
.pm-meta dt { font-size: 11.5px; color: var(--faint); } .pm-meta dd { margin: 1px 0 0; font-size: 12.5px; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pm-models { margin-top: 12px; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 12px; } .pm-models > span:first-child { margin-right: 4px; }
.pm-caps { margin-top: 10px; }
.pm-err { margin-top: 12px; font-size: 12px; }
.pm-ops { margin-top: auto; padding-top: 14px; display: flex; align-items: center; gap: 8px; }
.pm-since { margin-right: auto; font-size: 12px; }
.pm-empty { grid-column: 1 / -1; padding: 60px 0; }
.pm-mfbar { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; } .pm-mfhint { margin-left: auto; font-size: 12px; }
.pm-json { max-height: 520px; overflow: auto; margin: 0; padding: 14px 16px; border-radius: 6px; background: #0a1524; border: 1px solid var(--line); color: #9FE6EF; font-size: 12px; line-height: 1.55; }
</style>
