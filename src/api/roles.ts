import { api } from './client'

export interface RoleListItem {
  id: number
  role_code: string
  role_name: string
  description?: string | null
  is_builtin: boolean
  is_all: boolean
  sort_order: number
  version: number
  member_count: number
  page_count: number
  action_count: number
  created_at: string
  updated_at: string
}

export interface RoleMember {
  id: number
  username: string
  full_name: string
  is_active: boolean
}

export interface RoleDetail extends RoleListItem {
  data_scope?: Record<string, unknown> | null
  permission_codes: string[]
  members: RoleMember[]
}

export interface PermissionOut {
  id: number
  perm_code: string
  perm_name: string
  perm_type: string
  module: string
  parent_code?: string | null
  description?: string | null
}

export interface PermissionGroup {
  module: string
  page?: PermissionOut | null
  actions: PermissionOut[]
}

export interface RoleCreateIn {
  role_code: string
  role_name: string
  description?: string | null
  permission_codes?: string[]
  data_scope?: Record<string, unknown> | null
  copy_from_role_id?: number | null
  sort_order?: number
}

export interface RoleUpdateIn {
  role_name?: string | null
  description?: string | null
  permission_codes?: string[] | null
  data_scope?: Record<string, unknown> | null
  sort_order?: number | null
  version: number
}

export const rolesApi = {
  list: () => api.get<RoleListItem[]>('/roles'),
  getPermissions: () => api.get<PermissionGroup[]>('/roles/permissions'),
  get: (roleId: number) => api.get<RoleDetail>(`/roles/${roleId}`),
  create: (data: RoleCreateIn) => api.post<RoleDetail>('/roles', data),
  update: (roleId: number, data: RoleUpdateIn) => api.put<RoleDetail>(`/roles/${roleId}`, data),
  delete: (roleId: number) => api.del<null>(`/roles/${roleId}`),
}
