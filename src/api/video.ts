import { api } from './client'
import type { PageResult } from './system'

export interface VideoChannel {
  id?: number
  channel_id?: number
  device_id?: number
  device_name?: string
  key?: string
  video_key?: string
  name?: string
  label?: string
  status: string
  status_message?: string | null
  codec?: string | null
  source_url?: string | null
  manual_source?: boolean
  whep_url?: string | null
  whep_sub_url?: string | null
}

export const videoApi = {
  channels: (deviceId?: number) => api.get<PageResult<VideoChannel>>('/video/channels', { device_id: deviceId, size: 100 }),
  wall: () => api.get<{ name: string; channels: VideoChannel[] }[]>('/video/wall'),
}

export function channelMessage(c?: VideoChannel) {
  if (!c) return '暂无视频通道'
  if (c.status === 'disabled') return '通道已停用'
  if (c.status === 'no_source') return '未配置视频源'
  if (c.status === 'offline') return c.status_message || '通道离线'
  return c.whep_url ? '' : '暂无播放地址'
}

// 业务首页只给出播放端点，缺少源地址时按模拟插件识别。手动配置的相机仍可直接播放。
export function isTestPattern(c: VideoChannel, pluginId?: string | null) {
  if (c.source_url) return /(?:^|\/)sim-testcard\/?(?:[?#]|$)/i.test(c.source_url)
  return pluginId === 'simulator' && !c.manual_source
}
