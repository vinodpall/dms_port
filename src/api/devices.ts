import { api } from './client'
import type { PageResult } from './system'
import type { Descriptor } from '@/plugins/types'

export interface CategoryOut {
  id: number
  code: string
  name: string
  icon?: string | null
  sort_order: number
  is_builtin: boolean
  model_count: number
  device_count: number
}

export interface CategoryIn {
  code: string
  name: string
  icon?: string | null
  sort_order?: number
}

export interface CategoryUpdateIn {
  name?: string | null
  icon?: string | null
  sort_order?: number | null
}

export interface PluginOut {
  id: number
  plugin_id: string
  name: string
  vendor?: string | null
  version: string
  sdk?: string | null
  description?: string | null
  schema_version: string
  is_online: boolean
  last_heartbeat_at?: string | null
  registered_at?: string | null
  model_count: number
  device_count: number
}

export interface PluginDetailOut extends PluginOut {
  manifest?: Record<string, unknown> | null
  models?: ModelOut[]
  [k: string]: unknown
}

export interface ModelOverride {
  hidden_controls?: string[]
  hidden_telemetry?: string[]
  labels?: Record<string, string>
  warn?: Record<string, string | null>
}

export interface ModelOut {
  id: number
  code: string
  name: string
  category: string
  category_name?: string | null
  vendor?: string | null
  tags: string[]
  specs: Record<string, unknown>
  image_url?: string | null
  plugin_id?: string | null
  plugin_online?: boolean | null
  source: string
  capabilities: string[]
  override?: ModelOverride | null
  device_count: number
  version: number
  created_at?: string | null
}

export interface ModelIn {
  code: string
  name: string
  category: string
  vendor?: string | null
  tags?: string[]
  specs?: Record<string, unknown>
  image_url?: string | null
}

export interface ModelUpdateIn {
  name?: string | null
  category?: string | null
  vendor?: string | null
  tags?: string[] | null
  specs?: Record<string, unknown> | null
  image_url?: string | null
  override?: ModelOverride | null
  version?: number | null
}

export interface DeviceOut {
  id: number
  code: string
  name: string
  sn: string
  model_id: number
  model_code?: string | null
  model_name?: string | null
  category?: string | null
  category_name?: string | null
  vendor?: string | null
  plugin_id?: string | null
  plugin_online?: boolean | null
  capabilities: string[]
  area?: string | null
  scene_id?: number | null
  scene_name?: string | null
  ip?: string | null
  ext_ip?: string | null
  camera_url?: string | null
  firmware?: string | null
  entry_date?: string | null
  remark?: string | null
  status: string
  run_status?: string | null
  mode?: string | null
  battery?: number | null
  last_seen_at?: string | null
  version: number
  created_at?: string | null
}

export interface DeviceDetailOut extends DeviceOut {
  connection: Record<string, unknown>
}

export interface DevicePage extends PageResult<DeviceOut> {
  stats?: Record<string, number>
}

export interface DeviceIn {
  name: string
  sn: string
  model_id: number
  area?: string | null
  scene_id?: number | null
  ip?: string | null
  ext_ip?: string | null
  camera_url?: string | null
  firmware?: string | null
  entry_date?: string | null
  remark?: string | null
  connection?: Record<string, unknown>
}

export interface DeviceUpdateIn {
  name?: string | null
  sn?: string | null
  model_id?: number | null
  area?: string | null
  scene_id?: number | null
  ip?: string | null
  ext_ip?: string | null
  camera_url?: string | null
  firmware?: string | null
  entry_date?: string | null
  remark?: string | null
  connection?: Record<string, unknown> | null
  version?: number | null
}

export interface DeviceListParams {
  keyword?: string
  category?: string
  model_id?: number
  status?: string
  plugin_id?: string
  capability?: string
  scene_id?: number
  unassigned?: boolean
  page?: number
  size?: number
  sort?: string
}

