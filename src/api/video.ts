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

// 通道列表包含源地址，业务首页的摘要通常只有插件标识与播放地址。
export function channelMessage(c?: VideoChannel, pluginId?: string | null) {
  if (!c?.whep_url || ['disabled', 'no_source', 'offline'].includes(c.status)) return '无视频流'
  const testCard = c.source_url
    ? /(?:^|\/)sim-testcard\/?(?:[?#]|$)/i.test(c.source_url)
    : pluginId === 'simulator' && !c.manual_source
  return testCard ? '无视频流' : ''
}
