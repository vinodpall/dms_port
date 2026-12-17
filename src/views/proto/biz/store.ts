/** 机器人业务管理 · 实时状态与后端接口接入（所有页面围绕当前选中机器人，按 capabilities 动态驱动） */
import { computed, reactive, ref } from 'vue'
import { message, Modal } from 'ant-design-vue'
import {
  bizApi,
  type BizAlarmOut,
  type BizBagOut,
  type BizCapabilities,
  type BizDeviceSummary,
  type BizHomeOut,
  type BizMapOut,
  type BizNavState,
  type BizOptionItem,
  type BizOptionsOut,
  type BizPointParamDef,
  type BizRouteOut,
  type BizRunOut,
  type BizScheduleOut,
  type BizTaskChainOut,
  type BizTaskGroupOut,
} from '@/api/biz'
import { useSession } from '@/stores/session'
import { devicesApi } from '@/api/devices'
import { wsClient } from '@/api/ws'
import {
  applyRawDeviceState, updateDeviceStatus, updatePluginStatus, trackCommand,
  hydrateDeviceCommands,
  hydrateDeviceLogs,
  registerDescriptor,
  registerDeviceModel,
  runtimeDescriptorOf,
  stateOf,
  watchDeviceWs,
} from '@/plugins/runtime'
import { fromLngLat, toFrame, type P } from './geo'

export const CAT_LABEL: Record<string, string> = {
  quadruped: '机器狗',
  ugv: '无人车',
  uav: '无人机',
  humanoid: '人形机器人',
  service: '服务机器人',
  arm: '机械臂',
  generic: '设备',
}

export const ZONE_COLORS: Record<string, string> = {
  forbid: '#FF7A7A',
  stair: '#FFC15C',
  slope: '#B48CFF',
  narrow: '#2ED3E6',
  grass: '#45E3A8',
}

export const ALARM_COLOR_MAP: Record<string, string> = {
  设备异常: '#FF7A7A',
  温度超限: '#FF9F43',
  表计异常: '#FFC15C',
  气体超标: '#FF5E7E',
  明火烟雾: '#FF4D4F',
  人员入侵: '#B48CFF',
  安全隐患: '#2ED3E6',
}

export function alarmColor(type?: string | null): string {
  if (!type) return '#FF7A7A'
  return ALARM_COLOR_MAP[type] ?? '#FF9F43'
}

export function glyphOfCategory(cat?: string | null): { glyph: string; c: string } {
  switch (cat) {
    case 'quadruped':
      return { glyph: 'quadruped', c: '#26C6DA' }
    case 'ugv':
      return { glyph: 'ugv', c: '#45E3A8' }
    case 'uav':
      return { glyph: 'uav', c: '#FFC15C' }
    case 'humanoid':
      return { glyph: 'humanoid', c: '#B48CFF' }
    default:
      return { glyph: 'generic', c: '#2ED3E6' }
  }
}

export function fmtTime(iso?: string | null): string {
  if (!iso) return '—'
  if (iso.includes('T')) return iso.replace('T', ' ').slice(0, 19)
  return iso.slice(0, 19)
}

export function fmtShortTime(iso?: string | null): string {
  const s = fmtTime(iso)
  return s === '—' ? s : s.slice(5, 16)
}

