import { reactive } from 'vue'
import { descriptorOf } from '@/plugins/catalog'
import type { ModelOverride } from '@/api/devices'

/**
 * 机器人设备数据模型（设备管理模块）
 * 三层结构：设备类型（决定展示哪些实时指标、能否遥操作）→ 型号（规格、摄像头）→ 设备（具体某一台）
 */
/** 设备类型 ID */
export type DeviceType = string
/** 类型图标 */
export type GlyphKey = 'quadruped' | 'ugv' | 'uav' | 'humanoid' | 'service' | 'generic'
export type DeviceStatus = 'online' | 'offline' | 'fault' | 'maintenance'

/** 实时指标（详情页按类型取用） */
export type MetricKey = 'battery' | 'speed' | 'alt' | 'gait' | 'joint' | 'latency'

export interface DeviceModel {
  id: string
  numId?: number
  code?: string
  type: DeviceType
  categoryName?: string | null
  name: string
  vendor: string
  protocol: 'ROS2' | 'SDK' | 'MAVLink' | 'HTTP' | 'WebSocket'
  cameras: string[]
  image?: string
  spec: { speed: string; endurance: string; payload: string; weight: string }
  voltMin?: number
  voltMax?: number
  size?: string
  pluginId?: string | null
  pluginOnline?: boolean | null
  source?: string
  capabilities?: string[]
  override?: ModelOverride | null
  deviceCount?: number
  version?: number
  tags?: string[]
}

export interface Telemetry {
  speed: number
  latency: number
  x: number; y: number; yaw: number
  alt?: number
  gait?: string
  joint?: '正常' | '异常'
}

export interface Device {
  id: string
  numId?: number
  code?: string
  sn: string
  name: string
  type: DeviceType
  categoryName?: string | null
  modelId: string
  modelNumId?: number
  modelCode?: string | null
  modelName?: string | null
  vendor?: string | null
  pluginId?: string | null
  pluginOnline?: boolean | null
  capabilities?: string[]
  status: DeviceStatus
  runStatus?: string | null
  mode?: string | null
  battery: number
  ip: string
  publicIp?: string
  cameraIps?: string[]
  area: string
  sceneId?: number | null
  sceneName?: string | null
  firmware: string
  commissioned: string
  lastSeen: string
  remark?: string
  version?: number
  /** 插件声明的接入参数 */
  conn?: Record<string, string | number>
  tm: Telemetry
}

export interface TypeMeta { label: string; color: string; teleop: boolean; metrics: MetricKey[]; icon: GlyphKey; img?: string }
/** 设备类型注册表（响应式，从 /device-categories 同步并支持类型管理增删改） */
export const TYPE_META = reactive<Record<DeviceType, TypeMeta>>({
  quadruped: { label: '机器狗', color: '#5B9BFF', teleop: true, metrics: ['battery', 'speed', 'gait', 'latency'], icon: 'quadruped' },
  ugv: { label: '无人车', color: '#45E3A8', teleop: true, metrics: ['battery', 'speed', 'latency'], icon: 'ugv' },
  uav: { label: '无人机', color: '#B48CFF', teleop: true, metrics: ['battery', 'speed', 'alt', 'latency'], icon: 'uav' },
  humanoid: { label: '人形机器人', color: '#2ED3E6', teleop: true, metrics: ['battery', 'joint', 'latency'], icon: 'humanoid' },
  service: { label: '服务机器人', color: '#FF9F6B', teleop: true, metrics: ['battery', 'latency'], icon: 'service' },
})
export const TYPES = reactive<DeviceType[]>(Object.keys(TYPE_META))
export const typeMeta = (t: DeviceType): TypeMeta => TYPE_META[t] ?? { label: t, color: '#2ED3E6', teleop: false, metrics: ['battery', 'latency'], icon: 'generic' }

export const STATUS_META: Record<DeviceStatus, { label: string; badge: 'processing' | 'success' | 'warning' | 'default' | 'error' }> = {
  online: { label: '在线', badge: 'success' },
  offline: { label: '离线', badge: 'default' },
  fault: { label: '故障', badge: 'error' },
  maintenance: { label: '维护中', badge: 'warning' },
}
export const STATUSES = Object.keys(STATUS_META) as DeviceStatus[]

/** 在线 = 在线或故障（故障设备仍能上报状态） */
export const isOnline = (d: Device) => d.status === 'online' || d.status === 'fault'
/** 是否具备遥操作能力 */
export const hasTeleop = (d: Device) => {
  if (d.capabilities?.length) {
    return d.capabilities.includes('teleop') || d.capabilities.includes('posture') || d.capabilities.includes('action') || d.capabilities.includes('skill')
  }
  const x = descriptorOf(d.modelCode || d.modelId)
  return x.capabilities.includes('teleop') || x.controls.some((c) => c.group !== 'navigation' && c.group !== 'task')
}
/** 可遥操作：具备能力且设备在线、无故障非维护 */
export const canTeleop = (d: Device) => hasTeleop(d) && d.status === 'online'

