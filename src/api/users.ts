import { api } from './client'

export interface RoleTag {
  id: number
  role_code: string
  role_name: string
}

export interface UserOut {
  id: number
  username: string
  full_name: string
  dept?: string | null
  phone?: string | null
  email?: string | null
  avatar_url?: string | null
  primary_role_id?: number | null
  is_active: boolean
  must_reset_pwd: boolean
  last_login_at?: string | null
  last_login_ip?: string | null
  created_at: string
  updated_at: string
  roles: RoleTag[]
}

export interface UserStats {
  total: number
  active: number
  inactive: number
  must_reset: number
}

export interface UserPage {
  items: UserOut[]
  total: number
  page: number
  size: number
  pages: number
  stats: UserStats
}

export interface UserCreateIn {
  username: string
  full_name: string
  dept?: string | null
  phone?: string | null
  email?: string | null
  role_ids: number[]
  primary_role_id?: number | null
  password?: string | null
}

export interface UserCreateOut {
  user: UserOut
  initial_password: string
}

export interface UserUpdateIn {
  full_name?: string | null
  dept?: string | null
  phone?: string | null
  email?: string | null
  avatar_url?: string | null
  role_ids?: number[] | null
  primary_role_id?: number | null
}

export interface ResetPasswordOut {
  temp_password: string
}

export interface UserListParams {
  keyword?: string
  role_id?: number
  role_code?: string
  is_active?: boolean
  must_reset_pwd?: boolean
  page?: number
  size?: number
  sort?: string
}

export const usersApi = {
  list: (params?: UserListParams) => api.get<UserPage>('/users', params as Record<string, unknown>),
  get: (userId: number) => api.get<UserOut>(`/users/${userId}`),
  create: (data: UserCreateIn) => api.post<UserCreateOut>('/users', data),
  update: (userId: number, data: UserUpdateIn) => api.put<UserOut>(`/users/${userId}`, data),
  delete: (userId: number) => api.del<null>(`/users/${userId}`),
  enable: (userId: number) => api.post<UserOut>(`/users/${userId}/enable`),
  disable: (userId: number) => api.post<UserOut>(`/users/${userId}/disable`),
  resetPassword: (userId: number) => api.post<ResetPasswordOut>(`/users/${userId}/reset-password`),
}
