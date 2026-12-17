import { computed, reactive, ref } from 'vue'
import { message } from 'ant-design-vue'
import {
  deviceCategoriesApi,
  deviceModelsApi,
  devicePluginsApi,
  devicesApi,
  type CategoryOut,
  type CommandLogOut,
  type DeviceDescriptorResp,
  type DeviceIn,
  type DeviceLogOut,
  type DeviceOut,
  type DeviceOverviewOut,
  type DeviceUpdateIn,
  type ModelIn,
  type ModelOut,
  type ModelUpdateIn,
  type PluginOut,
} from '@/api/devices'
import { scenesApi, type SceneOut } from '@/api/scenes'
import { wsClient } from '@/api/ws'
import {
  ensure, stateOf, updateDeviceStatus, updatePluginStatus, normalizeDescriptor, registerModelDescriptor,
  hydrateDeviceCommands,
  hydrateDeviceLogs,
  hydrateDeviceState,
  registerDescriptor,
  registerDeviceModel,
  registerPluginMeta,
  runtimeDescriptorOf,
} from '@/plugins/runtime'
import { TYPES, TYPE_META, type Device, type DeviceModel, type DeviceStatus, type DeviceType, type GlyphKey, type TypeMeta } from '@/models/device'

export const fleet = reactive({
  devices: [] as Device[],
  models: [] as DeviceModel[],
  categories: [] as CategoryOut[],
  plugins: [] as PluginOut[],
  scenes: [] as SceneOut[],
})

export const deviceOverview = ref<DeviceOverviewOut | null>(null)
export const deviceLoading = ref(false)
let generation = 0
let unsubGlobalWs: (() => void) | null = null

const CAT_COLORS: Record<string, { color: string; icon: GlyphKey; metrics: TypeMeta['metrics'] }> = {
  quadruped: { color: '#5B9BFF', icon: 'quadruped', metrics: ['battery', 'speed', 'gait', 'latency'] },
  ugv: { color: '#45E3A8', icon: 'ugv', metrics: ['battery', 'speed', 'latency'] },
  uav: { color: '#B48CFF', icon: 'uav', metrics: ['battery', 'speed', 'alt', 'latency'] },
  humanoid: { color: '#2ED3E6', icon: 'humanoid', metrics: ['battery', 'joint', 'latency'] },
  service: { color: '#FF9F6B', icon: 'service', metrics: ['battery', 'latency'] },
}

function fmtIso(iso?: string | null): string {
  if (!iso) return '—'
  return iso.includes('T') ? iso.replace('T', ' ').slice(0, 16) : iso.slice(0, 16)
}

export function mapModelOut(m: ModelOut): DeviceModel {
  const sp = (m.specs ?? {}) as Record<string, any>
  const cams = Array.isArray(sp.cameras)
    ? sp.cameras.map(String)
    : Array.isArray(sp.video)
      ? sp.video.map((v: any) => String(v.label ?? v.key ?? '前视'))
      : []
  return {
    id: String(m.id),
    numId: m.id,
    code: m.code,
    type: m.category,
    categoryName: m.category_name,
    name: m.name,
    vendor: m.vendor || '—',
    protocol: (sp.protocol as DeviceModel['protocol']) || 'SDK',
    cameras: cams,
    image: m.image_url || undefined,
    spec: {
      speed: sp.speed ? String(sp.speed) : '—',
      endurance: sp.endurance ? String(sp.endurance) : '—',
      payload: sp.payload ? String(sp.payload) : '—',
      weight: sp.weight ? String(sp.weight) : '—',
    },
    voltMin: sp.voltMin != null ? Number(sp.voltMin) : undefined,
    voltMax: sp.voltMax != null ? Number(sp.voltMax) : undefined,
    size: sp.size ? String(sp.size) : undefined,
    pluginId: m.plugin_id,
    pluginOnline: m.plugin_online,
    source: m.source,
    capabilities: m.capabilities ?? [],
    override: m.override ?? null,
    deviceCount: m.device_count ?? 0,
    version: m.version,
    tags: m.tags ?? [],
  }
}

