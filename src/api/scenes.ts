import { api } from './client'
import type { PageResult } from './system'
import type { PlanItem, SceneStatus } from '@/mock/scenes'

export interface SceneOut {
  id: number
  code: string
  name: string
  type: string
  status: SceneStatus
  area?: number | null
  capacity?: number | null
  open_hours?: string | null
  owner?: string | null
  location?: string | null
  difficulty?: number | null
  description?: string | null
  tags?: string[] | null
  site?: [number, number, number, number] | number[] | null
  facility_count: number
  facility_abnormal: number
  device_count: number
  upcoming_bookings: number
  version: number
  created_at?: string | null
}

export interface LifecycleOut {
  id: number
  from_status?: string | null
  status: SceneStatus
  remark?: string | null
  operator_name?: string | null
  created_at?: string | null
}

export interface SceneDetailOut extends SceneOut {
  plan?: PlanItem[] | null
  lifecycle: LifecycleOut[]
}

export interface SceneStatusOut extends SceneOut {
  affected_bookings: number
}

export interface SceneIn {
  name: string
  type: string
  area?: number | null
  capacity?: number | null
  open_hours?: string | null
  owner?: string | null
  location?: string | null
  difficulty?: number | null
  description?: string | null
  tags?: string[]
  site?: number[] | null
  remark?: string | null
}

export interface SceneUpdateIn {
  name?: string | null
  type?: string | null
  area?: number | null
  capacity?: number | null
  open_hours?: string | null
  owner?: string | null
  location?: string | null
  difficulty?: number | null
  description?: string | null
  tags?: string[] | null
  site?: number[] | null
  version?: number | null
}

export interface SceneStatusIn {
  status: SceneStatus
  remark?: string | null
}

export interface PlanIn {
  plan: PlanItem[]
  version?: number | null
}

export interface SceneEventOut {
  id: number
  scene_id: number
  scene_name: string
  kind: string
  level: string
  message: string
  created_at?: string | null
}

export interface SceneDeviceOut {
  id: number
  code: string
  name: string
  sn: string
  model_id: number
  model_name?: string | null
  category_name?: string | null
  status: string
  battery?: number | null
  area?: string | null
  scene_id?: number | null
  scene_name?: string | null
}

export type FacilityStatusKey = 'normal' | 'damaged' | 'repairing' | 'scrapped'

export interface FacilityOut {
  id: number
  code: string
  scene_id: number
  scene_name?: string | null
  name: string
  category: string
  qty: number
  spec?: string | null
  installed_at?: string | null
  status: FacilityStatusKey
  remark?: string | null
  created_at?: string | null
}

export interface FacilityPage extends PageResult<FacilityOut> {
  stats?: Record<string, number>
}

export interface FacilityIn {
  scene_id: number
  name: string
  category: string
  qty?: number
  spec?: string | null
  installed_at?: string | null
  status?: FacilityStatusKey
  remark?: string | null
}

export interface FacilityUpdateIn {
  name?: string | null
  category?: string | null
  qty?: number | null
  spec?: string | null
  installed_at?: string | null
  status?: FacilityStatusKey | null
  remark?: string | null
}

export type BookingStatusKey = 'confirmed' | 'pending' | 'cancelled'

export interface BookingOut {
  id: number
  code: string
  scene_id: number
  scene_name?: string | null
  booking_date: string
  time_start: string
  time_end: string
  team: string
  purpose?: string | null
  status: BookingStatusKey
  cancel_reason?: string | null
  created_by?: number | null
  created_by_name?: string | null
  confirmed_at?: string | null
  created_at?: string | null
}

export interface BookingIn {
  scene_id: number
  booking_date: string
  time_start: string
  time_end: string
  team: string
  purpose?: string | null
}

export interface BookingCheckOut {
  conflict?: boolean
  has_conflict?: boolean
  conflicts?: BookingOut[]
  message?: string
  [k: string]: unknown
}

export interface SceneListParams {
  keyword?: string
  type?: string
  status?: string
  bookable?: boolean
  page?: number
  size?: number
  sort?: string
}

export interface FacilityListParams {
  scene_id?: number
  category?: string
  status?: string
  abnormal?: boolean
  keyword?: string
  page?: number
  size?: number
  sort?: string
}

export interface BookingListParams {
  scene_id?: number
  status?: string
  date_from?: string
  date_to?: string
  team?: string
  mine?: boolean
  page?: number
  size?: number
  sort?: string
}

export const scenesApi = {
  // 场景
  options: () => api.get<Record<string, unknown>>('/scenes/options'),
  overview: () => api.get<Record<string, unknown>>('/scenes/overview'),
  screen: (days?: number) => api.get<Record<string, unknown>>('/scenes/screen', days ? { days } : undefined),
  events: (params?: { scene_id?: number; limit?: number }) =>
    api.get<SceneEventOut[]>('/scenes/events', params as Record<string, unknown>),
  list: (params?: SceneListParams) =>
    api.get<PageResult<SceneOut>>('/scenes', params as Record<string, unknown>),
  create: (data: SceneIn) => api.post<SceneOut>('/scenes', data),
  get: (sceneId: number) => api.get<SceneDetailOut>(`/scenes/${sceneId}`),
  update: (sceneId: number, data: SceneUpdateIn) => api.put<SceneOut>(`/scenes/${sceneId}`, data),
  delete: (sceneId: number) => api.del<null>(`/scenes/${sceneId}`),
  changeStatus: (sceneId: number, data: SceneStatusIn) =>
    api.post<SceneStatusOut>(`/scenes/${sceneId}/status`, data),
  savePlan: (sceneId: number, data: PlanIn) =>
    api.put<SceneDetailOut>(`/scenes/${sceneId}/plan`, data),
  listDevices: (sceneId: number) => api.get<SceneDeviceOut[]>(`/scenes/${sceneId}/devices`),
  assignDevices: (sceneId: number, ids: number[]) =>
    api.post<Record<string, number>>(`/scenes/${sceneId}/devices/assign`, { ids }),
  removeDevices: (sceneId: number, ids: number[]) =>
    api.post<Record<string, number>>(`/scenes/${sceneId}/devices/remove`, { ids }),

  // 场景设施
  listFacilities: (params?: FacilityListParams) =>
    api.get<FacilityPage>('/scene-facilities', params as Record<string, unknown>),
  createFacility: (data: FacilityIn) => api.post<FacilityOut>('/scene-facilities', data),
  updateFacility: (facilityId: number, data: FacilityUpdateIn) =>
    api.put<FacilityOut>(`/scene-facilities/${facilityId}`, data),
  deleteFacility: (facilityId: number) => api.del<null>(`/scene-facilities/${facilityId}`),

  // 场景预约
  listBookings: (params?: BookingListParams) =>
    api.get<PageResult<BookingOut>>('/scene-bookings', params as Record<string, unknown>),
  createBooking: (data: BookingIn) => api.post<BookingOut>('/scene-bookings', data),
  calendarBookings: (params: { date_from?: string; date_to?: string; scene_id?: number }) =>
    api.get<BookingOut[]>('/scene-bookings/calendar', params as Record<string, unknown>),
  checkBooking: (data: BookingIn) => api.post<BookingCheckOut>('/scene-bookings/check', data),
  confirmBooking: (bookingId: number) =>
    api.post<BookingOut>(`/scene-bookings/${bookingId}/confirm`),
  cancelBooking: (bookingId: number, reason?: string | null) =>
    api.post<BookingOut>(`/scene-bookings/${bookingId}/cancel`, { reason: reason ?? null }),
}
