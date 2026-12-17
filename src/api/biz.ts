import type { VideoChannel } from './video'
import { api } from './client'
import type { PageResult } from './system'
import type { DeviceOut } from './devices'

export interface BizOptionItem {
  value: string
  label: string
}

export interface BizOpDef {
  op: string
  label: string
  capability?: string | null
  supports?: string | null
}

export interface BizOptionsOut {
  zone_types: BizOptionItem[]
  action_names: Record<string, string>
  alarm_types: string[]
  alarm_statuses: BizOptionItem[]
  run_statuses: BizOptionItem[]
  ops: BizOpDef[]
}

export interface BizDeviceSummary extends DeviceOut {
  run?: BizRunOut | null
  run_status?: string | null
  mode?: string | null
  battery?: number | null
  scene_name?: string | null
  [k: string]: unknown
}

export interface BizPointParamDef {
  key: string
  type: 'enum' | 'string' | 'number' | 'boolean'
  label: string
  default?: string | number | boolean
  options?: Record<string, string> | BizOptionItem[]
  min?: number
  max?: number
  step?: number
  unit?: string
}

export interface BizCapabilities {
  map_apply?: boolean
  actions_by_type?: Record<string, string[]>
  map: boolean
  navigation: boolean
  task: boolean
  inspect?: boolean
  alarm?: boolean
  map_type?: 'grid2d' | 'pointcloud' | 'gps' | string
  nav_supports: string[]
  task_types: string[]
  point_actions: string[]
  point_params: BizPointParamDef[]
}

export interface BizNavState {
  mode?: string | null
  mapId?: string | number | null
  localized?: boolean
  paused?: boolean
  pose?: { x: number; y: number; yaw: number } | null
  gps?: { lng: number; lat: number; alt?: number } | null
  recording?: Record<string, unknown> | null
}

export interface BizHomeOut {
  device: BizDeviceSummary
  capabilities: BizCapabilities
  video: VideoChannel[]
  state: Record<string, any> | null
  nav: BizNavState | null
  teleop?: Record<string, unknown> | null
  run: BizRunOut | null
  alarms: BizAlarmOut[]
  alarm_pending?: number
  today: {
    runs?: number
    points?: number
    abnormal?: number
    [k: string]: unknown
  }
  recent_runs?: BizRunOut[]
}

export interface BizBagOut {
  id: number
  device_id: number
  name: string
  size_bytes?: number | null
  size_text?: string | null
  duration_s?: number | null
  duration_sec?: number | null
  duration_text?: string | null
  created_at?: string | null
}

export interface BizMapZone {
  name: string
  type: string
  shape?: 'polygon' | 'line' | string
  pts?: [number, number][]
}

export interface BizMapEdit {
  op: 'draw' | 'erase' | string
  size?: number
  pts: [number, number][]
}

export interface BizMapOut {
  id: number
  device_id: number
  remote_id?: string | null
  name: string
  kind: string
  has_grid?: boolean
  bag_name?: string | null
  resolution?: number | null
  width?: number | null
  height?: number | null
  origin?: { x: number; y: number; yaw?: number } | null
  area?: number | null
  preview_url?: string | null
  pending_apply?: boolean
  zone_count?: number
  applied_version?: number | null
  zones?: BizMapZone[] | null
  edits?: BizMapEdit[] | null
  version: number
  created_at?: string | null
  updated_at?: string | null
}

export interface BizRouteOut {
  id: number
  code?: string | null
  device_id: number
  map_id?: number | null
  map_name?: string | null
  remote_id?: string | null
  name: string
  coord?: string | null
  length?: number | null
  length_m?: number | null
  smooth?: boolean
  path?: [number, number][] | null
  group_count?: number
  point_count?: number
  created_at?: string | null
  updated_at?: string | null
}

export interface BizPose {
  x: number
  y: number
  z?: number
  yaw?: number
  mapId?: string | number | null
}

export interface BizGps {
  lng: number
  lat: number
  alt?: number | null
}

