import { api, buildApiUrl, getToken } from './client'

export interface SettingItem {
  key: string
  value: unknown
  description?: string | null
  version: number
  editable: boolean
  updated_at?: string | null
}

export interface SettingsOut {
  items: SettingItem[]
}

export interface SettingsUpdateIn {
  items: Record<string, unknown>
  versions?: Record<string, number> | null
}

export interface WhitelistOut {
  id: number
  cidr: string
  remark?: string | null
  created_by?: number | null
  created_at: string
}

export interface WhitelistCreateIn {
  cidr: string
  remark?: string | null
}

export interface AuditLogOut {
  id: number
  code: string
  trace_id: string
  user_id?: number | null
  user_name: string
  role_name: string
  module: string
  action: string
  target_type?: string | null
  target_id?: string | null
  target_desc?: string | null
  status: string
  summary?: string | null
  ip?: string | null
  created_at: string
}

export interface AuditLogDetail extends AuditLogOut {
  request_method?: string | null
  request_path?: string | null
  request_body?: unknown
  response_code?: number | null
  detail?: unknown
}

export interface AuditStats {
  total: number
  success: number
  warn: number
  failed: number
}

export interface PageResult<T> {
  items: T[]
  total: number
  page: number
  size: number
  pages: number
}

export interface AuditLogParams {
  keyword?: string
  module?: string
  status?: string
  user_id?: number
  range?: string
  start?: string
  end?: string
  page?: number
  size?: number
  sort?: string
}

export const systemApi = {
  getSettings: () => api.get<SettingsOut>('/system/settings'),
  updateSettings: (data: SettingsUpdateIn) => api.put<SettingsOut>('/system/settings', data),
  listWhitelist: () => api.get<WhitelistOut[]>('/system/ip-whitelist'),
  addWhitelist: (data: WhitelistCreateIn) => api.post<WhitelistOut>('/system/ip-whitelist', data),
  removeWhitelist: (wid: number) => api.del<null>(`/system/ip-whitelist/${wid}`),
  listAuditLogs: (params?: AuditLogParams) =>
    api.get<PageResult<AuditLogOut>>('/audit-logs', params as Record<string, unknown>),
  getAuditStats: () => api.get<AuditStats>('/audit-logs/stats'),
  getAuditDetail: (logId: number) => api.get<AuditLogDetail>(`/audit-logs/${logId}`),
  async exportAuditLogs(params?: Omit<AuditLogParams, 'page' | 'size' | 'sort'>): Promise<Blob> {
    const url = buildApiUrl('/audit-logs/export', params as Record<string, unknown>)
    const headers = new Headers()
    const token = getToken()
    if (token) headers.set('Authorization', `Bearer ${token}`)
    const res = await fetch(url, { headers })
    if (!res.ok) throw new Error(`导出失败: HTTP ${res.status}`)
    return res.blob()
  },
}
