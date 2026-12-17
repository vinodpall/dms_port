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