export interface BizPointOut {
  id: number
  group_id?: number
  seq: number
  name: string
  pose?: BizPose | null
  gps?: BizGps | null
  route_pos?: number | null
  routePos?: number | null
  done?: boolean
  actions: string[]
  preset?: string | null
  prompt?: string | null
  params?: Record<string, unknown> | null
  created_at?: string | null
  updated_at?: string | null
}

export interface BizPointIn {
  name: string
  pose?: BizPose | null
  gps?: BizGps | null
  route_pos?: number | null
  actions: string[]
  preset?: string | null
  prompt?: string | null
  params?: Record<string, unknown> | null
  seq?: number | null
}

export interface BizTaskGroupOut {
  id: number
  device_id: number
  name: string
  type: 'track' | 'point' | string
  route_id?: number | null
  route_name?: string | null
  map_id?: number | null
  map_name?: string | null
  params?: Record<string, unknown> | null
  remark?: string | null
  point_count?: number
  points?: BizPointOut[]
  version: number
  created_at?: string | null
}

export interface BizChainStepIn {
  group_id: number
  laps?: number
  params?: Record<string, unknown> | null
}

export interface BizChainStepOut extends BizChainStepIn {
  seq?: number
  group_name?: string | null
  group_type?: string | null
  route_id?: number | null
  route_name?: string | null
  map_id?: number | null
  map_name?: string | null
}

export interface BizTaskChainOut {
  id: number
  device_id: number
  name: string
  steps: BizChainStepOut[]
  remark?: string | null
  version: number
  created_at?: string | null
}

export interface BizScheduleOut {
  id: number
  device_id: number
  target_type: 'group' | 'chain'
  target_id: number
  target_name?: string | null
  laps: number
  run_time: string
  weekdays?: number[] | null
  enabled: boolean
  remark?: string | null
  last_run_at?: string | null
  created_at?: string | null
}

export interface BizCheckItem {
  item?: string
  key?: string
  label?: string
  t?: string
  ok: boolean
  message?: string
  m?: string
}

export interface BizRunPlanStep {
  map?: { id?: number; name?: string; remoteId?: string } | null
  route?: { id?: number; code?: string; name?: string; path?: [number, number][]; coord?: string; remoteId?: string } | null
  group?: { id?: number; code?: string; name?: string; type?: string } | null
  laps?: number
  params?: Record<string, unknown> | null
  points?: BizPointOut[]
}

export interface BizRunOut {
  id: number
  code?: string | null
  device_id: number
  device_name?: string | null
  source?: string | null
  schedule_id?: number | null
  target_type: 'group' | 'chain' | string
  target_id: number
  name?: string | null
  step_index?: number
  step_total?: number
  lap?: number
  status: 'pending' | 'running' | 'paused' | 'completed' | 'failed' | 'stopped' | string
  status_name?: string | null
  progress: number
  point_total?: number
  point_done?: number
  abnormal_count?: number
  message?: string | null
  request_id?: string | null
  operator_id?: number | null
  operator_name?: string | null
  started_at?: string | null
  ended_at?: string | null
  last_report_at?: string | null
  created_at?: string | null
  updated_at?: string | null
  step?: BizRunPlanStep | null
  points?: BizPointOut[]
  plan?: BizRunPlanStep[]
  results?: BizResultOut[]
}

export interface BizResultOut {
  id: number
  run_id: number
  run_code?: string | null
  device_id: number
  device_name?: string | null
  step?: number
  lap?: number
  point_id?: number | null
  seq?: number | null
  point_name?: string | null
  action?: string | null
  action_name?: string | null
  status?: string | null
  value?: number | string | null
  unit?: string | null
  conclusion?: string | null
  abnormal: boolean
  media?: unknown
  pose?: BizPose | null
  task_name?: string | null
  group_name?: string | null
  route_name?: string | null
  map_name?: string | null
  created_at?: string | null
}

export interface BizAlarmOut {
  id: number
  code?: string | null
  device_id: number
  device_name?: string | null
  run_id?: number | null
  result_id?: number | null
  origin: string
  sensor?: string | null
  type: string
  content: string
  confidence?: number | null
  pose?: BizPose | null
  gps?: BizGps | null
  media?: unknown
  task_name?: string | null
  status: 'pending' | 'confirmed' | 'false_alarm' | string
  status_name?: string | null
  handler_id?: number | null
  handler_name?: string | null
  note?: string | null
  handled_at?: string | null
  created_at?: string | null
}

