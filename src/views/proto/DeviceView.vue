<script setup lang="ts">
/** 机器人设备管理：设备列表（含详情 / 遥操作）+ 型号管理 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { DashboardOutlined, DatabaseOutlined, AppstoreOutlined, VideoCameraOutlined, AlertOutlined, ApiOutlined } from '@ant-design/icons-vue'
import ModuleShell from '@/components/proto/ModuleShell.vue'
import type { Device, DeviceStatus, DeviceType } from '@/models/device'
import DeviceDash from './device/DeviceDash.vue'
import DeviceList from './device/DeviceList.vue'
import DeviceDetail from './device/DeviceDetail.vue'
import DeviceTeleop from './device/DeviceTeleop.vue'
import DeviceForm from './device/DeviceForm.vue'
import ModelLib from './device/ModelLib.vue'
import DeviceWall from './device/DeviceWall.vue'
import DeviceFaults from './device/DeviceFaults.vue'
import PluginManager from './device/PluginManager.vue'
import { initDeviceStore, teardownDeviceStore } from './device/store'

document.title = '机器人设备管理 · 具身智能训练场'
const MENU = [
  { key: 'dash', label: '设备概览', icon: DashboardOutlined, group: '概览' },
  { key: 'wall', label: '监控大屏', icon: VideoCameraOutlined, group: '概览' },
  { key: 'list', label: '设备列表', icon: DatabaseOutlined, group: '设备' },
  { key: 'models', label: '型号管理', icon: AppstoreOutlined, group: '设备' },
  { key: 'faults', label: '故障登记', icon: AlertOutlined, group: '设备' },
  { key: 'plugins', label: '接入插件', icon: ApiOutlined, group: '设备' },
]
const tab = ref('dash')
const detailRevision = ref(0)
const detailId = ref<string | null>(null)
watch(tab, () => { detailId.value = null })

onMounted(() => {
  initDeviceStore()
})
onBeforeUnmount(teardownDeviceStore)

/* 概览 → 列表（带筛选）/ 详情 */
const preset = ref<{ type?: DeviceType; status?: DeviceStatus; model?: string; area?: string; sceneId?: number; n: number } | null>(null)
const toList = (p: { type?: DeviceType; status?: DeviceStatus; model?: string; area?: string; sceneId?: number }) => {
  preset.value = { ...p, n: (preset.value?.n ?? 0) + 1 }
  tab.value = 'list'
}
const openFromDash = (d: Device) => { tab.value = 'list'; setTimeout(() => { detailId.value = d.id }) }

const teleop = ref<Device | null>(null)
const formOpen = ref(false)
const editing = ref<Device | null>(null)
const add = () => { editing.value = null; formOpen.value = true }
const edit = (d: Device) => { editing.value = d; formOpen.value = true }
</script>

<template>
  <ModuleShell v-model:active="tab" title="机器人设备管理" en="Robot Device" :menu="MENU">
    <DeviceDash v-if="tab === 'dash'" @list="toList" @open="openFromDash" @models="tab = 'models'" />
    <template v-else-if="tab === 'list'">
      <DeviceDetail v-if="detailId" :key="detailRevision" :id="detailId" @back="detailId = null" @teleop="teleop = $event" @edit="edit" />
      <DeviceList v-show="!detailId" :preset="preset" @open="detailId = $event.id" @teleop="teleop = $event" @edit="edit" @add="add" />
    </template>
    <DeviceWall v-else-if="tab === 'wall'" />
    <ModelLib v-else-if="tab === 'models'" />
    <DeviceFaults v-else-if="tab === 'faults'" />
    <PluginManager v-else-if="tab === 'plugins'" />

    <DeviceForm @saved="detailRevision++" v-model:open="formOpen" :device="editing" />
    <DeviceTeleop v-if="teleop" :device="teleop" @exit="teleop = null" />
  </ModuleShell>
</template>
