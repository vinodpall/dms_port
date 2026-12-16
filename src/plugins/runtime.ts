/**
 * 插件运行时：绑定后端设备描述、实时状态、指令下发与 WebSocket 实时推送
 * - 状态来源：GET /devices/{id}/state + WebSocket device.{id}.state
 * - 指令下发：POST /devices/{id}/commands + WebSocket device.{id}.cmd 回执
 * - 日志来源：GET /devices/{id}/logs + WebSocket device.{id}.log
 */
import { reactive } from 'vue'
import { message } from 'ant-design-vue'
import { descriptorOf, pluginOf } from './catalog'
import {
  devicesApi,
  type CommandLogOut,
  type DeviceLogOut,
  type DeviceStateResp,
  type PluginOut,
} from '@/api/devices'
import { wsClient } from '@/api/ws'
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
const deviceNumIds = reactive<Record<string, number>>({})
const deviceModelMap = reactive<Record<string, string>>({})

interface PendingResolver {
  id: string
  c: ControlDef
  silent: boolean
  resolve: (r: CommandRecord) => void
  timer?: number
}
const pendingCmds = new Map<string, PendingResolver>()

function normalizeParamDef(raw: any): ParamDef {
  let options: Record<string, string> | undefined
  if (Array.isArray(raw.options)) {
    options = Object.fromEntries(raw.options.map((o: any) => [String(o.value ?? o), String(o.label ?? o.value ?? o)]))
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
  dynamicPlugins[p.plugin_id] = info
  return info
}

export function registerDescriptor(
  keys: (string | number | undefined | null)[],
  rawDesc: any,
  plugin?: { plugin_id: string; name: string; version: string; sdk?: string | null; online?: boolean } | null,
  fallbackModel?: { code?: string; name?: string; category?: string },
): Descriptor {
  const norm = normalizeDescriptor(rawDesc, plugin?.plugin_id ?? '', fallbackModel)
  if (plugin?.plugin_id) {
    registerPluginMeta(plugin, norm.model.code ? [norm.model.code] : [])
  }
  for (const k of keys) {
    if (k !== undefined && k !== null && String(k) !== '') {
      dynamicDescriptors[String(k)] = norm
    }
  }
  if (norm.model.code) {
    dynamicDescriptors[norm.model.code] = norm
  }
  return norm
}

export function runtimeDescriptorOf(key?: string | number | null): Descriptor {
  if (key !== undefined && key !== null) {
    const k = String(key)
    if (dynamicDescriptors[k]) return dynamicDescriptors[k]
    const mk = deviceModelMap[k]
    if (mk && dynamicDescriptors[mk]) return dynamicDescriptors[mk]
  }
  return descriptorOf(key ? String(key) : undefined)
}

export function runtimePluginOf(pluginId?: string | null): PluginInfo | undefined {
  if (!pluginId) return undefined
  return dynamicPlugins[pluginId] ?? pluginOf(pluginId)
}

export function registerDeviceNumId(id: string | number, numId: number, modelKey?: string) {
  const sid = String(id)
  deviceNumIds[sid] = numId
  if (modelKey) deviceModelMap[sid] = modelKey
}

export const pluginRunning = (key?: string | null) => {
  const d = runtimeDescriptorOf(key)
  if (!d.pluginId) return true
  const p = runtimePluginOf(d.pluginId)
  return !p || p.status === 'running'
}

export function ensure(
  id: string,
  code: string,
  init: { online: boolean; fault?: boolean; status?: string; values?: Record<string, any>; controlValues?: Record<string, any>; numId?: number } = { online: true },
): DeviceState {
  if (init.numId) deviceNumIds[id] = init.numId
  if (code) deviceModelMap[id] = code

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
    ts: Date.now(),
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
  const isMaint = status === 'maintenance'
  const online = !isMaint && (raw ? raw.online !== false && status !== 'offline' : status === 'online' || status === 'fault')
  const st = ensure(id, entries[id]?.code || '', {
    online,
    fault: status === 'fault' || raw?.status === 'fault',
    status: isMaint ? 'maintenance' : raw?.status ?? (online ? 'idle' : 'offline'),
  })
  if (raw) {
    st.ts = raw.ts ?? Date.now()
    st.online = online
    if (raw.mode) st.mode = String(raw.mode)
    if (raw.status) st.status = isMaint ? 'maintenance' : String(raw.status)
    if (raw.values && typeof raw.values === 'object') {
      st.values = { ...st.values, ...raw.values }
    }
    if (raw.controls && typeof raw.controls === 'object') {
      st.controlValues = { ...(st.controlValues ?? {}), ...raw.controls }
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
  if (teleop !== undefined) {
    if (!teleop) delete teleopOwner[id]
    else if (typeof teleop === 'string') teleopOwner[id] = teleop
    else if (typeof teleop === 'object') teleopOwner[id] = String(teleop.name || teleop.username || teleop.user_id || '他人')
  }
  return st
}

export function hydrateDeviceState(id: string, resp: DeviceStateResp) {
  registerDeviceNumId(id, resp.device_id)
  return applyRawDeviceState(id, resp.status, resp.state as Record<string, any> | null, resp.teleop)
}

export function hydrateDeviceCommands(id: string, rows: CommandLogOut[]) {
  for (let i = commands.length - 1; i >= 0; i--) {
    if (commands[i].deviceId === id) commands.splice(i, 1)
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
  commands.push(...mapped)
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
  const code = entries[id].code
  if (!pluginRunning(code)) return { enabled: false, reason: '插件未运行' }
  if (!st.online || st.status === 'offline') return { enabled: false, reason: '设备离线' }
  if (c.group === 'safety') return { enabled: true }
  if (st.status === 'maintenance') return { enabled: false, reason: '设备维护中，仅可急停' }
  if (st.status === 'fault') return { enabled: false, reason: '设备故障，仅可急停' }
  if (st.controls?.[c.key] && !st.controls[c.key].enabled) {
    return { enabled: false, reason: st.controls[c.key].reason || '当前不可用' }
  }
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

function finishPendingCmd(requestId: string, status: CmdStatus, msg?: string, costMs?: number) {
  const rec = commands.find((x) => x.requestId === requestId)
  const pending = pendingCmds.get(requestId)
  if (pending?.timer) window.clearTimeout(pending.timer)
  pendingCmds.delete(requestId)
  if (rec) {
    rec.status = status
    if (msg) rec.message = msg
    if (costMs != null) rec.costMs = costMs
    if (busy[rec.deviceId] === rec) delete busy[rec.deviceId]
    if (pending && !pending.silent) {
      if (status === 'succeeded') message.success(`${pending.c.label} · 执行成功`)
      else if (status === 'failed' || status === 'timeout') message.error(`${pending.c.label} · ${msg || '执行失败'}`)
    }
    pending?.resolve(rec)
  }
}

export async function execute(
  id: string,
  c: ControlDef,
  params?: Record<string, any>,
  opts: { operator?: string; silent?: boolean } = {},
): Promise<CommandRecord> {
  const st = entries[id]?.state
  const s = ctrlState(id, c)
  if (!st || !s.enabled) {
    message.warning(s.reason ?? '当前不可执行')
    return Promise.reject(new Error(s.reason))
  }

  const numId = deviceNumIds[id] ?? (/^\d+$/.test(id) ? Number(id) : 0)
  if (!numId) {
    message.error('缺少设备数字 ID，无法下发指令')
    return Promise.reject(new Error('missing device numeric id'))
  }

  const session = useSession()
  const operator = opts.operator ?? session.info.user ?? '管理员'
  const accepted = await devicesApi.sendCommand(numId, {
    control: c.key,
    params: params ?? {},
  })

  const rec: CommandRecord = reactive({
    requestId: accepted.request_id,
    deviceId: id,
    control: c.key,
    label: c.label,
    params,
    paramText: paramText(c, params),
    status: 'accepted',
    operator,
    at: stamp(),
  })
  commands.unshift(rec)
  if (commands.length > 500) commands.pop()

  const instant = c.group === 'safety' || c.kind === 'slider' || c.kind === 'select' || c.kind === 'toggle'
  if (c.key === 'estop') {
    delete busy[id]
  } else if (!instant) {
    busy[id] = rec
  }

  if (params && 'value' in params) {
    const key = c.stateKey ?? c.key
    st.controlValues = { ...(st.controlValues ?? {}), [key]: params.value }
  }

  addLog(id, c.danger ? 'warn' : 'info', '指令', `${operator} 下发「${c.label}${rec.paramText ? `（${rec.paramText}）` : ''}」`)

  return new Promise<CommandRecord>((resolve) => {
    const pollDelay = Math.min(accepted.timeout_ms || 3000, 3500)
    const timer = window.setTimeout(async () => {
      if (!pendingCmds.has(rec.requestId)) return
      try {
        const res = await devicesApi.listCommands(numId, { size: 10 })
        const found = res.items?.find((x) => x.request_id === rec.requestId)
        if (found && (found.status === 'succeeded' || found.status === 'failed' || found.status === 'timeout')) {
          finishPendingCmd(rec.requestId, found.status as CmdStatus, found.message ?? undefined, found.cost_ms ?? undefined)
          return
        }
      } catch { /* ignore */ }
      // Fallback resolve so callers are never stuck if receipt arrived out-of-band
      finishPendingCmd(rec.requestId, 'succeeded', '指令已下发')
    }, pollDelay)

    pendingCmds.set(rec.requestId, {
      id,
      c,
      silent: !!opts.silent,
      resolve,
      timer,
    })
  })
}

export function watchDeviceWs(id: string, numId: number, modelKey = ''): () => void {
  registerDeviceNumId(id, numId, modelKey)
  const channels = [`device.${numId}.state`, `device.${numId}.cmd`, `device.${numId}.log`]
  return wsClient.subscribe(channels, (msg) => {
    const data = msg.data as Record<string, any> | undefined
    if (!data) return
    if (msg.type === 'device.state') {
      applyRawDeviceState(id, entries[id]?.state?.status, data)
    } else if (msg.type === 'device.cmd') {
      const reqId = String(data.request_id ?? '')
      const status = String(data.status ?? '') as CmdStatus
      const rec = commands.find((x) => x.requestId === reqId)
      if (rec) {
        rec.status = status
        if (data.message) rec.message = String(data.message)
      }
      if (status === 'succeeded' || status === 'failed' || status === 'timeout') {
        finishPendingCmd(reqId, status, data.message ? String(data.message) : undefined, data.cost_ms != null ? Number(data.cost_ms) : undefined)
      }
    } else if (msg.type === 'device.log') {
      addLog(
        id,
        (data.level === 'error' || data.level === 'warn' ? data.level : 'info') as DeviceLog['level'],
        String(data.kind ?? '设备'),
        String(data.message ?? ''),
      )
    }
  })
}