export interface BizAlarmPage extends PageResult<BizAlarmOut> {
  stats?: {
    pending?: number
    confirmed?: number
    false_alarm?: number
    total?: number
    [k: string]: number | undefined
  }
}

export const bizApi = {
  // 总体 / 设备 / 首页 / 业务操作 (4)
  options: () => api.get<BizOptionsOut>('/biz/options'),
  listDevices: () => api.get<BizDeviceSummary[]>('/biz/devices'),
  getDeviceHome: (deviceId: number) => api.get<BizHomeOut>(`/biz/devices/${deviceId}/home`),
  op: (deviceId: number, op: string, params: Record<string, unknown> = {}) =>
    api.post<{ request_id: string; timeout_ms?: number; label?: string }>(`/biz/devices/${deviceId}/ops/${encodeURIComponent(op)}`, { params }),

  // 数据包 (2)
  listBags: (deviceId: number) => api.get<BizBagOut[]>('/biz/bags', { device_id: deviceId }),
  deleteBag: (bagId: number) => api.del<null>(`/biz/bags/${bagId}`),

  // 地图 (5)
  listMaps: (deviceId: number) => api.get<BizMapOut[]>('/biz/maps', { device_id: deviceId }),
  getMap: (mapId: number) => api.get<BizMapOut>(`/biz/maps/${mapId}`),
  updateMap: (
    mapId: number,
    data: { name?: string | null; zones?: BizMapZone[] | null; edits?: BizMapEdit[] | null; version?: number | null },
  ) => api.put<BizMapOut>(`/biz/maps/${mapId}`, data),
  deleteMap: (mapId: number, remote = false) =>
    api.del<null>(`/biz/maps/${mapId}`, { params: { remote } }),
  applyMap: (mapId: number) => api.post<BizMapOut>(`/biz/maps/${mapId}/apply`),

  // 路线 (4)
  listRoutes: (deviceId: number, mapId?: number) =>
    api.get<BizRouteOut[]>('/biz/routes', { device_id: deviceId, map_id: mapId }),
  getRoute: (routeId: number) => api.get<BizRouteOut>(`/biz/routes/${routeId}`),
  updateRoute: (routeId: number, data: { name?: string | null; smooth?: boolean | null }) =>
    api.put<BizRouteOut>(`/biz/routes/${routeId}`, data),
  deleteRoute: (routeId: number, remote = false) =>
    api.del<null>(`/biz/routes/${routeId}`, { params: { remote } }),

  // 任务组与任务点 (9)
  listTaskGroups: (params: { device_id: number; type?: string; route_id?: number }) =>
    api.get<BizTaskGroupOut[]>('/biz/task-groups', params as Record<string, unknown>),
  createTaskGroup: (data: {
    device_id: number
    name: string
    type: string
    route_id?: number | null
    map_id?: number | null
    params?: Record<string, unknown> | null
    remark?: string | null
    points?: BizPointIn[]
  }) => api.post<BizTaskGroupOut>('/biz/task-groups', data),
  getTaskGroup: (groupId: number) => api.get<BizTaskGroupOut>(`/biz/task-groups/${groupId}`),
  updateTaskGroup: (
    groupId: number,
    data: {
      name?: string | null
      route_id?: number | null
      map_id?: number | null
      params?: Record<string, unknown> | null
      remark?: string | null
      version?: number | null
    },
  ) => api.put<BizTaskGroupOut>(`/biz/task-groups/${groupId}`, data),
  deleteTaskGroup: (groupId: number) => api.del<null>(`/biz/task-groups/${groupId}`),
  replaceTaskPoints: (groupId: number, data: { points: BizPointIn[]; version?: number | null }) =>
    api.put<BizTaskGroupOut>(`/biz/task-groups/${groupId}/points`, data),
  addTaskPoint: (groupId: number, data: BizPointIn) =>
    api.post<BizPointOut>(`/biz/task-groups/${groupId}/points`, data),
  updateTaskPoint: (pointId: number, data: BizPointIn) =>
    api.put<BizPointOut>(`/biz/task-points/${pointId}`, data),
  deleteTaskPoint: (pointId: number) => api.del<null>(`/biz/task-points/${pointId}`),

  // 多任务组 (4)
  listTaskChains: (deviceId: number) => api.get<BizTaskChainOut[]>('/biz/task-chains', { device_id: deviceId }),
  createTaskChain: (data: { device_id: number; name: string; steps: BizChainStepIn[]; remark?: string | null }) =>
    api.post<BizTaskChainOut>('/biz/task-chains', data),
  updateTaskChain: (
    chainId: number,
    data: { name?: string | null; steps?: BizChainStepIn[] | null; remark?: string | null; version?: number | null },
  ) => api.put<BizTaskChainOut>(`/biz/task-chains/${chainId}`, data),
  deleteTaskChain: (chainId: number) => api.del<null>(`/biz/task-chains/${chainId}`),

  // 定时任务 (4)
  listSchedules: (deviceId: number) => api.get<BizScheduleOut[]>('/biz/schedules', { device_id: deviceId }),
  createSchedule: (data: {
    device_id: number
    target_type: 'group' | 'chain'
    target_id: number
    laps?: number
    run_time: string
    weekdays?: number[] | null
    enabled?: boolean
    remark?: string | null
  }) => api.post<BizScheduleOut>('/biz/schedules', data),
  updateSchedule: (
    scheduleId: number,
    data: {
      target_type?: 'group' | 'chain' | null
      target_id?: number | null
      laps?: number | null
      run_time?: string | null
      weekdays?: number[] | null
      enabled?: boolean | null
      remark?: string | null
    },
  ) => api.put<BizScheduleOut>(`/biz/schedules/${scheduleId}`, data),
  deleteSchedule: (scheduleId: number) => api.del<null>(`/biz/schedules/${scheduleId}`),

  // 执行轮次 (5)
  checkRun: (data: { device_id: number; target_type: 'group' | 'chain'; target_id: number; laps?: number }) =>
    api.post<{ ok?: boolean; ready?: boolean; checks?: BizCheckItem[]; name?: string; point_total?: number }>('/biz/runs/check', data),
  createRun: (data: { device_id: number; target_type: 'group' | 'chain'; target_id: number; laps?: number }) =>
    api.post<BizRunOut>('/biz/runs', data),
  listRuns: (params?: {
    device_id?: number
    status?: string
    source?: string
    keyword?: string
    start?: string
    end?: string
    page?: number
    size?: number
    sort?: string
  }) => api.get<PageResult<BizRunOut>>('/biz/runs', params as Record<string, unknown>),
  getRun: (runId: number) => api.get<BizRunOut>(`/biz/runs/${runId}`),
  controlRun: (runId: number, action: 'pause' | 'resume' | 'stop') =>
    api.post<BizRunOut>(`/biz/runs/${runId}/${action}`),

  // 巡检记录 (2)
  listResults: (params?: {
    device_id?: number
    run_id?: number
    abnormal?: boolean
    action?: string
    keyword?: string
    start?: string
    end?: string
    page?: number
    size?: number
    sort?: string
  }) => api.get<PageResult<BizResultOut>>('/biz/results', params as Record<string, unknown>),
  exportResults: (params?: {
    device_id?: number
    run_id?: number
    abnormal?: boolean
    action?: string
    keyword?: string
    start?: string
    end?: string
  }) => api.download('/biz/results/export', params as Record<string, unknown>),

  // 警情处置 (2)
  listAlarms: (params?: {
    device_id?: number
    status?: string
    type?: string
    origin?: string
    keyword?: string
    start?: string
    end?: string
    page?: number
    size?: number
    sort?: string
  }) => api.get<BizAlarmPage>('/biz/alarms', params as Record<string, unknown>),
  handleAlarms: (data: { ids: number[]; result: 'confirmed' | 'false_alarm'; note?: string | null }) =>
    api.post<Record<string, number>>('/biz/alarms/handle', data),
}
