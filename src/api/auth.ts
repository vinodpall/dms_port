import { api } from './client'

export interface LoginParams {
  username: string
  password: string
  remember?: boolean
}

export interface RoleBrief {
  id: number | null
  code: string | null
  name: string | null
}

export interface UserBrief {
  id: number
  username: string
  full_name: string
  dept?: string | null
  avatar_url?: string | null
}

export interface LoginOut {
  access_token: string
  token_type: string
  expires_in: number
  must_reset_pwd: boolean
  user: UserBrief
  role: RoleBrief
  roles: RoleBrief[]
  pages: string[]
  actions: string[]
}

export interface MeUser extends UserBrief {
  phone?: string | null
  email?: string | null
  must_reset_pwd: boolean
  preferences?: Record<string, unknown> | null
  last_login_at?: string | null
  last_login_ip?: string | null
}

export interface MeOut {
  user: MeUser
  role: RoleBrief
  roles: RoleBrief[]
  pages: string[]
  actions: string[]
  data_scope: Record<string, unknown>
  is_all: boolean
  unread_notifications: number
}

export interface NotificationOut {
  id: number
  category: string
  title: string
  content?: string | null
  link?: string | null
  is_read: boolean
  created_at: string
}

export interface NotificationPage {
  items: NotificationOut[]
  total: number
  page: number
  size: number
  pages: number
}

export interface WsTicketOut {
  ticket: string
  expires_in: number
}

export const authApi = {
  login: (data: LoginParams) => api.post<LoginOut>('/auth/login', data, { skipAuth: true }),
  logout: () => api.post<null>('/auth/logout'),
  me: () => api.get<MeOut>('/auth/me'),
  changePassword: (data: { old_password: string; new_password: string }) =>
    api.post<Record<string, unknown>>('/auth/password', data),
  updatePreferences: (preferences: Record<string, unknown>) =>
    api.put<Record<string, unknown>>('/auth/preferences', { preferences }),
  getNotifications: (params?: { unread_only?: boolean; page?: number; size?: number; sort?: string }) =>
    api.get<NotificationPage>('/auth/notifications', params),
  readNotifications: (data: { ids?: number[] | null; all?: boolean }) =>
    api.post<Record<string, unknown>>('/auth/notifications/read', data),
  wsTicket: () => api.post<WsTicketOut>('/auth/ws-ticket'),
}

