import { lsGet, lsSet } from '@/utils'

export const TOKEN_KEY = 'dms_port_access_token'
export const PROFILE_KEY = 'dms_port_user_profile'

export function getToken(): string | null {
  return lsGet(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string, remember = true): void {
  if (remember) {
    lsSet(TOKEN_KEY, token)
    try { sessionStorage.removeItem(TOKEN_KEY) } catch { /* ignore */ }
  } else {
    try {
      localStorage.removeItem(TOKEN_KEY)
      sessionStorage.setItem(TOKEN_KEY, token)
    } catch {
      lsSet(TOKEN_KEY, token)
    }
  }
}

export function removeToken(): void {
  try { localStorage.removeItem(TOKEN_KEY) } catch { /* ignore */ }
  try { sessionStorage.removeItem(TOKEN_KEY) } catch { /* ignore */ }
  try { localStorage.removeItem(PROFILE_KEY) } catch { /* ignore */ }
}

export class ApiError extends Error {
  code: number
  data?: unknown
  constructor(message: string, code = -1, data?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.data = data
  }
}

export interface ApiResponse<T = unknown> {
  code: number
  message: string
  data: T
  detail?: unknown
  trace_id?: string | null
}

export interface RequestOptions extends RequestInit {
  params?: Record<string, unknown>
  skipAuth?: boolean
}

const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '')

export function buildApiUrl(endpoint: string, params?: Record<string, unknown>): string {
  let url = endpoint
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    if (!url.startsWith('/api')) {
      url = '/api/v1' + (url.startsWith('/') ? url : '/' + url)
    }
    if (API_BASE) url = API_BASE + url
  }

  if (params) {
    const sp = new URLSearchParams()
    for (const [key, val] of Object.entries(params)) {
      if (val !== undefined && val !== null && val !== '') {
        sp.append(key, String(val))
      }
    }
    const qs = sp.toString()
    if (qs) url += (url.includes('?') ? '&' : '?') + qs
  }
  return url
}

function handleUnauthorized(msg = '登录已过期，请重新登录'): never {
  removeToken()
  window.dispatchEvent(new CustomEvent('dms:unauthorized'))
  throw new ApiError(msg, 40101)
}

export async function request<T = unknown>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const url = buildApiUrl(endpoint, options.params)
  const headers = new Headers(options.headers || {})

  if (!options.skipAuth) {
    const token = getToken()
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`)
    }
  }

  if (options.body && typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  let res: Response
  try {
    res = await fetch(url, { ...options, headers })
  } catch (e) {
    throw new ApiError('网络请求失败，请检查后端服务连接', -1, e)
  }

  if (res.status === 401 && !options.skipAuth) {
    let errJson: ApiResponse | null = null
    try { errJson = await res.json() } catch { /* ignore */ }
    if (errJson?.code === 40105) {
      window.dispatchEvent(new CustomEvent('dms:must-reset-pwd'))
      throw new ApiError(errJson.message || '请先修改临时密码', 40105, errJson.detail ?? errJson.data)
    }
    handleUnauthorized(errJson?.message || '登录已过期，请重新登录')
  }

  if (!res.ok) {
    let errMsg = `请求失败: HTTP ${res.status}`
    let errCode = res.status
    let errDetail: unknown
    try {
      const errJson = await res.json()
      if (typeof errJson.code === 'number') errCode = errJson.code
      if (errJson.detail !== undefined && errJson.detail !== null) errDetail = errJson.detail
      else if (errJson.data !== undefined && errJson.data !== null) errDetail = errJson.data
      if (errJson.message) errMsg = errJson.message
      else if (errJson.detail) errMsg = typeof errJson.detail === 'string' ? errJson.detail : JSON.stringify(errJson.detail)
    } catch { /* ignore */ }
    throw new ApiError(errMsg, errCode, errDetail)
  }

  const result = (await res.json()) as ApiResponse<T>
  if (result.code === 40105 && !options.skipAuth) {
    window.dispatchEvent(new CustomEvent('dms:must-reset-pwd'))
    throw new ApiError(result.message || '请先修改临时密码', 40105, result.detail ?? result.data)
  }
  if ((result.code === 401 || result.code === 40101) && !options.skipAuth) {
    handleUnauthorized(result.message || '登录已过期，请重新登录')
  }
  if (result.code !== 0) {
    throw new ApiError(result.message || '操作失败', result.code, result.detail ?? result.data)
  }
  return result.data
}

export async function downloadBlob(endpoint: string, params?: Record<string, unknown>): Promise<Blob> {
  const url = buildApiUrl(endpoint, params)
  const headers = new Headers()
  const token = getToken()
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  let res: Response
  try {
    res = await fetch(url, { method: 'GET', headers })
  } catch (e) {
    throw new ApiError('网络请求失败，请检查后端服务连接', -1, e)
  }
  if (res.status === 401) {
    handleUnauthorized('登录已过期，请重新登录')
  }
  if (!res.ok) {
    let errMsg = `下载失败: HTTP ${res.status}`
    let errCode = res.status
    try {
      const errJson = await res.json()
      if (typeof errJson.code === 'number') errCode = errJson.code
      if (errJson.message) errMsg = errJson.message
    } catch { /* ignore */ }
    throw new ApiError(errMsg, errCode)
  }
  return res.blob()
}

export async function uploadForm<T = unknown>(
  endpoint: string,
  formData: FormData,
  params?: Record<string, unknown>,
  options: Omit<RequestOptions, 'body' | 'method' | 'params'> = {},
): Promise<T> {
  return request<T>(endpoint, {
    ...options,
    method: 'POST',
    params,
    body: formData,
  })
}

export const api = {
  get: <T = unknown>(url: string, params?: Record<string, unknown>, options?: RequestOptions) =>
    request<T>(url, { method: 'GET', params, ...options }),
  post: <T = unknown>(url: string, body?: unknown, options?: RequestOptions) =>
    request<T>(url, {
      method: 'POST',
      body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
      ...options,
    }),
  put: <T = unknown>(url: string, body?: unknown, options?: RequestOptions) =>
    request<T>(url, {
      method: 'PUT',
      body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
      ...options,
    }),
  del: <T = unknown>(url: string, options?: RequestOptions) =>
    request<T>(url, { method: 'DELETE', ...options }),
  download: downloadBlob,
  upload: uploadForm,
}