export function mapDeviceRow(d: DeviceOut): Device {
  const id = String(d.id)

  const mappedStatus = (['online', 'offline', 'fault', 'maintenance'].includes(d.status)
    ? d.status
    : 'offline') as DeviceStatus

  return {
    id,
    numId: d.id,
    code: d.code,
    sn: d.sn,
    name: d.name,
    type: d.category || 'generic',
    categoryName: d.category_name,
    modelId: String(d.model_id),
    modelNumId: d.model_id,
    modelCode: d.model_code,
    modelName: d.model_name,
    vendor: d.vendor,
    pluginId: d.plugin_id,
    pluginOnline: d.plugin_online,
    capabilities: d.capabilities ?? [],
    status: mappedStatus,
    runStatus: d.run_status,
    mode: d.mode,
    battery: Number(d.battery ?? 0),
    ip: d.ip || '—',
    publicIp: d.ext_ip || undefined,
    cameraIps: d.camera_url ? d.camera_url.split(/[;；]/).map((s) => s.trim()).filter(Boolean) : [],
    area: d.scene_name || d.area || '未分配',
    sceneId: d.scene_id,
    sceneName: d.scene_name,
    firmware: d.firmware || '—',
    commissioned: d.entry_date || (d.created_at ? d.created_at.slice(0, 10) : '—'),
    lastSeen: fmtIso(d.last_seen_at),
    remark: d.remark || undefined,
    version: d.version,
    tm: { speed: 0, latency: 0, x: 0, y: 0, yaw: 0 },
  }
}

function mapDeviceOut(d: DeviceOut): Device {
  const dev = mapDeviceRow(d)
  const { id, status: mappedStatus } = dev
  registerDeviceModel(id, d.model_id)
  updateDeviceStatus(id, mappedStatus)
  if (d.plugin_id && d.plugin_online != null) updatePluginStatus(d.plugin_id, d.plugin_online)
  if (!stateOf(id)) ensure(id, d.model_code || String(d.model_id), {
    online: mappedStatus === 'online' || mappedStatus === 'fault',
    status: d.run_status ?? undefined,
    values: d.battery != null ? { battery: d.battery } : {},
  })

  return dev
}

function syncCategoryRegistry(cats: CategoryOut[]) {
  fleet.categories = cats
  const existingKeys = Object.keys(TYPE_META)
  for (const k of existingKeys) {
    if (!cats.some((c) => c.code === k)) delete TYPE_META[k]
  }
  const ordered = [...cats].sort((a, b) => a.sort_order - b.sort_order)
  for (const c of ordered) {
    const preset = CAT_COLORS[c.code]
    const icon = (['quadruped', 'ugv', 'uav', 'humanoid', 'service', 'generic'].includes(c.icon || '')
      ? c.icon
      : preset?.icon ?? 'generic') as GlyphKey
    TYPE_META[c.code] = {
      label: c.name,
      color: preset?.color ?? '#2ED3E6',
      teleop: true,
      metrics: preset?.metrics ?? ['battery', 'speed', 'latency'],
      icon,
      img: c.icon && (c.icon.startsWith('http') || c.icon.startsWith('data:')) ? c.icon : undefined,
    }
  }
  TYPES.splice(0, TYPES.length, ...ordered.map((c) => c.code))
}

export async function refreshCategories() {
  const cats = await deviceCategoriesApi.list()
  syncCategoryRegistry(cats ?? [])
  return fleet.categories
}

export async function refreshPlugins() {
  const plugins = await devicePluginsApi.list()
  fleet.plugins = plugins ?? []
  for (const p of fleet.plugins) {
    registerPluginMeta(p)
  }
  return fleet.plugins
}

export async function refreshModels() {
  const rows = await deviceModelsApi.list()
  fleet.models = (rows ?? []).map(mapModelOut)
  return fleet.models
}

export async function refreshOverview() {
  deviceOverview.value = await devicesApi.overview()
  return deviceOverview.value
}

export async function refreshScenesList() {
  try {
    const res = await scenesApi.list({ size: 100 })
    fleet.scenes = res.items ?? []
  } catch { /* ignore */ }
  return fleet.scenes
}

export async function refreshDevices() {
  const first = await devicesApi.list({ page: 1, size: 100 })
  const all = [...(first.items ?? [])]
  const totalPages = Math.min(first.pages ?? 1, 5)
  if (totalPages > 1) {
    const rest = await Promise.all(
      Array.from({ length: totalPages - 1 }, (_, i) => devicesApi.list({ page: i + 2, size: 100 })),
    )
    for (const p of rest) {
      if (p.items?.length) all.push(...p.items)
    }
  }
  fleet.devices = all.map(mapDeviceOut)
  return fleet.devices
}