export interface DeviceOverviewOut {
  total: number
  by_status: Record<string, number>
  by_category: { category: string; name: string; count: number }[]
  by_model: { id: number; code: string; name: string; category: string; count: number }[]
  model_count: number
  plugin_count: number
  plugin_online: number
  pending: DeviceOut[]
  recent: { id: number; code: string; name: string; status: string; created_at?: string | null }[]
}

export interface DeviceDescriptorResp {
  device_id: number
  code: string
  model: {
    id: number
    code: string
    name: string
    category: string
    category_name?: string | null
    vendor?: string | null
    specs?: Record<string, unknown> | null
    image_url?: string | null
  }
  plugin?: {
    plugin_id: string
    name: string
    version: string
    sdk?: string | null
    online: boolean
    schema_version?: string
  } | null
  descriptor: Partial<Descriptor> & Record<string, unknown>
}

export interface DeviceStatePayload {
  ts?: number
  online?: boolean
  status?: string
  mode?: string
  values?: Record<string, unknown>
  controls?: Record<string, unknown>
  faults?: { code: string; level: string; message: string }[]
  nav?: Record<string, unknown> | null
  task?: Record<string, unknown> | null
  deviceId?: string
}

export interface DeviceStateResp {
  device_id: number
  code: string
  status: string
  state: DeviceStatePayload | null
  teleop: { user_id?: number; username?: string; name?: string } | string | null
}

export interface CommandIn {
  control: string
  params?: Record<string, unknown>
}

export interface CommandAccepted {
  request_id: string
  accepted: boolean
  timeout_ms: number
}

export interface CommandLogOut {
  id: number
  request_id: string
  device_id: number
  control: string
  control_label?: string | null
  params?: Record<string, unknown> | null
  is_danger: boolean
  operator_id?: number | null
  operator_name?: string | null
  status: string
  message?: string | null
  cost_ms?: number | null
  created_at?: string | null
  finished_at?: string | null
}

export interface DeviceLogOut {
  id: number
  device_id: number
  kind: string
  level: string
  code?: string | null
  message: string
  ts?: string | null
}

export interface TelemetryHistoryOut {
  device_id: number
  key: string
  points: [number, number][]
}

export interface ImportResult {
  total: number
  created: number
  errors: { row: number; sn?: string; message: string }[]
  dry_run: boolean
}

export interface FaultOut {
  id: number
  code: string
  device_id: number
  device_code?: string | null
  device_name?: string | null
  device_status?: string | null
  source: 'manual' | 'auto' | string
  level: 'minor' | 'major' | 'critical' | string
  title: string
  description?: string | null
  occurred_at?: string | null
  status: 'open' | 'processing' | 'resolved' | string
  reported_by_name?: string | null
  handler?: string | null
  resolution?: string | null
  resolved_at?: string | null
  created_at?: string | null
}

export interface FaultPage extends PageResult<FaultOut> {
  stats?: Record<string, number>
}

export interface FaultIn {
  device_id: number
  title: string
  level?: 'minor' | 'major' | 'critical'
  description?: string | null
  occurred_at?: string | null
  to_maintenance?: boolean
}

export interface FaultResolveIn {
  resolution: string
  handler?: string | null
  restore?: boolean
}

export const deviceCategoriesApi = {
  list: () => api.get<CategoryOut[]>('/device-categories'),
  create: (data: CategoryIn) => api.post<CategoryOut>('/device-categories', data),
  update: (categoryId: number, data: CategoryUpdateIn) => api.put<CategoryOut>(`/device-categories/${categoryId}`, data),
  delete: (categoryId: number) => api.del<null>(`/device-categories/${categoryId}`),
}

export const devicePluginsApi = {
  list: () => api.get<PluginOut[]>('/device-plugins'),
  get: (pluginPk: number) => api.get<PluginDetailOut>(`/device-plugins/${pluginPk}`),
  delete: (pluginPk: number) => api.del<null>(`/device-plugins/${pluginPk}`),
}