export function fmtBytes(bytes?: number | null): string {
  if (bytes == null) return '—'
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

export function fmtSec(sec?: number | null): string {
  if (sec == null) return '—'
  const s = Math.max(0, Math.round(sec))
  const m = Math.floor(s / 60)
  const r = s % 60
  return m ? `${m} 分 ${String(r).padStart(2, '0')} 秒` : `${r} 秒`
}

/* ---------------- 响应式状态 ---------------- */
export const bizReady = ref(false)
export const bizLoading = ref(false)
export const switching = ref(false)

export const options = ref<BizOptionsOut | null>(null)
export const devices = ref<BizDeviceSummary[]>([])
export const curNumId = ref<number>(0)
export const home = ref<BizHomeOut | null>(null)

export const bags = ref<BizBagOut[]>([])
export const maps = ref<BizMapOut[]>([])
export const routes = ref<BizRouteOut[]>([])
export const taskGroups = ref<BizTaskGroupOut[]>([])
export const taskChains = ref<BizTaskChainOut[]>([])
export const schedules = ref<BizScheduleOut[]>([])

export const alarmTick = ref(0)
export const lastRouteId = ref<number>(0)

export const uiState = reactive({
  bagRec: null as { name: string; t0: number } | null,
  trackRec: null as { name: string; mapId?: number; mapName: string; t0: number } | null,
  job: null as { name: string; message?: string; requestId: string } | null,
})

/* ---------------- 计算属性（全部按 capabilities 驱动） ---------------- */
export const curDevice = computed<BizDeviceSummary | null>(
  () => home.value?.device ?? devices.value.find((d) => d.id === curNumId.value) ?? null,
)
export const curId = computed(() => curNumId.value ? String(curNumId.value) : '')
export const isOnline = computed(() => curDevice.value?.status === 'online')
export const canOperate = computed(() => isOnline.value && useSession().can('biz:operate'))
export const canTask = computed(() => isOnline.value && !!home.value && !switching.value &&
  curDevice.value?.plugin_online !== false && useSession().can('biz:task'))
export const contextError = ref('')

export const bizCaps = computed<BizCapabilities>(
  () =>
    home.value?.capabilities ?? {
      map: false,
      navigation: false,
      task: false,
      inspect: false,
      alarm: false,
      map_type: 'grid2d',
      nav_supports: [],
      task_types: [],
      point_actions: [],
      point_params: [],
    },
)

export const isGpsMap = computed(() => bizCaps.value.map_type === 'gps')
export const navSupports = computed(() => bizCaps.value.nav_supports ?? [])
export const canNavSupport = (s: string) => navSupports.value.includes(s)
export const taskTypes = computed(() => bizCaps.value.task_types ?? [])
export const actionsFor = (type: string) => bizCaps.value.actions_by_type?.[type] ?? bizCaps.value.point_actions ?? []
export const pointParams = computed<BizPointParamDef[]>(() => bizCaps.value.point_params ?? [])

export const actionNames = computed<Record<string, string>>(() => ({
  photo: '可见光拍照',
  ir: '红外测温',
  meter: '表计识别',
  record: '录像',
  gas: '气体检测',
  llm: '大模型识别',
  stay: '到点停留',
  ...(options.value?.action_names ?? {}),
}))

export const zoneTypes = computed<(BizOptionItem & { c: string })[]>(() => {
  const list = options.value?.zone_types?.length
    ? options.value.zone_types
    : [
        { value: 'forbid', label: '禁行区' },
        { value: 'stair', label: '楼梯' },
        { value: 'slope', label: '斜坡' },
        { value: 'narrow', label: '窄通道' },
        { value: 'grass', label: '草地' },
      ]
  return list.map((z) => ({ ...z, c: ZONE_COLORS[z.value] ?? '#2ED3E6' }))
})

export const alarmTypes = computed<string[]>(() =>
  options.value?.alarm_types?.length
    ? options.value.alarm_types
    : ['设备异常', '温度超限', '表计异常', '气体超标', '明火烟雾', '人员入侵', '安全隐患'],
)

export const alarmStatuses = computed<BizOptionItem[]>(() =>
  options.value?.alarm_statuses?.length
    ? options.value.alarm_statuses
    : [
        { value: 'pending', label: '待处理' },
        { value: 'confirmed', label: '非误报' },
        { value: 'false_alarm', label: '误报' },
      ],
)

export const runStatuses = computed<BizOptionItem[]>(() =>
  options.value?.run_statuses?.length
    ? options.value.run_statuses
    : [
        { value: 'pending', label: '待执行' },
        { value: 'running', label: '执行中' },
        { value: 'paused', label: '已暂停' },
        { value: 'completed', label: '已完成' },
        { value: 'failed', label: '异常结束' },
        { value: 'stopped', label: '已终止' },
      ],
)

export const desc = computed(() => runtimeDescriptorOf(curId.value || curDevice.value?.model_code))
export const descOfDevice = (d: BizDeviceSummary) => runtimeDescriptorOf(String(d.id))

export const hasCap = (cap: string): boolean => {
  if (cap === 'alarm' || cap === 'log') return !!home.value?.device.capabilities?.includes(cap)
  if (curDevice.value?.capabilities?.includes(cap)) return true
  if (desc.value.capabilities.includes(cap as any)) return true
  const bc = bizCaps.value as unknown as Record<string, unknown>
  return Boolean(bc[cap])
}

export const navState = computed<BizNavState | null>(() => {
  const liveNav = stateOf(curId.value)?.nav as BizNavState | null | undefined
  return liveNav !== undefined ? liveNav : (home.value?.nav ?? null)
})

export const hasNav = computed(() =>
  Boolean(navState.value?.mode && !['off', 'idle', 'none'].includes(navState.value.mode)),
)
export const navPaused = computed(() => Boolean(navState.value?.paused))

export const navMapObj = computed<BizMapOut | undefined>(() => {
  const mid = navState.value?.mapId
  if (mid == null || mid === '') return undefined
  return maps.value.find(
    (x) => String(x.id) === String(mid) || x.remote_id === String(mid) || x.name === String(mid),
  )
})

export const navMapName = computed(() => {
  if (navMapObj.value) return navMapObj.value.name
  const mid = navState.value?.mapId
  return mid != null && mid !== '' ? String(mid) : ''
})

export const locText = computed(() => {
  if (!hasNav.value) return '未开启定位'
  const m = navState.value?.mode || '导航中'
  const mp = navMapName.value ? ` · ${navMapName.value}` : ''
  const p = navPaused.value ? '（已暂停）' : ''
  return `${m}${mp}${p}`
})

export const worldPose = computed<{ x: number; y: number; yaw: number } | null>(() => {
  const np = navState.value?.pose
  if (np && typeof np.x === 'number' && typeof np.y === 'number') {
    return { x: np.x, y: np.y, yaw: Number(np.yaw ?? 0) }
  }
  const sp = stateOf(curId.value)?.values?.pose as { x?: number; y?: number; yaw?: number } | undefined
  if (sp && typeof sp.x === 'number' && typeof sp.y === 'number') {
    return { x: sp.x, y: sp.y, yaw: Number(sp.yaw ?? 0) }
  }
  return null
})

export const framePose = computed<{ x: number; y: number; yaw: number } | null>(() => {
  if (isGpsMap.value && navState.value?.gps) {
    const g = navState.value.gps
    const p = fromLngLat(g.lng, g.lat)
    return { x: p.x, y: p.y, yaw: worldPose.value?.yaw ?? 0 }
  }
  const wp = worldPose.value
  if (!wp) return null
  const fp = toFrame(wp.x, wp.y)
  return { x: fp.x, y: fp.y, yaw: wp.yaw }
})

export const currentRun = computed<BizRunOut | null>(() => {
  const r = home.value?.run
  if (!r) return null
  return ['pending', 'running', 'paused'].includes(r.status) ? r : null
})

export const trackGroups = computed(() => taskGroups.value.filter((g) => g.type === 'track'))
export const pointGroups = computed(() => taskGroups.value.filter((g) => g.type === 'point'))

export const routeById = (id?: number | null) => (id ? routes.value.find((r) => r.id === id) : undefined)
export const groupById = (id?: number | null) => (id ? taskGroups.value.find((g) => g.id === id) : undefined)
export const mapById = (id?: number | null) => (id ? maps.value.find((m) => m.id === id) : undefined)

export function worldPathToFrame(path?: [number, number][] | null): P[] | null {
  if (!path?.length) return null
  return path.map(([x, y]) => {
    const f = toFrame(x, y)
    return [f.x, f.y] as P
  })
}

export function pointToFrame(pose?: { x: number; y: number } | null, gps?: { lng: number; lat: number } | null): { mx: number; my: number } {
  if (pose && typeof pose.x === 'number' && typeof pose.y === 'number') {
    const f = toFrame(pose.x, pose.y)
    return { mx: f.x, my: f.y }
  }
  if (gps && typeof gps.lng === 'number' && typeof gps.lat === 'number') {
    const f = fromLngLat(gps.lng, gps.lat)
    return { mx: f.x, my: f.y }
  }
  return { mx: 80, my: 50 }
}

export function shortRouteName(r?: BizRouteOut | null): string {
  if (!r) return '—'
  if (r.map_name && r.name.startsWith(`${r.map_name}_`)) return r.name.slice(r.map_name.length + 1)
  return r.name
}

export function paramOptionsList(p: BizPointParamDef): BizOptionItem[] {
  if (!p.options) return []
  if (Array.isArray(p.options)) return p.options
  return Object.entries(p.options).map(([value, label]) => ({ value, label }))
}

/* ---------------- WebSocket 与数据加载 ---------------- */
let unsubDeviceWs: (() => void) | null = null
let unsubBizWs: (() => void) | null = null
let context = 0
let homeRequest = 0

export function teardownBizWs() {
  Modal.destroyAll()
  unsubDeviceWs?.()
  unsubDeviceWs = null
  unsubBizWs?.()
  unsubBizWs = null
  context++
}

export async function refreshHome(numId = curNumId.value) {
  if (!numId || numId !== curNumId.value) return
  const current = context
  const request = ++homeRequest
  try {
    const h = await bizApi.getDeviceHome(numId)
    if (current !== context || request !== homeRequest || numId !== curNumId.value) return
    if (h.device.id !== numId) throw new Error('设备信息不一致')
    home.value = h
    const d = h.device
    const idx = devices.value.findIndex((x) => x.id === d.id)
    if (idx >= 0) devices.value[idx] = { ...devices.value[idx], ...d, run: h.run }
    const id = String(d.id)
    registerDeviceModel(id, d.model_id)
    if (d.plugin_id && d.plugin_online != null) updatePluginStatus(d.plugin_id, d.plugin_online)
    const state = applyRawDeviceState(id, d.status, h.state ?? null, h.teleop)
    if (!h.state?.ts || h.state.ts >= state.ts) state.nav = h.nav ?? h.state?.nav ?? null
  } catch (e: any) {
    if (current !== context || request !== homeRequest) return
    if (!home.value) contextError.value = e?.message || '获取业务首页数据失败'
    else message.error(e?.message || '获取业务首页数据失败')
  }
}

export async function refreshAssets(numId = curNumId.value) {
  if (!numId) return
  const current = context
  const cap = bizCaps.value
  const [bagRes, mapRes, routeRes, groupRes, chainRes, schedRes] = await Promise.allSettled([
    cap.map ? bizApi.listBags(numId) : Promise.resolve([]),
    cap.map || cap.navigation || cap.task ? bizApi.listMaps(numId) : Promise.resolve([]),
    cap.navigation || cap.task ? bizApi.listRoutes(numId) : Promise.resolve([]),
    cap.task ? bizApi.listTaskGroups({ device_id: numId }) : Promise.resolve([]),
    cap.task ? bizApi.listTaskChains(numId) : Promise.resolve([]),
    cap.task ? bizApi.listSchedules(numId) : Promise.resolve([]),
  ])
  if (current !== context || numId !== curNumId.value) return
  if (bagRes.status === 'fulfilled') bags.value = bagRes.value ?? []
  if (mapRes.status === 'fulfilled') maps.value = mapRes.value ?? []
  if (routeRes.status === 'fulfilled') routes.value = routeRes.value ?? []
  if (groupRes.status === 'fulfilled') taskGroups.value = groupRes.value ?? []
  if (chainRes.status === 'fulfilled') taskChains.value = chainRes.value ?? []
  if (schedRes.status === 'fulfilled') schedules.value = schedRes.value ?? []
}

async function loadRobotContext(numId: number) {
  teardownBizWs()
  uiState.bagRec = null
  uiState.trackRec = null
  uiState.job = null
  const current = context
  contextError.value = ''
  launchReq.open = false
  home.value = null
  bags.value = []
  maps.value = []
  routes.value = []
  taskGroups.value = []
  taskChains.value = []
  schedules.value = []
  if (!numId) return

  const id = String(numId)
  await Promise.all([
    refreshHome(numId),
    devicesApi.descriptor(numId).then(res => {
      if (current !== context) return
      if (res.device_id !== numId) throw new Error('设备描述不匹配')
      registerDeviceModel(id, res.model.id)
      registerDescriptor(id, res.descriptor, res.plugin, res.model)
    }).catch((e: Error) => { if (current === context) contextError.value = e.message }),
  ])
  if (current !== context || !home.value || contextError.value) return
  const d = (home.value as BizHomeOut).device
  unsubDeviceWs = watchDeviceWs(numId)

  // 订阅业务轮次 / 警情 / 设备在线状态
  unsubBizWs = wsClient.subscribe(
    [`device.${d.id}.task`, 'biz.alarms', 'device.status', 'device.plugins', 'video.status'],
    (msg) => {
      const data = msg.data as Record<string, any> | undefined
      if (!data) return
      if (msg.type === 'biz.run') {
        const devId = Number(data.device_id ?? d.id)
        const dev = devices.value.find((x) => x.id === devId)
        if (dev) {
          dev.run = ['pending', 'running', 'paused'].includes(data.status) ? (data as BizRunOut) : null
          dev.run_status = data.status
        }
        if (devId === curNumId.value && home.value) {
          const prev = home.value.run
          const merged: BizRunOut = { ...(prev && prev.id === data.id ? prev : {}), ...(data as BizRunOut) }
          home.value.run = merged
          if (['completed', 'failed', 'stopped'].includes(data.status)) {
            if (data.status === 'completed') message.success(`任务「${merged.name || merged.code || ''}」执行完成`)
            else if (data.status === 'failed') message.error(merged.message || '任务异常结束')
            else message.info('任务已终止')
            refreshHome(curNumId.value)
          } else if (!merged.points || !merged.step) {
            refreshHome(curNumId.value)
          }
        }
      } else if (msg.type === 'biz.alarm') {
        alarmTick.value++
        const alarm = data as BizAlarmOut
        if (Number(alarm.device_id) === curNumId.value && home.value) {
          const list = home.value.alarms ?? []
          if (!list.some((x) => x.id === alarm.id)) {
            home.value.alarms = [alarm, ...list].slice(0, 10)
            home.value.alarm_pending = (home.value.alarm_pending ?? 0) + 1
          }
        }
      } else if (msg.type === 'plugin.status') {
        updatePluginStatus(data.plugin_id, data.online)
        for (const dev of devices.value) if (dev.plugin_id === data.plugin_id) dev.plugin_online = data.online
        if (home.value && home.value.device.plugin_id === data.plugin_id) home.value.device.plugin_online = data.online
      } else if (msg.type === 'video.status') {
        if (home.value?.video?.some(v => (v.channel_id ?? v.id) === data.id)) void refreshHome(numId)
      } else if (msg.type === 'device.status') {
        const devId = Number(data.device_id ?? data.id)
        const dev = devices.value.find((x) => x.id === devId)
        if (dev && data.status) dev.status = String(data.status) as any
        if (devId === curNumId.value && home.value && data.status) {
          home.value.device.status = String(data.status)
          updateDeviceStatus(id, data.status)
        }
      }
    },
  )
  await Promise.allSettled([
    devicesApi.listCommands(numId, { size: 50 }).then(res => { if (current === context) hydrateDeviceCommands(id, res.items ?? []) }),
    devicesApi.listLogs(numId, { size: 100 }).then(res => { if (current === context) hydrateDeviceLogs(id, res.items ?? []) }),
    refreshAssets(numId),
  ])
}

export async function initBizStore() {
  const current = context
  bizLoading.value = true
  devices.value = []
  home.value = null
  try {
    const [optRes, devRes] = await Promise.allSettled([bizApi.options(), bizApi.listDevices()])
    if (current !== context) return
    if (optRes.status === 'fulfilled') options.value = optRes.value
    if (devRes.status === 'fulfilled') devices.value = devRes.value ?? []

    if (devices.value.length) {
      const keep = devices.value.find((d) => d.id === curNumId.value)
      const pick = keep ?? devices.value.find((d) => d.status === 'online') ?? devices.value[0]
      curNumId.value = pick.id
      await loadRobotContext(pick.id)
    } else {
      curNumId.value = 0
      await loadRobotContext(0)
    }
  } finally {
    bizLoading.value = false
    bizReady.value = true
  }
}

export async function selectRobot(numId: number) {
  if (!numId || (numId === curNumId.value && !contextError.value)) return
  switching.value = true
  curNumId.value = numId
  try {
    await loadRobotContext(numId)
  } finally {
    if (numId === curNumId.value) switching.value = false
  }
}

/* ---------------- 业务操作 ---------------- */
const pendingOps = new Set<string>()
export async function runBizOp(
  op: string,
  params: Record<string, unknown> = {},
  successMsg?: string,
): Promise<boolean> {
  if (!canTask.value || contextError.value) {
    message.error('设备或插件离线，或当前账号没有业务执行权限')
    return false
  }
  const numId = curNumId.value
  const current = context
  const key = numId + ':' + op
  if (pendingOps.has(key)) {
    message.info('操作已提交，正在等待设备回执')
    return false
  }
  pendingOps.add(key)
  try {
    const ack = await bizApi.op(numId, op, params)
    if (current !== context) return false
    if (!ack.request_id) throw new Error('未收到指令编号')
    const rec = reactive<import('@/plugins/types').CommandRecord>({
      deviceId: String(numId), requestId: ack.request_id, control: op, label: ack.label || op,
      status: 'accepted', at: new Date().toLocaleString(), operator: useSession().info.user,
    })
    if (op === 'map.build') uiState.job = { name: String(params.name), requestId: rec.requestId, get message() { return rec.message } }
    const result = await trackCommand(rec, ack.timeout_ms || (op === 'map.build' ? 1800000 : 60000), false)
    if (current !== context) return false
    if (uiState.job?.requestId === rec.requestId) uiState.job = null
    void refreshHome(numId)
    if (result.status !== 'succeeded') {
      message.error(result.message || '操作未成功')
      return false
    }
    if (!op.startsWith('nav.')) void refreshAssets(numId)
    message.success(result.message || ack.label && ack.label + '成功' || successMsg || '操作完成')
    return true
  } catch (e: any) {
    if (current === context) message.error(e?.message || '业务操作失败')
    return false
  } finally {
    pendingOps.delete(key)
  }
}

export async function syncRobotData() {
  return runBizOp('data.sync', {}, '同步完成')
}

export async function controlCurrentRun(action: 'pause' | 'resume' | 'stop') {
  const r = currentRun.value
  if (!r || !useSession().can('biz:task') || (action !== 'stop' && !canTask.value)) return
  const exec = async () => {
    try {
      if (currentRun.value?.id !== r.id) return
      await bizApi.controlRun(r.id, action)
      message.success(action === 'pause' ? '已发送暂停指令' : action === 'resume' ? '已发送恢复指令' : '已发送终止任务指令')
      await refreshHome(curNumId.value)
    } catch (e: any) {
      message.error(e?.message || '操作失败')
    }
  }
  if (action === 'stop') {
    Modal.confirm({
      title: '终止任务',
      content: `确定要终止「${r.name || r.code || '当前任务'}」吗？`,
      okText: '确定',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: exec,
    })
  } else {
    await exec()
  }
}

/* ---------------- 任务下发弹窗（全局唯一，在 BizView 挂载） ---------------- */
export type LaunchKind = 'track' | 'point' | 'chain'
export const launchReq = reactive({
  open: false,
  kind: 'track' as LaunchKind,
  routeId: undefined as number | undefined,
  groupId: undefined as number | undefined,
  chainId: undefined as number | undefined,
  n: 0,
})

export function openLaunch(
  kind: LaunchKind,
  opts: { routeId?: number; groupId?: number; chainId?: number } = {},
) {
  if (!canTask.value || !bizCaps.value.task || (kind !== 'chain' && !taskTypes.value.includes(kind))) return message.error('当前设备或账号无法下发该任务')
  if (currentRun.value) return message.error('当前有其他任务正在运行')
  Object.assign(launchReq, {
    open: true,
    kind,
    routeId: opts.routeId,
    groupId: opts.groupId,
    chainId: opts.chainId,
    n: launchReq.n + 1,
  })
}