export function watchFleetStatus(rows: () => Device[], onChange: (type: string) => void) {
  return wsClient.subscribe(['device.status', 'device.plugins'], (msg) => {
    const data = msg.data as { id?: number; device_id?: number; status?: DeviceStatus; plugin_id?: string; online?: boolean }
    if (msg.type === 'device.status' && data?.status) {
      const numId = Number(data.id ?? data.device_id)
      const dev = rows().find(x => x.numId === numId)
      if (dev) dev.status = data.status
      updateDeviceStatus(String(numId), data.status)
    } else if (msg.type === 'plugin.status' && data?.plugin_id && data.online != null) {
      updatePluginStatus(data.plugin_id, data.online)
      for (const d of rows()) if (d.pluginId === data.plugin_id) d.pluginOnline = data.online
    } else return
    onChange(msg.type)
  })
}

export function teardownDeviceStore() {
  generation++
  unsubGlobalWs?.()
  unsubGlobalWs = null
}

export async function initDeviceStore() {
  const current = ++generation
  deviceLoading.value = true
  try {
    await Promise.allSettled([
      refreshCategories(),
      refreshPlugins(),
      refreshModels(),
      refreshOverview(),
      refreshScenesList(),
      refreshDevices(),
    ])
    if (current !== generation) return
    if (!unsubGlobalWs) {
      unsubGlobalWs = watchFleetStatus(() => fleet.devices, type => {
        if (type === 'plugin.status') refreshPlugins().catch(() => {})
        refreshOverview().catch(() => {})
      })
    }
  } finally {
    if (current === generation) deviceLoading.value = false
  }
}

export async function loadModelDescriptor(modelNumId: number, raw = false) {
  const resp = await deviceModelsApi.descriptor(modelNumId, raw)
  const mod = fleet.models.find((m) => m.numId === modelNumId)
  if (!raw && resp) {
    const descriptor = normalizeDescriptor(resp, mod?.pluginId ?? '', mod ? { code: mod.code || mod.id, name: mod.name, category: mod.type } : undefined)
    registerModelDescriptor(modelNumId, descriptor)
    return descriptor
  }
  return resp
}

export async function loadDeviceDetailBundle(numId: number) {
  const [detail, descResp, stateResp, cmdPage, logPage] = await Promise.all([
    devicesApi.get(numId),
    devicesApi.descriptor(numId),
    devicesApi.state(numId),
    devicesApi.listCommands(numId, { size: 50 }).catch(() => ({ items: [] as CommandLogOut[] })),
    devicesApi.listLogs(numId, { size: 100 }).catch(() => ({ items: [] as DeviceLogOut[] })),
  ])

  if (detail.id !== numId || descResp?.device_id !== numId || stateResp?.device_id !== numId ||
      descResp.model.id !== detail.model_id) throw new Error('设备或型号信息不一致，请刷新后重试')
  const id = String(detail.id)
  const mapped = mapDeviceOut(detail)
  if (descResp) {
    registerDescriptor(
      id,
      descResp.descriptor,
      descResp.plugin ?? null,
      descResp.model,
    )
  }
  if (stateResp) {
    hydrateDeviceState(id, stateResp)
  }
  hydrateDeviceCommands(id, cmdPage.items ?? [])
  hydrateDeviceLogs(id, logPage.items ?? [])

  const idx = fleet.devices.findIndex((x) => x.numId === detail.id)
  if (idx >= 0) fleet.devices.splice(idx, 1, mapped)
  else fleet.devices.unshift(mapped)

  return { detail, mapped, descResp: descResp as DeviceDescriptorResp | null }
}

/* ── Helpers used across components ── */
export const modelOf = (d: Device) =>
  fleet.models.find((m) => m.id === d.modelId || (d.modelNumId != null && m.numId === d.modelNumId))

export const countOf = (modelId: string) => {
  const m = fleet.models.find((x) => x.id === modelId)
  return m?.deviceCount ?? fleet.devices.filter((d) => d.modelId === modelId).length
}

export const rtOf = (d: Device) => stateOf(d.id)