export const deviceModelsApi = {
  list: (params?: { keyword?: string; category?: string; plugin_id?: string }) =>
    api.get<ModelOut[]>('/device-models', params as Record<string, unknown>),
  create: (data: ModelIn) => api.post<ModelOut>('/device-models', data),
  get: (modelId: number) => api.get<ModelOut>(`/device-models/${modelId}`),
  update: (modelId: number, data: ModelUpdateIn) => api.put<ModelOut>(`/device-models/${modelId}`, data),
  delete: (modelId: number) => api.del<null>(`/device-models/${modelId}`),
  descriptor: (modelId: number, raw = false) =>
    api.get<Record<string, unknown>>(`/device-models/${modelId}/descriptor`, raw ? { raw: true } : undefined),
}

export const devicesApi = {
  overview: () => api.get<DeviceOverviewOut>('/devices/overview'),
  exportCsv: (params?: Omit<DeviceListParams, 'page' | 'size' | 'sort'>) =>
    api.download('/devices/export', params as Record<string, unknown>),
  importTemplate: (modelCode?: string) =>
    api.download('/devices/import-template', modelCode ? { model_code: modelCode } : undefined),
  importCsv: (file: File, dryRun = false) => {
    const fd = new FormData()
    fd.append('file', file)
    return api.upload<ImportResult>('/devices/import', fd, dryRun ? { dry_run: true } : undefined)
  },
  list: (params?: DeviceListParams) => api.get<DevicePage>('/devices', params as Record<string, unknown>),
  create: (data: DeviceIn) => api.post<DeviceDetailOut>('/devices', data),
  get: (deviceId: number) => api.get<DeviceDetailOut>(`/devices/${deviceId}`),
  update: (deviceId: number, data: DeviceUpdateIn) => api.put<DeviceDetailOut>(`/devices/${deviceId}`, data),
  delete: (deviceId: number) => api.del<null>(`/devices/${deviceId}`),
  maintenance: (deviceId: number, reason?: string | null) =>
    api.post<DeviceOut>(`/devices/${deviceId}/maintenance`, { reason: reason ?? null }),
  restore: (deviceId: number) => api.post<DeviceOut>(`/devices/${deviceId}/restore`),
  descriptor: (deviceId: number) => api.get<DeviceDescriptorResp>(`/devices/${deviceId}/descriptor`),
  state: (deviceId: number) => api.get<DeviceStateResp>(`/devices/${deviceId}/state`),
  sendCommand: (deviceId: number, data: CommandIn) =>
    api.post<CommandAccepted>(`/devices/${deviceId}/commands`, data),
  listCommands: (deviceId: number, params?: { page?: number; size?: number; sort?: string }) =>
    api.get<PageResult<CommandLogOut>>(`/devices/${deviceId}/commands`, params as Record<string, unknown>),
  listLogs: (
    deviceId: number,
    params?: { kind?: string; level?: string; keyword?: string; start?: string; end?: string; page?: number; size?: number; sort?: string },
  ) => api.get<PageResult<DeviceLogOut>>(`/devices/${deviceId}/logs`, params as Record<string, unknown>),
  telemetryHistory: (deviceId: number, params: { key: string; start?: string; end?: string }) =>
    api.get<TelemetryHistoryOut>(`/devices/${deviceId}/telemetry`, params as Record<string, unknown>),
}

export const deviceFaultsApi = {
  list: (params?: {
    device_id?: number
    status?: string
    level?: string
    source?: string
    keyword?: string
    date_from?: string
    date_to?: string
    page?: number
    size?: number
    sort?: string
  }) => api.get<FaultPage>('/device-faults', params as Record<string, unknown>),
  create: (data: FaultIn) => api.post<FaultOut>('/device-faults', data),
  get: (faultId: number) => api.get<FaultOut>(`/device-faults/${faultId}`),
  delete: (faultId: number) => api.del<null>(`/device-faults/${faultId}`),
  handle: (faultId: number, handler?: string | null) =>
    api.post<FaultOut>(`/device-faults/${faultId}/handle`, handler ? { handler } : {}),
  resolve: (faultId: number, data: FaultResolveIn) =>
    api.post<FaultOut>(`/device-faults/${faultId}/resolve`, data),
}
