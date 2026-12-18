/**
 * 插件运行时：绑定后端设备描述、实时状态、指令下发与 WebSocket 实时推送
 * - 状态来源：GET /devices/{id}/state + WebSocket device.{id}.state
 * - 指令下发：POST /devices/{id}/commands + WebSocket device.{id}.cmd 回执
 * - 日志来源：GET /devices/{id}/logs + WebSocket device.{id}.log
 */
import { reactive } from 'vue'
import { message } from 'ant-design-vue'

import {
  devicesApi,
  type CommandLogOut,
  type DeviceLogOut,
  type DeviceStateResp,
  type PluginOut,
} from '@/api/devices'
import { wsClient } from '@/api/ws'
import { getToken } from '@/api/client'
import { useSession } from '@/stores/session'
import type {
  Capability,
  CmdStatus,
  CommandRecord,
  ControlDef,
  ControlState,
  Descriptor,
  DeviceLog,
  DeviceState,
  Fault,
  ParamDef,
  PluginInfo,
  TelemetryField,
} from './types'

const pad = (n: number) => String(n).padStart(2, '0')
const stamp = (d = new Date()) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`

function fmtTs(iso?: string | number | null): string {
  if (!iso) return stamp()
  if (typeof iso === 'number') return stamp(new Date(iso))
  if (iso.includes('T')) return iso.replace('T', ' ').slice(0, 19)
  return iso.slice(0, 19)
}

interface Entry {
  code: string
  state: DeviceState
}

const entries = reactive<Record<string, Entry>>({})
export const commands = reactive<CommandRecord[]>([])
const logs = reactive<Record<string, DeviceLog[]>>({})
const busy = reactive<Record<string, CommandRecord | undefined>>({})
export const teleopOwner = reactive<Record<string, string | undefined>>({})

const dynamicDescriptors = reactive<Record<string, Descriptor>>({})
const dynamicPlugins = reactive<Record<string, PluginInfo>>({})
const deviceModelMap = reactive<Record<string, string>>({})

const emptyDescriptor = normalizeDescriptor({})
const modelDescriptors = reactive<Record<string, Descriptor>>({})
const availability = reactive<Record<string, string>>({})
const pluginAvailability = reactive<Record<string, boolean>>({})

export function updatePluginStatus(pluginId: string, online: boolean) {
  pluginAvailability[pluginId] = online
  const plugin = dynamicPlugins[pluginId]
  if (plugin) plugin.status = online ? 'running' : 'stopped'
}

export function updateDeviceStatus(id: string, status: string) {
  availability[id] = status
  const st = stateOf(id)
  if (st) st.online = status === 'online' || status === 'fault'
}

function normalizeParamDef(raw: any): ParamDef {
  let optionValues: ParamDef['optionValues']
  let options: Record<string, string> | undefined
  if (Array.isArray(raw.options)) {
    const items = raw.options.filter((o: unknown) => o != null)
    options = Object.fromEntries(items.map((o: any) => [String(o.value ?? o), String(o.label ?? o.value ?? o)]))
    optionValues = Object.fromEntries(items.map((o: any) => [String(o.value ?? o), o.value ?? o]))
  } else if (raw.options && typeof raw.options === 'object') {
    options = raw.options as Record<string, string>
  }
  return {
    key: String(raw.key ?? ''),
    label: String(raw.label ?? raw.key ?? ''),
    type: (raw.type as ParamDef['type']) || 'string',
    options,
    default: raw.default,
    min: raw.min,
    max: raw.max,
    step: raw.step,
    unit: raw.unit,
    maxLength: raw.maxLength,
    placeholder: raw.placeholder,
    optionValues,
    required: raw.required,
  }
}

function normalizeControlDef(raw: any): ControlDef {
  let options: { value: string; label: string }[] | undefined
  if (Array.isArray(raw.options)) {
    options = raw.options.map((o: any) =>
      typeof o === 'object' && o !== null
        ? { value: String(o.value), label: String(o.label ?? o.value) }
        : { value: String(o), label: String(o) },
    )
  } else if (raw.options && typeof raw.options === 'object') {
    options = Object.entries(raw.options).map(([value, label]) => ({ value, label: String(label) }))
  }
  return {
    key: String(raw.key ?? ''),
    label: String(raw.label ?? raw.key ?? ''),
    kind: (raw.kind as ControlDef['kind']) || 'button',
    group: (raw.group as ControlDef['group']) || 'action',
    icon: raw.icon,
    desc: raw.desc,
    options,
    min: raw.min,
    max: raw.max,
    step: raw.step,
    unit: raw.unit,
    axes: raw.axes,
    maxSpeed: raw.maxSpeed,
    heartbeatMs: raw.heartbeatMs,
    params: Array.isArray(raw.params) ? raw.params.map(normalizeParamDef) : undefined,
    stateKey: raw.stateKey ?? (raw.kind === 'toggle' || raw.kind === 'select' || raw.kind === 'slider' ? raw.key : undefined),
    onLabel: raw.onLabel,
    offLabel: raw.offLabel,
    danger: !!raw.danger,
    confirm: raw.confirm,
    permission: raw.permission,
  }
}

function normalizeTelemetryField(raw: any): TelemetryField {
  let options: Record<string, string> | undefined
  if (Array.isArray(raw.options)) {
    options = Object.fromEntries(raw.options.map((o: any) => [String(o.value ?? o), String(o.label ?? o.value ?? o)]))
  } else if (raw.options && typeof raw.options === 'object') {
    options = raw.options as Record<string, string>
  }
  return {
    key: String(raw.key ?? ''),
    label: String(raw.label ?? raw.key ?? ''),
    type: (raw.type as TelemetryField['type']) || 'number',
    unit: raw.unit,
    precision: raw.precision,
    role: raw.role,
    group: raw.group,
    display: Array.isArray(raw.display) && raw.display.length ? raw.display : ['detail'],
    warn: raw.warn ?? undefined,
    options,
  }
}

export function normalizeDescriptor(rawDesc: any, fallbackPluginId = '', fallbackModel?: { code?: string; name?: string; category?: string }): Descriptor {
  const d = rawDesc && typeof rawDesc === 'object' ? rawDesc : {}
  const mod = d.model && typeof d.model === 'object' ? d.model : {}
  return {
    schemaVersion: String(d.schemaVersion ?? d.schema_version ?? '1.0') as '1.0',
    pluginId: String(d.pluginId ?? d.plugin_id ?? fallbackPluginId ?? ''),
    model: {
      code: String(mod.code ?? fallbackModel?.code ?? ''),
      name: String(mod.name ?? fallbackModel?.name ?? ''),
      category: String(mod.category ?? fallbackModel?.category ?? 'generic'),
      tags: Array.isArray(mod.tags) ? mod.tags.map(String) : [],
    },
    capabilities: Array.isArray(d.capabilities) ? (d.capabilities as Capability[]) : ['status'],
    telemetry: Array.isArray(d.telemetry) ? d.telemetry.map(normalizeTelemetryField) : [],
    controls: Array.isArray(d.controls) ? d.controls.map(normalizeControlDef) : [],
    video: Array.isArray(d.video)
      ? d.video.map((v: any) => ({
          key: String(v.key ?? 'main'),
          label: String(v.label ?? v.key ?? '视频'),
          protocol: v.protocol,
          ir: !!(v.ir || String(v.key).includes('ir') || String(v.label).includes('红外')),
        }))
      : undefined,
    navigation: d.navigation
      ? {
          mapType: (d.navigation.mapType ?? d.navigation.map_type ?? 'grid2d') as 'grid2d' | 'pointcloud' | 'gps',
          supports: Array.isArray(d.navigation.supports) ? d.navigation.supports.map(String) : [],
        }
      : undefined,
    task: d.task
      ? {
          types: Array.isArray(d.task.types) ? d.task.types.map(String) : [],
          pointActions: Array.isArray(d.task.pointActions ?? d.task.point_actions)
            ? (d.task.pointActions ?? d.task.point_actions).map(String)
            : [],
          pointParams: Array.isArray(d.task.pointParams ?? d.task.point_params)
            ? (d.task.pointParams ?? d.task.point_params).map(normalizeParamDef)
            : undefined,
        }
      : undefined,
    connection: Array.isArray(d.connection) ? d.connection : [],
  }
}

export function registerPluginMeta(p: PluginOut | { plugin_id: string; name: string; version: string; sdk?: string | null; online?: boolean; is_online?: boolean; vendor?: string | null; description?: string | null; last_heartbeat_at?: string | null }, models: string[] = []): PluginInfo {
  const online = 'is_online' in p ? !!p.is_online : !!p.online
  const info: PluginInfo = {
    id: p.plugin_id,
    name: p.name,
    vendor: p.vendor ?? '平台接入',
    version: p.version,
    sdk: p.sdk ?? 'HTTP/WS',
    lang: 'Python',
    transport: p.sdk ?? 'HTTP/WS',
    desc: p.description ?? '',
    status: online ? 'running' : 'stopped',
    startedAt: p.last_heartbeat_at ? fmtTs(p.last_heartbeat_at) : '',
    cpu: 0,
    mem: 0,
    models,
  }
  updatePluginStatus(p.plugin_id, online)
  dynamicPlugins[p.plugin_id] = info
  return info
}

export function registerDescriptor(
  deviceId: string,
  rawDesc: any,
  plugin?: { plugin_id: string; name: string; version: string; sdk?: string | null; online?: boolean } | null,
  fallbackModel?: { code?: string; name?: string; category?: string },
): Descriptor {
  const norm = normalizeDescriptor(rawDesc, plugin?.plugin_id ?? '', fallbackModel)
  if (plugin?.plugin_id) {
    registerPluginMeta(plugin, norm.model.code ? [norm.model.code] : [])
  }
  dynamicDescriptors[deviceId] = norm
  return norm
}

export function registerModelDescriptor(id: number, desc: Descriptor) {
  modelDescriptors[id] = desc
}

export const modelDescriptorOf = (id?: string) => id ? modelDescriptors[id] ?? emptyDescriptor : emptyDescriptor
export const runtimeDescriptorOf = (id?: string | null) => id ? dynamicDescriptors[id] ?? emptyDescriptor : emptyDescriptor
export const runtimePluginOf = (id?: string | null) => id ? dynamicPlugins[id] : undefined

export function registerDeviceModel(id: string, modelId: number) {
  const key = String(modelId)
  if (deviceModelMap[id] !== key) {
    delete dynamicDescriptors[id]
    delete entries[id]
    delete teleopOwner[id]
    deviceModelMap[id] = key
  }
}

export const pluginRunning = (key?: string | null) => {
  const d = runtimeDescriptorOf(key)
  return pluginAvailability[d.pluginId] !== false
}

export function ensure(
  id: string,
  code: string,
  init: { online: boolean; fault?: boolean; status?: string; values?: Record<string, any>; controlValues?: Record<string, any> } = { online: true },
): DeviceState {

  const online = init.online
  const derivedStatus = init.status === 'maintenance'
    ? 'maintenance'
    : !online
      ? 'offline'
      : init.fault || init.status === 'fault'
        ? 'fault'
        : init.status || 'idle'

  const existing = entries[id]
  if (existing) {
    existing.code = code || existing.code
    existing.state.online = online
    existing.state.status = derivedStatus
    if (init.values) Object.assign(existing.state.values, init.values)
    if (init.controlValues) {
      existing.state.controlValues = { ...(existing.state.controlValues ?? {}), ...init.controlValues }
    }
    return existing.state
  }

  const state: DeviceState = reactive({
    deviceId: id,
    ts: 0,
    online,
    status: derivedStatus,
    values: { ...(init.values ?? {}) },
    controlValues: { ...(init.controlValues ?? {}) },
    controls: {},
    faults: init.fault ? [{ code: 'FAULT', level: 'error', message: '设备上报故障' }] : [],
    nav: null,
    task: null,
  })
  entries[id] = { code, state }
  logs[id] ??= []
  return state
}

export function applyRawDeviceState(id: string, status: string | undefined, raw: Record<string, any> | null, teleop?: any): DeviceState {
  if (teleop !== undefined) {
    if (!teleop) delete teleopOwner[id]
    else if (typeof teleop === 'string') teleopOwner[id] = teleop
    else if (typeof teleop === 'object') teleopOwner[id] = String(teleop.name || teleop.username || teleop.user_id || '他人')
  }
  if (status) availability[id] = status
  const prev = entries[id]?.state
  if (prev && raw?.ts && prev.ts > raw.ts) {
    if (status) updateDeviceStatus(id, status)
    return prev
  }
  if (!raw) delete entries[id]
  const isMaint = status === 'maintenance'
  const online = !isMaint && (raw ? raw.online !== false && status !== 'offline' : status === 'online' || status === 'fault')
  const st = ensure(id, entries[id]?.code || '', {
    online,
    fault: status === 'fault' || raw?.status === 'fault',
    status: isMaint ? 'maintenance' : raw?.status ?? (online ? 'idle' : 'offline'),
  })
  if (raw) {
    st.ts = raw.ts ?? st.ts
    st.online = online
    if (raw.mode) st.mode = String(raw.mode)
    if (raw.status) st.status = isMaint ? 'maintenance' : String(raw.status)
    if (raw.values && typeof raw.values === 'object') {
      st.values = { ...st.values, ...raw.values }
    }
    if (raw.controls && typeof raw.controls === 'object') {
      for (const [key, value] of Object.entries(raw.controls)) {
        if (value && typeof value === 'object' && 'enabled' in value) {
          st.controls[key] = value as ControlState
        } else {
          delete st.controls[key]
          st.controlValues![key] = value
        }
      }
    }
    if (Array.isArray(raw.faults)) {
      st.faults = raw.faults.map((f: any) =>
        typeof f === 'string'
          ? { code: 'FAULT', level: 'error' as const, message: f }
          : { code: String(f.code ?? 'FAULT'), level: (f.level ?? 'error') as Fault['level'], message: String(f.message ?? f) },
      )
    }
    if ('nav' in raw) st.nav = raw.nav ?? null
    if ('task' in raw) st.task = raw.task ?? null
  }
  return st
}

export function hydrateDeviceState(id: string, resp: DeviceStateResp) {
  return applyRawDeviceState(id, resp.status, resp.state as Record<string, any> | null, resp.teleop)
}

export function hydrateDeviceCommands(id: string, rows: CommandLogOut[]) {
  for (let i = commands.length - 1; i >= 0; i--) {
    if (commands[i].deviceId === id && !pending.has(commandKey(id, commands[i].requestId))) commands.splice(i, 1)
  }
  const desc = runtimeDescriptorOf(id)
  const mapped: CommandRecord[] = rows.map((r) => {
    const def = desc.controls.find((c) => c.key === r.control)
    return {
      requestId: r.request_id,
      deviceId: id,
      control: r.control,
      label: r.control_label || def?.label || r.control,
      params: r.params ?? undefined,
      paramText: def ? paramText(def, r.params ?? undefined) : r.params ? JSON.stringify(r.params) : '',
      status: r.status as CmdStatus,
      message: r.message ?? undefined,
      operator: r.operator_name || '系统',
      at: fmtTs(r.created_at),
      costMs: r.cost_ms ?? undefined,
    }
  })
  commands.push(...mapped.filter(r => !pending.has(commandKey(id, r.requestId))))
}

export function hydrateDeviceLogs(id: string, rows: DeviceLogOut[]) {
  logs[id] = rows.map((r) => ({
    at: fmtTs(r.ts),
    level: (r.level === 'error' || r.level === 'warn' || r.level === 'info' ? r.level : 'info') as DeviceLog['level'],
    source: r.kind === 'cmd' ? '指令' : r.kind === 'plugin' ? '插件' : r.kind || '设备',
    message: r.code ? `[${r.code}] ${r.message}` : r.message,
  }))
}

export const stateOf = (id: string) => entries[id]?.state
export const logsOf = (id: string) => logs[id] ?? []
export const busyOf = (id: string) => busy[id]
export const cmdsOf = (id: string) => commands.filter((c) => c.deviceId === id)
export function addLog(id: string, level: DeviceLog['level'], source: string, msg: string) {
  ;(logs[id] ??= []).unshift({ at: stamp(), level, source, message: msg })
  if (logs[id].length > 200) logs[id].pop()
}

/* ---------------- 字段格式化 ---------------- */
export function warnOf(expr: string | undefined, v: unknown) {
  if (!expr || typeof v !== 'number') return false
  const m = expr.match(/^([<>]=?)\s*(-?[\d.]+)$/)
  if (!m) return false
  const n = +m[2]
  return m[1] === '<' ? v < n : m[1] === '<=' ? v <= n : m[1] === '>' ? v > n : v >= n
}
export function fmtDuration(s: number) {
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h ? `${h}h ${pad(m)}m` : `${m}m`
}
export function fmtField(f: TelemetryField, v: any): { text: string; unit?: string; warn: boolean } {
  if (v == null || v === '') return { text: '—', warn: false }
  if (f.type === 'enum') return { text: f.options?.[v] ?? String(v), warn: v === 'warn' }
  if (f.type === 'boolean') return { text: v ? '是' : '否', warn: false }
  if (f.type === 'duration') return { text: fmtDuration(Number(v)), warn: false }
  if (f.type === 'list' && Array.isArray(v)) return { text: v.map(x => typeof x === 'object' ? JSON.stringify(x) : String(x)).join('、') || '—', warn: false }
  if (typeof v === 'object' && ['gps', 'pose3d'].includes(f.type)) {
    const parts = f.type === 'gps' ? [v.lng ?? v.lon ?? v.longitude, v.lat ?? v.latitude, v.alt] : [v.x, v.y, v.z]
    return { text: parts.filter(x => x != null).join(', ') || '—', warn: false }
  }
  if (f.type === 'pose2d' && typeof v === 'object') {
    return { text: `${Number(v.x ?? 0).toFixed(1)}, ${Number(v.y ?? 0).toFixed(1)}`, unit: `${Math.round(Number(v.yaw ?? 0))}°`, warn: false }
  }
  if (typeof v === 'number') {
    return {
      text: f.type === 'percent' ? String(Math.round(v)) : v.toFixed(f.precision ?? (Number.isInteger(v) ? 0 : 1)),
      unit: f.unit,
      warn: warnOf(f.warn, v),
    }
  }
  return { text: String(v), unit: f.unit, warn: false }
}
export const fieldsBy = (d: Descriptor, display: string) => d.telemetry.filter((f) => f.display.includes(display as never))

/* ---------------- 控件可用性 ---------------- */
export function ctrlState(id: string, c: ControlDef): ControlState {
  const st = entries[id]?.state
  if (!st) return { enabled: false, reason: '设备未连接' }
  if (!useSession().can(c.permission || 'robots:control')) return { enabled: false, reason: '无操作权限' }
  if (!pluginRunning(id)) return { enabled: false, reason: '插件未运行' }
  if (!st.online || availability[id] === 'offline' || availability[id] === 'maintenance') return { enabled: false, reason: '设备离线' }
  if (c.key === 'estop') return { enabled: true }
  if (availability[id] === 'maintenance' || st.status === 'maintenance') return { enabled: false, reason: '设备维护中，仅可急停' }
  if (availability[id] === 'fault' || st.status === 'fault') return { enabled: false, reason: '设备故障，仅可急停' }
  if (st.controls?.[c.key] && !st.controls[c.key].enabled) {
    return { enabled: false, reason: st.controls[c.key].reason || '当前不可用' }
  }
  if (sending.has(id + ':' + c.key)) return { enabled: false, reason: '正在提交' }
  const b = busy[id]
  if (b && b.control === c.key) return { enabled: false, reason: '执行中' }
  if (b && c.kind === 'button') return { enabled: false, reason: `正在执行「${b.label}」` }
  return { enabled: true }
}

/* ---------------- 指令执行 ---------------- */
const paramText = (c: ControlDef, p?: Record<string, any>) =>
  !p || !c.params
    ? ''
    : c.params
        .map((d) => {
          const v = p[d.key]
          if (v == null || v === '') return ''
          return `${d.label}：${d.options?.[v] ?? v}${d.unit && d.type === 'number' ? d.unit : ''}`
        })
        .filter(Boolean)
        .join('，')

// 设备指令和业务操作共用回执通道。超时未查到服务端终态时只能标记待确认。
const sending = reactive(new Set<string>())
const commandKey = (id: string, request: string) => id + ':' + request
const terminal = (status: string) => ['succeeded', 'failed', 'timeout'].includes(status)
const pending = new Map<string, { rec: CommandRecord; resolve: (rec: CommandRecord) => void; timer?: number }>()
type Receipt = { request_id: string; status: CmdStatus; message?: string | null; cost_ms?: number | null }
const early = new Map<string, Receipt>()

function receive(id: string, data: Receipt) {
  const key = commandKey(id, data.request_id)
  const wait = pending.get(key)
  const rec = wait?.rec ?? commands.find(x => x.deviceId === id && x.requestId === data.request_id)
  if (!rec) {
    // 快速指令的 WS 消息可能先于 HTTP 响应到达。
    if (!terminal(early.get(key)?.status ?? '')) early.set(key, data)
    if (early.size > 100) early.delete(early.keys().next().value!)
    return
  }
  if (terminal(rec.status)) return
  rec.status = data.status
  rec.message = data.message ?? undefined
  rec.costMs = data.cost_ms ?? undefined
  if (!wait || (!terminal(data.status) && data.status !== 'unknown')) return
  window.clearTimeout(wait.timer)
  pending.delete(key)
  if (busy[id] === rec) delete busy[id]
  wait.resolve(rec)
}

export function trackCommand(rec: CommandRecord, timeout: number, block = true): Promise<CommandRecord> {
  const id = rec.deviceId
  const key = commandKey(id, rec.requestId)
  const token = getToken()
  const deadline = Date.now() + timeout
  commands.unshift(rec)
  if (commands.length > 500) commands.pop()
  if (block) busy[id] = rec
  return new Promise(resolve => {
    const wait = { rec, resolve, timer: undefined as number | undefined }
    pending.set(key, wait)
    const queued = early.get(key)
    if (queued) {
      early.delete(key)
      receive(id, queued)
    }
    const poll = async () => {
      if (!pending.has(key)) return
      if (!token || token !== getToken()) {
        receive(id, { request_id: rec.requestId, status: 'unknown', message: '登录已失效，停止查询指令回执' })
        return
      }
      try {
        const page = await devicesApi.listCommands(Number(id), { size: 100 })
        const row = page.items.find(x => x.request_id === rec.requestId)
        if (row && terminal(row.status)) receive(id, { ...row, status: row.status as CmdStatus })
      } catch { /* 等待推送或下次补查 */ }
      if (!pending.has(key)) return
      if (Date.now() >= deadline) {
        receive(id, { request_id: rec.requestId, status: 'unknown', message: '未收到最终回执，请核对执行记录' })
      } else wait.timer = window.setTimeout(poll, Math.min(10000, deadline - Date.now()))
    }
    if (pending.has(key)) wait.timer = window.setTimeout(poll, Math.min(timeout, 3500))
  })
}

export async function execute(id: string, c: ControlDef, params?: Record<string, any>): Promise<CommandRecord> {
  const allowed = ctrlState(id, c)
  if (!allowed.enabled) throw new Error(allowed.reason)
  if (!runtimeDescriptorOf(id).controls.includes(c) || c.kind === 'joystick') throw new Error('控件已变化，请刷新后重试')
  const key = id + ':' + c.key
  const operator = useSession().info.user
  sending.add(key)
  try {
    const accepted = await devicesApi.sendCommand(Number(id), { control: c.key, params: params ?? {} })
    if (!accepted.accepted || !accepted.request_id) throw new Error('指令未受理')
    const rec = reactive<CommandRecord>({
      requestId: accepted.request_id, deviceId: id, control: c.key, label: c.label,
      params, paramText: paramText(c, params), status: 'accepted', operator, at: stamp(),
    })
    const result = await trackCommand(rec, accepted.timeout_ms || 30000, c.key !== 'estop')
    if (operator !== useSession().info.user || !getToken()) return result
    if (result.status === 'succeeded') message.success(c.label + ' · 设备已确认')
    else if (result.status === 'unknown') message.warning(c.label + ' · ' + result.message)
    else message.error(c.label + ' · ' + (result.message || '执行失败'))
    return result
  } finally {
    sending.delete(key)
  }
}

const watchers = new Map<string, { count: number; stop: () => void }>()
export function watchDeviceWs(numId: number): () => void {
  const id = String(numId)
  const channels = [`device.${numId}.state`, `device.${numId}.cmd`, `device.${numId}.log`]
  if (!watchers.has(id)) {
    const stop = wsClient.subscribe(channels, (msg) => {
      const data = msg.data as Record<string, any> | undefined
      if (!data) return
      if (msg.type === 'device.state') {
        applyRawDeviceState(id, availability[id], { ts: msg.ts, ...data })
      } else if (msg.type === 'device.cmd' && data.request_id) {
        receive(id, data as Receipt)
      } else if (msg.type === 'device.log' || msg.type === 'device.event') {
        addLog(id, data.level === 'error' || data.level === 'warn' ? data.level : 'info',
          String(data.kind ?? '设备'), String(data.message ?? ''))
      }
    })
    watchers.set(id, { count: 0, stop })
  }
  const watcher = watchers.get(id)!
  watcher.count++
  return () => {
    if (--watcher.count === 0) {
      watcher.stop()
      watchers.delete(id)
    }
  }
}