export const pluginDevices = (pid: string) => fleet.devices.filter((d) => d.pluginId === pid)
export const descriptorForDevice = (d?: Device | null) =>
  runtimeDescriptorOf(d ? d.id : undefined)

/* ── CRUD Mutations backed by APIs ── */
export async function createDeviceItem(data: DeviceIn) {
  const created = await devicesApi.create(data)
  const dev = mapDeviceOut(created)
  fleet.devices.unshift(dev)
  refreshOverview().catch(() => {})
  return dev
}

export async function updateDeviceItem(numId: number, data: DeviceUpdateIn) {
  const updated = await devicesApi.update(numId, data)
  const dev = mapDeviceOut(updated)
  const i = fleet.devices.findIndex((x) => x.numId === numId)
  if (i >= 0) fleet.devices.splice(i, 1, dev)
  refreshOverview().catch(() => {})
  return dev
}

export async function removeDevice(id: string) {
  const numId = Number(id)
  if (numId) await devicesApi.delete(numId)
  fleet.devices = fleet.devices.filter((d) => d.id !== id)
  refreshOverview().catch(() => {})
}

export async function setDeviceMaintenance(numId: number, reason?: string) {
  const updated = await devicesApi.maintenance(numId, reason)
  const dev = mapDeviceOut(updated)
  const i = fleet.devices.findIndex((x) => x.numId === numId)
  if (i >= 0) fleet.devices.splice(i, 1, dev)
  refreshOverview().catch(() => {})
  return dev
}

export async function restoreDeviceItem(numId: number) {
  const updated = await devicesApi.restore(numId)
  const dev = mapDeviceOut(updated)
  const i = fleet.devices.findIndex((x) => x.numId === numId)
  if (i >= 0) fleet.devices.splice(i, 1, dev)
  refreshOverview().catch(() => {})
  return dev
}

export async function createModelItem(data: ModelIn) {
  const created = await deviceModelsApi.create(data)
  const mapped = mapModelOut(created)
  fleet.models.push(mapped)
  refreshCategories().catch(() => {})
  refreshOverview().catch(() => {})
  return mapped
}

export async function updateModelItem(numId: number, data: ModelUpdateIn) {
  const updated = await deviceModelsApi.update(numId, data)
  const mapped = mapModelOut(updated)
  const i = fleet.models.findIndex((x) => x.numId === numId)
  if (i >= 0) fleet.models.splice(i, 1, mapped)
  await Promise.allSettled([loadModelDescriptor(numId), refreshDevices()])
  return mapped
}

export async function removeModel(id: string) {
  const numId = Number(id)
  if (numId) await deviceModelsApi.delete(numId)
  fleet.models = fleet.models.filter((m) => m.id !== id)
  refreshCategories().catch(() => {})
}

export async function createCategoryItem(data: { code: string; name: string; icon?: string | null; sort_order?: number }) {
  await deviceCategoriesApi.create(data)
  await refreshCategories()
}

export async function updateCategoryItem(id: number, data: { name?: string | null; icon?: string | null; sort_order?: number | null }) {
  await deviceCategoriesApi.update(id, data)
  await refreshCategories()
}

export async function removeCategoryItem(id: number) {
  await deviceCategoriesApi.delete(id)
  await refreshCategories()
}

export async function removePluginItem(pluginPk: number) {
  await devicePluginsApi.delete(pluginPk)
  await refreshPlugins()
}

export const typeModelCount = (code: DeviceType) =>
  fleet.categories.find((c) => c.code === code)?.model_count ?? fleet.models.filter((m) => m.type === code).length

export const typeDeviceCount = (code: DeviceType) =>
  fleet.categories.find((c) => c.code === code)?.device_count ?? fleet.devices.filter((d) => d.type === code).length

export const sceneAreas = computed(() => fleet.scenes.map((s) => s.name))
export const sceneAreaOptions = computed(() => fleet.scenes.map((s) => ({ value: s.id, label: s.name })))

export function syncSceneAreaName(oldName: string, newName: string) {
  if (!oldName || oldName === newName) return
  fleet.devices.forEach((d) => {
    if (d.area === oldName) d.area = newName
  })
}

export function triggerCsvDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function handleErr(e: unknown, fallback = '操作失败') {
  const msg = e instanceof Error ? e.message : fallback
  message.error(msg || fallback)
}
