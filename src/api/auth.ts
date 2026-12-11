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

export const authApi = {
  login: (data: LoginParams) => api.post<LoginOut>('/auth/login', data, { skipAuth: true }),
  logout: () => api.post<null>('/auth/logout'),
  me: () => api.get<MeOut>('/auth/me'),
  changePassword: (data: { old_password: string; new_password: string }) =>
    api.post<Record<string, unknown>>('/auth/password', data),
  updatePreferences: (preferences: Record<string, unknown>) =>
    api.put<Record<string, unknown>>('/auth/preferences', { preferences }),
}
